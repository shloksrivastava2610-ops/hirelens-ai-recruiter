import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { validateEnv } from './config/env.js';
import { createLogger } from './config/logger.js';
import { getDatabaseStatus as defaultGetDatabaseStatus } from './config/database.js';
import { createRequestIdMiddleware } from './middleware/request-id.js';
import { createErrorHandler, notFoundHandler } from './middleware/error-handler.js';
import { createRequireAuth } from './middleware/auth.js';
import { createCsrfProtection } from './middleware/csrf.js';
import { createHealthRouter } from './routes/health-routes.js';
import { createAuthRouter } from './routes/auth-routes.js';
import { createJobRouter } from './routes/job-routes.js';
import { createPipelineRouters } from './routes/pipeline-routes.js';
import { createAnalysisRouters } from './routes/analysis-routes.js';

/**
 * Build and configure the Express application without starting the HTTP listener.
 */
export function createApp({
  env = validateEnv(),
  logger = createLogger({ level: env.LOG_LEVEL }),
  getDatabaseStatus = defaultGetDatabaseStatus,
} = {}) {
  const app = express();

  app.set('trust proxy', 1);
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
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  const requireAuth = createRequireAuth({ env });
  const csrfProtection = createCsrfProtection({ env });

  app.use(
    '/api/health',
    createHealthRouter({
      getDatabaseStatus,
      environment: env.NODE_ENV,
    })
  );

  app.use(
    '/api/auth',
    createAuthRouter({
      env,
      logger,
      requireAuth,
      csrfProtection,
    })
  );

  app.use(
    '/api/jobs',
    createJobRouter({
      logger,
      requireAuth,
      csrfProtection,
    })
  );

  const { jobPipelineRouter, screeningRunRouter, applicationRouter } = createPipelineRouters({
    env,
    logger,
    requireAuth,
    csrfProtection,
  });

  app.use('/api/jobs', jobPipelineRouter);
  app.use('/api/screening-runs', screeningRunRouter);
  app.use('/api/applications', applicationRouter);

  const { analysisRouter, candidateEvidenceRouter } = createAnalysisRouters({
    env,
    logger,
    requireAuth,
    csrfProtection,
  });

  app.use('/api/analyses', analysisRouter);
  app.use('/api/candidates', candidateEvidenceRouter);

  app.use(notFoundHandler);
  app.use(createErrorHandler({ logger, isProduction: env.isProduction }));

  return app;
}

export default createApp;
