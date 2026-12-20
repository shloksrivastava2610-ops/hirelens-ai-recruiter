import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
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

const TEST_EMAIL = 'recruiter@jobs.hirelens.local';
const TEST_PASSWORD = 'StrongJobsPassword123!';

const VALID_JOB = {
  title: 'Backend Engineer',
  company: 'HireLens Labs',
  description: 'Build reliable Express APIs and MongoDB models for recruitment intelligence.',
  mandatorySkills: ['Node.js', 'Express', 'MongoDB'],
  preferredSkills: ['Vitest', 'Docker'],
  experienceRequired: '2-4 years',
  location: 'Remote',
  employmentType: 'full_time',
  status: 'active',
};

function buildApp() {
  const env = validateEnv({
    NODE_ENV: 'test',
    CLIENT_URL: 'http://localhost:5173',
    AUTH_JWT_SECRET: TEST_JWT_SECRET,
  });
  return createApp({
    env,
    logger: createSilentLogger(),
  });
}

async function loginAndGetSession(app) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: TEST_EMAIL, password: TEST_PASSWORD });
  const cookies = res.headers['set-cookie'];
  const csrfToken = extractCookieValue(cookies, 'hl_csrf');
  return { cookies, csrfToken };
}

describe('Jobs API (isolated MongoDB)', () => {
  beforeAll(async () => {
    await startTestDatabase();
  }, 60_000);

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);
    await User.create({
      name: 'Jobs Recruiter',
      email: TEST_EMAIL,
      passwordHash,
      role: 'recruiter',
      isActive: true,
    });
  });

  it('rejects unauthenticated requests to all job endpoints with 401', async () => {
    const app = buildApp();
    const fakeId = '676500000000000000000001';

    expect((await request(app).get('/api/jobs')).status).toBe(401);
    expect((await request(app).post('/api/jobs').send(VALID_JOB)).status).toBe(401);
    expect((await request(app).get(`/api/jobs/${fakeId}`)).status).toBe(401);
    expect((await request(app).patch(`/api/jobs/${fakeId}`).send({ status: 'closed' })).status).toBe(401);
    expect((await request(app).delete(`/api/jobs/${fakeId}`)).status).toBe(401);
  });

  it('supports full CRUD lifecycle with CSRF protection and audit logs', async () => {
    const app = buildApp();
    const { cookies, csrfToken } = await loginAndGetSession(app);

    // Reject create without CSRF token
    const missingCsrf = await request(app)
      .post('/api/jobs')
      .set('Cookie', cookies)
      .send(VALID_JOB);
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body.error.code).toBe('CSRF_INVALID');

    // Create
    const createRes = await request(app)
      .post('/api/jobs')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send(VALID_JOB);
    expect(createRes.status).toBe(201);
    expect(createRes.body.success).toBe(true);
    const jobId = createRes.body.data._id;
    expect(createRes.body.data.title).toBe(VALID_JOB.title);
    expect(createRes.body.data.createdBy).toBeTruthy();

    // List with pagination & summary counts (tests Express 5 read-only req.query handling)
    const listRes = await request(app)
      .get('/api/jobs?status=active&page=1&limit=10')
      .set('Cookie', cookies);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.meta.summary).toMatchObject({ total: 1, active: 1, draft: 0, closed: 0 });
    expect(listRes.body.meta.pagination).toMatchObject({ page: 1, limit: 10, total: 1 });

    // Get details
    const detailRes = await request(app).get(`/api/jobs/${jobId}`).set('Cookie', cookies);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data._id).toBe(jobId);

    // Update
    const updateRes = await request(app)
      .patch(`/api/jobs/${jobId}`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send({ status: 'closed', location: 'Bengaluru' });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.status).toBe('closed');
    expect(updateRes.body.data.location).toBe('Bengaluru');

    // Delete
    const deleteRes = await request(app)
      .delete(`/api/jobs/${jobId}`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.id).toBe(jobId);

    // Missing after delete -> 404
    const afterDelete = await request(app).get(`/api/jobs/${jobId}`).set('Cookie', cookies);
    expect(afterDelete.status).toBe(404);

    // Audit entries recorded
    expect(await AuditLog.countDocuments({ action: 'job.created' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'job.updated' })).toBe(1);
    expect(await AuditLog.countDocuments({ action: 'job.deleted' })).toBe(1);
  });

  it('rejects invalid ObjectIds, unknown body fields, and invalid payloads', async () => {
    const app = buildApp();
    const { cookies, csrfToken } = await loginAndGetSession(app);

    const invalidId = await request(app).get('/api/jobs/not-an-object-id').set('Cookie', cookies);
    expect(invalidId.status).toBe(422);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const unknownField = await request(app)
      .post('/api/jobs')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send({ ...VALID_JOB, createdBy: '676500000000000000000099' });
    expect(unknownField.status).toBe(422);

    const emptyUpdate = await request(app)
      .patch('/api/jobs/676500000000000000000001')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send({});
    expect(emptyUpdate.status).toBe(422);

    const missingJob = await request(app)
      .get('/api/jobs/676500000000000000000001')
      .set('Cookie', cookies);
    expect(missingJob.status).toBe(404);
    expect(missingJob.body.error.code).toBe('NOT_FOUND');
  });
});
