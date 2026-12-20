import { describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { validateEnv } from '../../src/config/env.js';
import { createErrorHandler } from '../../src/middleware/error-handler.js';
import { createSilentLogger, TEST_JWT_SECRET } from '../fixtures/test-db.js';
import express from 'express';

describe('Request ID & error handling infrastructure', () => {
  it('propagates valid inbound X-Request-Id and regenerates invalid ones', async () => {
    const env = validateEnv({
      NODE_ENV: 'test',
      CLIENT_URL: 'http://localhost:5173',
      AUTH_JWT_SECRET: TEST_JWT_SECRET,
    });
    const app = createApp({
      env,
      logger: createSilentLogger(),
      getDatabaseStatus: () => 'connected',
    });

    const validRes = await request(app)
      .get('/api/health')
      .set('X-Request-Id', 'req-valid_123456');
    expect(validRes.headers['x-request-id']).toBe('req-valid_123456');

    const invalidRes = await request(app)
      .get('/api/health')
      .set('X-Request-Id', 'bad id with spaces!!!');
    expect(invalidRes.headers['x-request-id']).not.toBe('bad id with spaces!!!');
    expect(invalidRes.headers['x-request-id']).toMatch(/^[A-Za-z0-9._-]{8,64}$/);
  });

  it('redacts unexpected error messages in production mode and formats Mongoose errors', async () => {
    const prodApp = express();
    prodApp.use((req, _res, next) => {
      req.requestId = 'req-prod-0001';
      next();
    });
    prodApp.get('/boom', () => {
      throw new Error('Sensitive internal SQL/connection detail');
    });
    prodApp.get('/cast', () => {
      throw new mongoose.Error.CastError('ObjectId', 'bad', 'jobId');
    });
    prodApp.get('/dup', () => {
      const err = new Error('dup');
      err.code = 11000;
      err.keyPattern = { email: 1 };
      throw err;
    });
    prodApp.use(createErrorHandler({ logger: createSilentLogger(), isProduction: true }));

    const boomRes = await request(prodApp).get('/boom');
    expect(boomRes.status).toBe(500);
    expect(boomRes.body.success).toBe(false);
    expect(boomRes.body.error.message).toBe('Internal server error');
    expect(boomRes.body.error.stack).toBeUndefined();
    expect(boomRes.body.error.requestId).toBe('req-prod-0001');

    const castRes = await request(prodApp).get('/cast');
    expect(castRes.status).toBe(400);
    expect(castRes.body.error.code).toBe('INVALID_ID');

    const dupRes = await request(prodApp).get('/dup');
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('CONFLICT');
  });
});
