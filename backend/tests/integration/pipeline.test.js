import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { validateEnv } from '../../src/config/env.js';
import { User } from '../../src/models/user-model.js';
import { Claim } from '../../src/models/claim-model.js';
import { Evidence } from '../../src/models/evidence-model.js';
import { Evaluation } from '../../src/models/evaluation-model.js';
import { ScreeningRun } from '../../src/models/screening-run-model.js';
import { executeScreeningRun } from '../../src/workers/screening-worker.js';
import {
  clearTestDatabase,
  createSilentLogger,
  extractCookieValue,
  startTestDatabase,
  stopTestDatabase,
  TEST_JWT_SECRET,
} from '../fixtures/test-db.js';

const TEST_EMAIL = 'recruiter@pipeline.hirelens.local';
const TEST_PASSWORD = 'StrongPipelinePassword123!';

/**
 * Minimal valid single-page PDF containing selectable text & a GitHub URL.
 */
function buildMinimalPdfBuffer(lines) {
  const lineArray = Array.isArray(lines) ? lines : [lines];
  const ops = lineArray.map((line, i) => {
    const escaped = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    const y = 750 - i * 18;
    return `BT /F1 11 Tf 40 ${y} Td (${escaped}) Tj ET`;
  });
  const stream = ops.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${obj}\n`;
  }
  const xrefPos = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf);
}

describe('Core Resume Verification Pipeline (isolated MongoDB)', () => {
  let tempUploadDir;
  let env;

  beforeAll(async () => {
    await startTestDatabase();
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'hirelens-uploads-'));
  }, 60_000);

  afterAll(async () => {
    await stopTestDatabase();
    if (tempUploadDir) await fs.rm(tempUploadDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 4);
    await User.create({
      name: 'Pipeline Recruiter',
      email: TEST_EMAIL,
      passwordHash,
      role: 'recruiter',
      isActive: true,
    });
    env = validateEnv({
      NODE_ENV: 'test',
      CLIENT_URL: 'http://localhost:5173',
      AUTH_JWT_SECRET: TEST_JWT_SECRET,
      UPLOAD_DIR: tempUploadDir,
    });
  });

  it('ingests PDF, rejects fake PDF, investigates mocked GitHub, verifies claims, scores deterministically, and records decisions', async () => {
    const app = createApp({ env, logger: createSilentLogger() });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_EMAIL, password: TEST_PASSWORD });
    const cookies = loginRes.headers['set-cookie'];
    const csrfToken = extractCookieValue(cookies, 'hl_csrf');

    const jobRes = await request(app)
      .post('/api/jobs')
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send({
        title: 'Backend Engineer',
        company: 'HireLens Labs',
        description: 'Build reliable Node.js, Express, and MongoDB backend services with automated tests.',
        mandatorySkills: ['Node.js', 'Express', 'MongoDB'],
        preferredSkills: ['Vitest'],
        status: 'active',
      });
    expect(jobRes.status).toBe(201);
    const jobId = jobRes.body.data._id;

    const validPdf = buildMinimalPdfBuffer([
      'Alex Builder',
      'alex.builder@example.com',
      '4 years experience: Node.js, Express, MongoDB, Vitest',
      'GitHub: https://github.com/alexbuilder/task-api',
    ]);
    const fakePdf = Buffer.from('NOT_A_REAL_PDF_FILE');

    const uploadRes = await request(app)
      .post(`/api/jobs/${jobId}/bulk-upload`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .attach('resumes', validPdf, { filename: 'alex_builder.pdf', contentType: 'application/pdf' })
      .attach('resumes', fakePdf, { filename: 'fake.pdf', contentType: 'application/pdf' });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.data.accepted).toHaveLength(1);
    expect(uploadRes.body.data.rejected).toHaveLength(1);
    const applicationId = uploadRes.body.data.accepted[0].applicationId;
    expect(uploadRes.body.data.accepted[0].parseStatus).toBe('parsed');

    // Create ScreeningRun via Screening API with Idempotency-Key (do not trigger real network)
    const runDoc = await ScreeningRun.create({
      jobId,
      triggeredBy: (await User.findOne({ email: TEST_EMAIL }))._id,
      idempotencyKey: 'idem-test-001',
      status: 'queued',
      stage: 'queued',
      applicationIds: [applicationId],
      counts: { total: 1, processed: 0, succeeded: 0, failed: 0, retried: 0 },
    });

    const mockFetch = async (url) => {
      if (url.endsWith('/repos/alexbuilder/task-api')) {
        return {
          status: 200,
          ok: true,
          headers: { get: () => null },
          json: async () => ({
            full_name: 'alexbuilder/task-api',
            html_url: 'https://github.com/alexbuilder/task-api',
            description: 'Node.js Express MongoDB REST API',
            fork: false,
            archived: false,
            stargazers_count: 12,
            forks_count: 2,
            default_branch: 'main',
            language: 'JavaScript',
            pushed_at: '2026-12-01T00:00:00Z',
            size: 120,
          }),
        };
      }
      if (url.endsWith('/languages')) {
        return { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ JavaScript: 12000 }) };
      }
      if (url.endsWith('/readme')) {
        const readme = Buffer.from('# Task API\nBuilt with Node.js, Express, MongoDB, and Vitest.').toString('base64');
        return {
          status: 200,
          ok: true,
          headers: { get: () => null },
          json: async () => ({ content: readme, html_url: 'https://github.com/alexbuilder/task-api#readme' }),
        };
      }
      if (url.includes('/commits')) {
        return {
          status: 200,
          ok: true,
          headers: { get: () => null },
          json: async () =>
            Array.from({ length: 6 }, () => ({
              author: { login: 'alexbuilder' },
              commit: { author: { name: 'Alex Builder' } },
            })),
        };
      }
      if (url.includes('/git/trees/')) {
        return {
          status: 200,
          ok: true,
          headers: { get: () => null },
          json: async () => ({ tree: [{ path: 'package.json' }, { path: 'tests' }] }),
        };
      }
      if (url.endsWith('/contents/package.json')) {
        const pkg = Buffer.from(
          JSON.stringify({ dependencies: { express: '^5.0.0', mongoose: '^9.0.0' }, devDependencies: { vitest: '^5.0.0' } })
        ).toString('base64');
        return { status: 200, ok: true, headers: { get: () => null }, json: async () => ({ content: pkg }) };
      }
      return { status: 404, ok: false, headers: { get: () => null } };
    };

    // Execute worker deterministically with mocked GitHub API (no Gemini configured)
    await executeScreeningRun(runDoc._id, {
      env,
      logger: createSilentLogger(),
      fetchFn: mockFetch,
    });

    const finishedRun = await ScreeningRun.findById(runDoc._id).lean();
    expect(finishedRun.status).toBe('completed');
    expect(finishedRun.counts.succeeded).toBe(1);

    const evidenceDocs = await Evidence.find({ applicationId }).lean();
    expect(evidenceDocs.some((e) => e.sourceType === 'github_repo')).toBe(true);
    expect(evidenceDocs.some((e) => e.sourceType === 'github_manifest')).toBe(true);

    const claims = await Claim.find({ applicationId }).lean();
    expect(claims.length).toBeGreaterThanOrEqual(1);
    expect(claims[0].evidenceIds.length).toBeGreaterThanOrEqual(1);

    const evaluation = await Evaluation.findOne({ applicationId }).lean();
    expect(evaluation).toBeTruthy();
    expect(evaluation.overallScore).toBeGreaterThan(70);
    expect(evaluation.eligibility).toBe('eligible');

    // Shortlist API
    const shortlistRes = await request(app).get(`/api/jobs/${jobId}/shortlist`).set('Cookie', cookies);
    expect(shortlistRes.status).toBe(200);
    expect(shortlistRes.body.data).toHaveLength(1);
    expect(shortlistRes.body.data[0].overallScore).toBe(evaluation.overallScore);
    expect(shortlistRes.body.meta.disclaimer).toMatch(/authorship/i);

    // Candidate details API
    const detailRes = await request(app).get(`/api/applications/${applicationId}`).set('Cookie', cookies);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.evidence.length).toBe(evidenceDocs.length);

    // Decision update
    const decisionRes = await request(app)
      .patch(`/api/applications/${applicationId}/status`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send({ decision: 'approved', note: 'Strong repo evidence; advance to screen.' });
    expect(decisionRes.status).toBe(200);
    expect(decisionRes.body.data.recruiterDecision).toBe('approved');

    // Score override preserves original deterministic score
    const overrideRes = await request(app)
      .post(`/api/applications/${applicationId}/evaluation/override`)
      .set('Cookie', cookies)
      .set('X-CSRF-Token', csrfToken)
      .send({ overriddenScore: 88, reason: 'Verified additional closed-source work in interview.' });
    expect(overrideRes.status).toBe(200);
    expect(overrideRes.body.data.overallScore).toBe(evaluation.overallScore);
    expect(overrideRes.body.data.override.overriddenScore).toBe(88);
  });
});
