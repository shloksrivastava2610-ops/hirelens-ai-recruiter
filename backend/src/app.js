import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { validateEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { getDatabaseStatus as defaultGetDatabaseStatus } from './config/database.js';
import { createRequestIdMiddleware } from './middleware/request-id.js';
import { createErrorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createHealthRouter } from './routes/health-routes.js';

/**
 * Build and configure the Express application without starting the HTTP listener.
 */
export function createApp({
  env = validateEnv(),
  logger = createLogger({ level: env.LOG_LEVEL }),
  getDatabaseStatus = defaultGetDatabaseStatus,
} = {}) {
  const app = express();

  app.disable('x-powered-by');

  app.use(helmet());
  app.use(
    cors({
      origin(origin, callback) {
        // Allow server-to-server requests (curl, Supertest, health probes) with no Origin header.
        if (!origin) return callback(null, true);
        if (env.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        const err = new Error('Origin not allowed by CORS');
        err.code = 'CORS_ORIGIN_DENIED';
        return callback(err);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-CSRF-Token', 'X-Request-Id'],
    })
  );

  app.use(createRequestIdMiddleware(logger));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use(
    '/api/health',
    createHealthRouter({
      getDatabaseStatus,
      environment: env.NODE_ENV,
    })
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, isProduction: env.isProduction }));

  return app;
}

export default createApp;
