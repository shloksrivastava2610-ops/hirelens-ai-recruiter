import { validateEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { createApp } from './app.js';

async function startServer() {
  let env;
  try {
    env = validateEnv(process.env, { requireDatabase: true });
  } catch (err) {
    process.stderr.write(`${JSON.stringify({ level: 'error', message: err.message })}\n`);
    process.exit(1);
  }

  const logger = createLogger({ level: env.LOG_LEVEL });

  try {
    await connectDatabase(env.MONGODB_URI, logger);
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

  const shutdown = (signal) => {
    logger.info('Shutdown signal received', { signal });
    server.close(async (closeErr) => {
      if (closeErr) {
        logger.error('Error closing HTTP server', { error: closeErr });
        process.exit(1);
      }
      try {
        await disconnectDatabase(logger);
        process.exit(0);
      } catch (dbErr) {
        logger.error('Error disconnecting MongoDB', { error: dbErr });
        process.exit(1);
      }
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer();
