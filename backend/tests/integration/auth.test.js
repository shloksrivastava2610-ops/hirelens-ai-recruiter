import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { validateEnv } from '../../src/config/env.js';
import { User } from '../../src/models/user-model.js';
import { AuditLog } from '../../src/models/audit-log-model.js';
import {
  clearTestDatabase,
  createSilentLogger,
  extractCookieValue,
  startTestDatabase,
  stopTestDatabase,
  TEST_JWT_SECRET,
} from '../fixtures/test-db.js';

const TEST_PASSWORD = 'StrongTestPassword123!';
const TEST_EMAIL = 'recruiter@test.hirelens.local';

function buildApp(extraEnv = {}) {
  const env = validateEnv({
    NODE_ENV: 'test',
    CLIENT_URL: 'http://localhost:5173',
    AUTH_JWT_SECRET: TEST_JWT_SECRET,
    LOGIN_RATE_LIMIT_MAX: '10',
    ...extraEnv,
  });
  return createApp({
    env,
    logger: createSilentLogger(),
  });
}

describe('Authentication API (isolated MongoDB)', () => {
  let dbInfo;
  let seededUser;

  beforeAll(async () => {
    dbInfo = await startTestDatabase();
  }, 60_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);
    seededUser = await User.create({
      name: 'Test Recruiter',
      email: TEST_EMAIL,
      passwordHash,
      role: 'recruiter',
      isActive: true,
    });
  });

  it('uses an isolated in-memory test database', () => {
    expect(dbInfo.dbName).toBe('hirelens_test');
    expect(dbInfo.uri).toMatch(/^mongodb:\/\/(127\.0\.0\.1|localhost)/);
  });

  it('logs in with valid credentials and sets HttpOnly JWT + CSRF cookies without exposing token or hash', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: TEST_EMAIL.toUpperCase(), password: TEST_PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe(TEST_EMAIL);
    expect(res.body.data.user.passwordHash).toBeUndefined();
    expect(res.body.data.token).toBeUndefined();

    const cookies = res.headers['set-cookie'];
    const sessionHeader = cookies.find((c) => c.startsWith('hl_session='));
    const csrfHeader = cookies.find((c) => c.startsWith('hl_csrf='));
    expect(sessionHeader).toMatch(/HttpOnly/i);
    expect(sessionHeader).toMatch(/SameSite=Lax/i);
    expect(sessionHeader).toMatch(/Path=\//);
    expect(csrfHeader).toBeTruthy();
    expect(res.body.data.csrfToken).toBe(extractCookieValue(cookies, 'hl_csrf'));

    const audit = await AuditLog.findOne({ action: 'auth.login', userId: seededUser._id });
    expect(audit).toBeTruthy();
  });

  it('rejects invalid password with 401 and logs failed attempt', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_EMAIL, password: 'WrongPassword!' });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
    expect(await AuditLog.countDocuments({ action: 'auth.login_failed' })).toBe(1);
  });

  it('rejects unknown email with 401', async () => {
    const app = buildApp();
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: TEST_PASSWORD });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects missing credentials and unknown fields with 422', async () => {
    const app = buildApp();
    const missing = await request(app).post('/api/auth/login').send({});
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');

    const extra = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD, role: 'admin' });
    expect(extra.status).toBe(422);
    expect(extra.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects missing, invalid, and expired JWT cookies on protected routes with 401', async () => {
    const app = buildApp();

    const noCookie = await request(app).get('/api/auth/me');
    expect(noCookie.status).toBe(401);

    const badJwt = await request(app)
      .get('/api/auth/me')
      .set('Cookie', ['hl_session=not-a-valid-jwt']);
    expect(badJwt.status).toBe(401);

    const expiredJwt = jwt.sign(
      { sub: String(seededUser._id), role: 'recruiter' },
      TEST_JWT_SECRET,
      { algorithm: 'HS256', expiresIn: -10 }
    );
    const expiredRes = await request(app)
      .get('/api/auth/me')
      .set('Cookie', [`hl_session=${expiredJwt}`]);
    expect(expiredRes.status).toBe(401);
  });

  it('returns active session on GET /api/auth/me and clears cookies on CSRF-verified logout', async () => {
    const app = buildApp();
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });

    const cookies = loginRes.headers['set-cookie'];
    const csrfToken = extractCookieValue(cookies, 'hl_csrf');

    const meRes = await request(app).get('/api/auth/me').set('Cookie', cookies);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.email).toBe(TEST_EMAIL);
    expect(meRes.body.data.csrfToken).toBe(csrfToken);

    const logoutNoCsrf = await request(app).post('/api/auth/logout').set('Cookie', cookies);
    expect(logoutNoCsrf.status).toBe(403);
    expect(logoutNoCsrf.body.error.code).toBe('CSRF_INVALID');

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken);
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body.success).toBe(true);
    expect(logoutRes.headers['set-cookie'].some((c) => c.startsWith('hl_session=;'))).toBe(true);
  });

  it('enforces rate limiting on repeated login attempts', async () => {
    const app = buildApp({ LOGIN_RATE_LIMIT_MAX: '2', LOGIN_RATE_LIMIT_WINDOW_MS: '60000' });

    const first = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_EMAIL, password: 'bad' });
    const second = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_EMAIL, password: 'bad' });
    const third = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_EMAIL, password: 'bad' });

    expect(first.status).toBe(401);
    expect(second.status).toBe(401);
    expect(third.status).toBe(429);
    expect(third.body.success).toBe(false);
    expect(third.body.error.code).toBe('RATE_LIMITED');
  });

  it('allows login-free workspace access ONLY when EVALUATOR_MODE=true', async () => {
    const strictApp = buildApp({ EVALUATOR_MODE: 'false' });
    expect((await request(strictApp).get('/api/auth/me')).status).toBe(401);

    const evalApp = buildApp({ EVALUATOR_MODE: 'true' });
    const res = await request(evalApp).get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.data.user.email).toBe(TEST_EMAIL);
    expect(res.headers['set-cookie'].some((c) => c.startsWith('hl_csrf='))).toBe(true);
    expect(res.body.data.csrfToken).toBe(extractCookieValue(res.headers['set-cookie'], 'hl_csrf'));
  });
});
