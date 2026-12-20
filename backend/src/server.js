import { validateEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { recoverOrphanedRuns } from './workers/screening-worker.js';
import { recoverOrphanedAnalyses } from './workers/analysis-worker.js';
import { createApp } from './app.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

async function startServer() {
  let env;
  try {
    env = validateEnv(process.env, { requireDatabase: true, requireAuth: true });
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ level: 'error', message: err.message })}\n`);
    process.exit(1);
  }

  const logger = createLogger({ level: env.LOG_LEVEL });

  try {
    await connectDatabase(env.MONGODB_URI, logger);
    await recoverOrphanedRuns(logger);
    await recoverOrphanedAnalyses(logger);
  } catch {
    logger.error('Startup aborted because MongoDB connection failed');
    process.exit(1);
  }

  const app = createApp({ env, logger });
  const server = app.listen(env.PORT, () => {
    logger.info('HireLens backend server listening', {
      port: env.PORT,
      environment: env.NODE_ENV,
      allowedOrigins: env.allowedOrigins,
    });
  });

  let shuttingDown = false;

  const shutdown = (reason, exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;

    logger.info('Shutdown initiated', { reason });

    const forceTimer = setTimeout(() => {
      logger.error('Forced shutdown after timeout', { reason });
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceTimer.unref();

    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error('Error closing HTTP server', { error: closeErr });
        clearTimeout(forceTimer);
        process.exit(1);
      }
      try {
        await disconnectDatabase(logger);
        clearTimeout(forceTimer);
        process.exit(exitCode);
      } catch (dbErr) {
        logger.error('Error disconnecting MongoDB', { error: dbErr });
        clearTimeout(forceTimer);
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { error: reason });
    shutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception', { error: err });
    shutdown('uncaughtException', 1);
  });
}

startServer();
