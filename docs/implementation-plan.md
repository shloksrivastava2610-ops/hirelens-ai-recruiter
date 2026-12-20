# Implementation Plan — HireLens

**Status:** Phase 2 Complete on `feat/phase-2-auth-jobs` (Pending Review Before Phase 3)
**Rule:** Do not mark any phase complete until its acceptance criteria and tests pass.

---

## Phase Overview

```mermaid
flowchart LR
    P1["P1: Foundation"] --> P2["P2: Auth & Jobs"]
    P2 --> P3["P3: Upload & Parsing"]
    P3 --> P4["P4: JD & Resume AI Extraction"]
    P4 --> P5["P5: GitHub & Web Investigation"]
    P5 --> P6["P6: Evidence Verification"]
    P6 --> P7["P7: Deterministic Scoring"]
    P7 --> P8["P8: Investigation Reports"]
    P8 --> P9["P9: Recruiter Dashboard"]
    P2 --> P10["P10: JD Generation & Channels"]
    P3 --> P11["P11: Public Candidate Portal"]
    P9 --> P12["P12: Testing, Deploy & Demo"]
    P10 --> P12
    P11 --> P12
```

---

## Phase 1: Repository and Application Foundation — **Completed**
- **Dependencies:** Repository initialization (complete).
- **Branch:** `feat/foundation` (commit `096fa14`)
- **Confirmed Stack Decisions:** Vitest + Supertest (test runner); JWT in HttpOnly cookies with Secure/SameSite, credentialed CORS, CSRF protection, and seeded dev recruiter account (no open public recruiter registration in MVP); official `@google/genai` SDK configured via `GEMINI_MODEL` (to be installed in Phase 4).
- **Deliverables:** Workspace dependencies installed (`express`, `mongoose`, `zod`, `cors`, `helmet`, `dotenv`, `vitest`, `supertest`, `react`, `react-dom`, `react-router-dom`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`); Zod env validation (`backend/src/config/env.js`); structured redacting logger (`config/logger.js`); MongoDB connection & graceful shutdown (`config/database.js`); centralized error handler & `{ success, data/error }` response helpers; `GET /api/health`; minimal React + Vite + Tailwind + Router shell fetching live backend health status.
- **Verification:** `npm test` (backend: 11/11 passed; frontend: 0 tests, `--passWithNoTests` exited 0) and `npm run build` (`vite build` succeeded in 120 ms).
- **Acceptance Criteria:** Met — both workspaces install cleanly; backend validates env and handles DB connection failure; `/api/health` returns `200`/`503` with standard envelopes; frontend connects to backend API and builds for production.

## Phase 2: Authentication and Job Creation — **Completed (Pending Review)**
- **Dependencies:** Phase 1.
- **Branch:** `feat/phase-2-auth-jobs`
- **Deliverables:** `User`, `Job`, and `AuditLog` Mongoose models with indexes; bcryptjs password hashing & `scripts/seed-recruiter.js` (`npm run seed:recruiter`); HttpOnly JWT cookie (`hl_session`) auth with `HS256`, `Secure`/`SameSite`, credentialed CORS, double-submit CSRF cookie (`hl_csrf` / `X-CSRF-Token`), login rate limiter, strict Zod `validateRequest` storing parsed values in `req.validated` (never mutating `req.query`); `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`; full Jobs CRUD (`POST/GET/PATCH/DELETE /api/jobs`) with pagination, status summary counts, and `AuditLog` entries; graceful shutdown handling `SIGINT`, `SIGTERM`, `unhandledRejection`, and `uncaughtException`; React Login, Dashboard, Create/Edit Job, Job Details, ConfirmDeleteModal, `ProtectedRoute`, and `AuthContext`; isolated `mongodb-memory-server` backend tests and React Testing Library frontend tests.
- **Acceptance Criteria:** Met — protected routes reject unauthenticated access (`401`); CSRF checks block missing/mismatched tokens (`403`); login rate limit returns `429`; full Job CRUD persists in MongoDB with `AuditLog` entries; tests run completely isolated from Atlas.

## Phase 3: Resume Upload and Parsing
- **Dependencies:** Phase 2.
- **Deliverables:** `Candidate`, `Application`, and `Resume` models; `services/storage/` UUID file writer; Multer upload middleware with extension, MIME, magic-byte, size, and batch validation; PDF & DOCX parsers (`services/resume/`); `POST /api/jobs/:jobId/bulk-upload`; `GET /api/jobs/:jobId/processing-status`.
- **Acceptance Criteria:** Bulk upload of mixed valid/invalid synthetic PDFs & DOCXs accepts valid items and reports per-file rejection reasons; SHA-256 duplicate flag works; corrupt/scanned PDFs record `parse_failed` or `isLikelyScanned` without aborting batch; `Candidate` and `Application` remain properly separated.

## Phase 4: JD Analysis and Candidate Extraction
- **Dependencies:** Phase 3.
- **Deliverables:** Backend-only Gemini client with Zod structured output helper & retry logic; `jd-agent.js` + `POST /api/jobs/:jobId/analyze`; `resume-agent.js` extracting profile, skills, experience, projects, discovered URLs, and atomic `Claim` records with verbatim `sourceExcerpt`; prompt-injection sanitization.
- **Acceptance Criteria:** JD analysis populates editable mandatory/preferred requirements; resume extraction saves `Claim` records initially marked `self_reported`; invented URLs not present in resume text are rejected; malformed AI responses fail soft after 1 repair retry.

## Phase 5: GitHub and Website Investigation
- **Dependencies:** Phase 4.
- **Deliverables:** Centralized SSRF-safe URL validator & HTTP fetcher (`utils/` + `services/website/`); GitHub REST API service (`services/github/`) fetching profile, repo meta, README, languages, tree, manifests, and commit sample; `Evidence` model persistence; per-run URL cache; bounded concurrency limits & rate-limit handling.
- **Acceptance Criteria:** Unit tests block all private/loopback/link-local/metadata IPs and unsafe redirects; public GitHub fixtures populate `Evidence` cleanly; `404` → `not_found`, `403`/`429`/timeout → `unavailable` with retryable status; one failed URL never stops the rest of the batch.

## Phase 6: Evidence Verification
- **Dependencies:** Phase 5.
- **Deliverables:** `verification-agent.js` comparing atomic `Claim` vs. stored `Evidence[]`; deterministic citation existence & state-ceiling guard (`services/evidence/`); fork/empty-repo detection; `GET /api/applications/:applicationId/evidence` and `POST /api/applications/:applicationId/reinvestigate`.
- **Acceptance Criteria:** Only the 7 canonical states are persisted; every `verified`, `partially_verified`, or `contradicted` claim references existing `Evidence._id` values for that `applicationId`; `ssrf_blocked` items cannot be blindly retried; authorship caveat is surfaced on GitHub findings.

## Phase 7: Deterministic Matching and Scoring
- **Dependencies:** Phase 6.
- **Deliverables:** `Evaluation` and `ScreeningRun` models; deterministic skill normalization, mandatory requirement eligibility gate, weighted scoring engine (`35/25/20/10/10` initial defaults), confidence & uncertainty flag generator (`services/matching/`); async in-process worker (`backend/src/workers/`); `POST /api/jobs/:jobId/screen`, `GET /api/screening-runs/:runId`, `GET /api/jobs/:jobId/shortlist`, `GET /api/applications/:applicationId/evaluation`.
- **Acceptance Criteria:** Identical inputs + weights always yield identical scores; LLM never outputs numerical scores; `ScreeningRun` returns `202` and tracks live progress counts for 50–100 synthetic resumes; `Idempotency-Key` prevents duplicate runs; private-work `self_reported` claims are not marked `contradicted`.

## Phase 8: Candidate Investigation Reports
- **Dependencies:** Phase 7.
- **Deliverables:** `report-agent.js` synthesizing executive summary, verified strengths, concerns/gaps, contradictions, and interview questions grounded strictly in `Evidence` IDs and deterministic `Evaluation`; citation verification post-check.
- **Acceptance Criteria:** Every factual finding in the generated report cites an existing `Evidence` ID or explicitly states `self_reported`/`unavailable`; report never changes `overallScore` or `eligibility`.

## Phase 9: Recruiter Dashboard and Shortlist
- **Dependencies:** Phase 8.
- **Deliverables:** React UI components in `frontend/src/components/{dashboard,jobs,candidates,evidence,screening,layout}/`; screening progress monitor; filterable/sortable ranked shortlist table; candidate investigation view with claim-to-evidence panel, score breakdown, uncertainty badges, and authorship caveat; recruiter actions (`approve`, `reject`, `review`, `notes`, optional `override`) + `AuditLog` tracking.
- **Acceptance Criteria:** Recruiters can complete the entire flow end-to-end (create job → upload batch → run screening → inspect evidence → approve/reject/review/note/override); overrides visibly preserve the original HireLens score.

## Phase 10: Job Generation and Distribution Recommendations
- **Dependencies:** Phase 2 (can run in parallel after Phase 4).
- **Deliverables:** Extend `jd-agent.js` + `POST /api/jobs/:jobId/generate-description`; recruiter UI to generate, edit, and approve polished job postings alongside rationale-backed distribution platform recommendations.
- **Acceptance Criteria:** Generated postings validate with Zod, remain unapproved until recruiter confirmation, and recommendations clearly state they are suggestions (no auto-posting).

## Phase 11: Candidate Application Portal
- **Dependencies:** Phase 3 (can run in parallel with Phases 7–10).
- **Deliverables:** Public endpoints `GET /api/public/jobs/:slug` and rate-limited `POST /api/public/jobs/:slug/apply`; public React page (`/apply/:slug`) with job overview, resume upload, optional GitHub/portfolio URLs, concise privacy notice, and required consent checkbox.
- **Acceptance Criteria:** Unauthenticated candidate can submit an application with consent; invalid/missing consent fails validation; closed/disabled jobs return `404`; duplicate application returns `409`; no recruiter-only data leaks on public endpoints.

## Phase 12: Testing, Deployment and Demo Preparation
- **Dependencies:** Phases 9, 10, 11.
- **Deliverables:** Populate synthetic `sample-data/` benchmark (including 50+ resume batch and adversarial edge cases); run offline evaluation metrics from `docs/testing-and-evaluation.md`; security review (secrets, SSRF, uploads, CORS, auth); deployment configuration (`docs/deployment.md`); updated `README.md` reflecting truly implemented features; Buildathon demo script.
- **Acceptance Criteria:** Automated unit/integration tests pass without live external APIs; benchmark metrics recorded honestly; production deployment health check succeeds; zero secrets or real resumes in Git history.
