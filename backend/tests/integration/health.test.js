import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { validateEnv } from '../../src/config/env.js';

function createSilentLogger() {
  return {
    debug() {},
    info() {},
    warn() {},
    error() {},
  };
}

function buildTestApp({ dbStatus = 'connected', nodeEnv = 'test' } = {}) {
  const env = validateEnv({
    NODE_ENV: nodeEnv,
    CLIENT_URL: 'http://localhost:5173',
  });
  return createApp({
    env,
    logger: createSilentLogger(),
    getDatabaseStatus: () => dbStatus,
  });
}

describe('GET /api/health', () => {
  it('returns 200 and standardized success envelope when database is connected', async () => {
    const app = buildTestApp({ dbStatus: 'connected' });
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe('Service is healthy');
    expect(res.body.data).toMatchObject({
      status: 'ok',
      database: 'connected',
      environment: 'test',
    });
    expect(typeof res.body.data.timestamp).toBe('string');
  });

  it('returns 503 and standardized error envelope when database is disconnected', async () => {
    const app = buildTestApp({ dbStatus: 'disconnected' });
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(res.body.error.details.database).toBe('disconnected');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('returns 404 with standardized error envelope for unknown routes', async () => {
    const app = buildTestApp();
    const res = await request(app).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('returns 403 when Origin is not allowed by CORS policy', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://untrusted.example.com');

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('CORS_ORIGIN_DENIED');
  });

  it('returns 400 with INVALID_JSON error envelope on malformed JSON body', async () => {
    const app = buildTestApp();
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{invalid-json');

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('INVALID_JSON');
    expect(res.body.error.requestId).toBeTruthy();
  });
});
