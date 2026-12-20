# API Contracts — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Base URL:** `/api` (configured via `VITE_API_URL=http://localhost:5000/api`)  
**Format:** JSON (`application/json`), except resume uploads (`multipart/form-data`)

---

## 1. Global Conventions

### Authentication
- **Single-workspace MVP model:** HireLens MVP uses a single-workspace, seeded recruiter account (`npm run seed:recruiter`). Open public recruiter registration, password reset, OAuth, and multi-tenant orgs are intentionally excluded from MVP.
- **Protected (Recruiter):** Requires valid JWT stored in the **HttpOnly cookie** `hl_session` (`HS256`, `Secure` in production, `SameSite=Lax` by default, `Path=/`, credentialed CORS restricted to `CLIENT_URL`).
- **CSRF Protection:** State-changing endpoints (`POST`, `PATCH`, `PUT`, `DELETE`, excluding `/api/auth/login`) validate `Origin` (when present) and double-submit `X-CSRF-Token` matching cookie `hl_csrf` using `crypto.timingSafeEqual`.
- **Public (Candidate Portal — Phase 11):** Strictly scoped endpoints allowing open job viewing and application submission, protected by rate limits, file checks, and consent validation.

### Standard Success Envelope
```json
{
  "success": true,
  "data": {},
  "message": "Operation completed",
  "meta": {
    "requestId": "req_01J...",
    "pagination": { "page": 1, "limit": 20, "total": 64 }
  }
}
```
(`meta` is optional and included for paginated/tracked responses.)

### Standard Error Envelope
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid input",
    "details": [{ "path": "scoringWeights", "message": "Weights must sum to 100." }],
    "requestId": "req_01J..."
  }
}
```
(`details` and `requestId` are included where applicable.)

### Common HTTP Status Codes
`200 OK`, `201 Created`, `202 Accepted` (async jobs), `400 Bad Request`, `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict`, `413 Payload Too Large`, `415 Unsupported Media Type`, `422 Unprocessable Entity`, `429 Too Many Requests`, `500 Internal Server Error`, `502 Bad Gateway`, `504 Gateway Timeout`.

### Idempotency Rules
- Clients may supply `Idempotency-Key: <uuid>` on `POST /jobs/:jobId/screen`, `POST /applications/:applicationId/reinvestigate`, `POST /jobs/:jobId/applications`, and `POST /public/jobs/:slug/apply`.
- Duplicate `Idempotency-Key` within the same scope returns the existing `ScreeningRun` or `Application` response instead of launching duplicate work.

---

## 2. Health & Auth (Reference)

- `GET /api/health` — Public (implemented in Phase 1). Returns `200 OK` with `{ success: true, data: { status: "ok", database: "connected", environment, uptimeSeconds, timestamp }, message: "Service is healthy" }` when MongoDB is connected, or `503 Service Unavailable` with `{ success: false, error: { code: "SERVICE_UNAVAILABLE", message: "Database connection is unavailable", details: { status: "degraded", database, environment, timestamp }, requestId } }` otherwise.
- **Auth routes (implemented in Phase 2):**
  - `POST /api/auth/login` — Public (rate-limited, strict Zod body `{ email, password }`). Verifies bcrypt password hash, sets `hl_session` (HttpOnly JWT) and `hl_csrf` cookies, returns `{ success: true, data: { user, csrfToken }, message }` (never exposes password hash or JWT).
  - `POST /api/auth/logout` — CSRF-protected. Clears `hl_session` and `hl_csrf` cookies and records `auth.logout` audit event.
  - `GET /api/auth/me` — Requires valid `hl_session` cookie (or `EVALUATOR_MODE=true`). Ensures `hl_csrf` cookie is present and returns `{ success: true, data: { user, csrfToken }, message }`.

---

## 3. Jobs Endpoints (Phase 2 CRUD Implemented)

> **Phase 2 MVP note:** Implemented job fields are `title`, `company`, `slug`, `description`, `mandatorySkills`, `preferredSkills`, `experienceRequired`, `location`, `employmentType`, `status` (`draft`, `active`, `closed`), `createdBy`, `createdAt`, and `updatedAt`. JD analysis (`POST /jobs/:jobId/analyze`), AI posting generation (`POST /jobs/:jobId/generate-description`), and configurable `scoringWeights` are scheduled for later phases.

### 3.1 Create Job — `POST /api/jobs` (Auth: Recruiter + CSRF)
**Request Body (strict Zod schema — unknown fields rejected):**
```json
{
  "title": "Backend Engineer (Node.js)",
  "company": "HireLens Labs",
  "description": "We are hiring a Node.js engineer experienced with Express and MongoDB...",
  "mandatorySkills": ["Node.js", "Express", "MongoDB"],
  "preferredSkills": ["Vitest", "Docker"],
  "experienceRequired": "2-4 years",
  "location": "Remote",
  "employmentType": "full_time",
  "status": "draft"
}
```
- **Response `201 Created`:** Created `Job` object with auto-generated `slug` and `createdBy` set from the authenticated session (never client-supplied).

### 3.2 List Jobs — `GET /api/jobs` (Auth: Recruiter)
- **Query Params (validated via `req.validated.query`):** `status` (`draft` | `active` | `closed`), `search`, `page` (default `1`), `limit` (default `20`, max `100`).
- **Response `200 OK`:** Array of `Job` records plus `meta.pagination` and `meta.summary` (`{ total, active, draft, closed }`).

### 3.3 Get Job Details — `GET /api/jobs/:jobId` (Auth: Recruiter)
- **Response `200 OK`:** Full `Job` document.
- **Errors:** `422` invalid ObjectId format, `404` job not found.

### 3.4 Update Job — `PATCH /api/jobs/:jobId` (Auth: Recruiter + CSRF)
- **Request Body:** Strict partial subset of writable `Job` fields (at least one field required; unknown fields rejected).
- **Response `200 OK`:** Updated `Job`.

### 3.5 Delete Job — `DELETE /api/jobs/:jobId` (Auth: Recruiter + CSRF)
- **Response `200 OK`:** `{ "success": true, "data": { "id": "..." }, "message": "Job deleted successfully" }`.
- **Errors:** `422` invalid ObjectId format, `404` job not found.

### 3.6 Analyse Job Description — `POST /api/jobs/:jobId/analyze` (Planned — Phase 4)
- **Request Body (optional):** `{ "rawDescription": "override text if analyzing unsaved edits" }`.
- **Behavior:** Invokes `jd-agent.js` with Gemini structured JSON output validated by Zod, persists structured `requirements` on `Job` (preserving recruiter approval flow).
- **Response `200 OK`:** `{ jobId, requirements: { mandatorySkills, preferredSkills, skillEquivalences, minYearsExperience, maxYearsExperience, educationNotes, domainKeywords } }`.
- **Errors:** `422` unreadable/empty JD, `502`/`504` AI provider failure.

### 3.7 Generate Job Description & Distribution Plan — `POST /api/jobs/:jobId/generate-description` (Planned — Phase 10)
- **Request Body (optional):** `{ "tone": "concise" | "detailed", "highlights": ["Remote-first", "ES modules"] }`.
- **Response `200 OK`:**
```json
{
  "data": {
    "generatedPosting": {
      "summary": "...",
      "responsibilities": ["..."],
      "qualifications": ["..."],
      "niceToHave": ["..."],
      "generatedAt": "2026-12-20T10:00:00.000Z",
      "approvedByRecruiter": false
    },
    "distributionRecommendations": [
      { "platform": "LinkedIn Jobs", "rationale": "...", "priority": "high" }
    ]
  }
}
```
- **Note:** Recommendations only; HireLens does not auto-publish to external boards in MVP.

---

## 4. Resume Ingestion & Public Candidate Portal

### 4.1 Bulk Resume Upload — `POST /api/jobs/:jobId/bulk-upload` (Auth: Recruiter)
- **Content-Type:** `multipart/form-data`, field name `resumes` (up to `MAX_FILES_PER_BATCH`, default `100`, max `MAX_FILE_SIZE_MB` per file, default `5 MB`).
- **Allowed types:** PDF (`.pdf`) and DOCX (`.docx`), verified by extension, MIME type, and magic bytes.
- **Response `201 Created`** (or `207`-style partial details inside `201`/`200` JSON — standardized to `201` if at least one accepted, `400`/`415`/`413` if all fail):
```json
{
  "data": {
    "jobId": "676500000000000000000101",
    "accepted": [
      { "applicationId": "...", "resumeId": "...", "filename": "alex_dev.pdf", "parseStatus": "parsed", "duplicate": false }
    ],
    "rejected": [
      { "filename": "notes.exe", "code": "UNSUPPORTED_FILE_TYPE", "message": "Only PDF and DOCX files are permitted." }
    ]
  }
}
```

### 4.2 Submit Application to Job — `POST /api/jobs/:jobId/applications` (Auth: Public / Recruiter-scoped)
- **Headers:** Optional `Idempotency-Key`.
- **Content-Type:** `multipart/form-data` (or `application/json` when attaching a pre-uploaded reference).
- **Behavior:** Creates/links `Candidate`, persists `Resume`, and creates an `Application` for `:jobId`. Enforces consent validation, rate limits, file checks, and duplicate checks (`409` if candidate already applied to this job).
- **Response `201 Created`:** `{ "success": true, "data": { "applicationId": "...", "status": "received", "submittedAt": "..." }, "message": "Application received" }`.

### 4.3 Public Job View — `GET /api/public/jobs/:slug` (Auth: Public)
- **Response `200 OK`:** Only public-safe fields (`slug`, `title`, `department`, `location`, `employmentType`, `generatedPosting` or sanitized description, `portalEnabled`, privacy notice version). Never returns recruiter notes, weights, or internal IDs of applicants.
- **Errors:** `404` if job does not exist, is closed, or `portalEnabled` is `false`.

### 4.4 Public Candidate Application (Slug Alias) — `POST /api/public/jobs/:slug/apply` (Auth: Public, Rate-Limited)
- **Headers:** Optional `Idempotency-Key`.
- **Content-Type:** `multipart/form-data`
  - Fields: `fullName`, `email`, `phone` (optional), `githubUrl` (optional), `portfolioUrl` (optional), `consentAccepted` (`"true"` required), `resume` (single PDF/DOCX file).
- **Validation:** Valid email; optional URLs must pass `http`/`https` syntax validation; `consentAccepted` must be true.
- **Response `201 Created`:** `{ data: { applicationRef: "...", status: "received", submittedAt: "..." } }`.
- **Errors:** `400`/`422` validation failure, `404` closed/disabled job, `409` candidate already applied to this job, `413` too large, `415` unsupported file, `429` rate-limited.

### 4.5 Processing Status — `GET /api/jobs/:jobId/processing-status` (Auth: Recruiter)
- **Response `200 OK`:**
```json
{
  "data": {
    "jobId": "...",
    "countsByStatus": {
      "uploaded": 2,
      "parsing": 0,
      "parsed": 18,
      "parse_failed": 1,
      "extracting": 3,
      "investigating": 4,
      "scored": 22,
      "failed": 0
    },
    "activeScreeningRun": { "screeningRunId": "...", "status": "processing", "stage": "investigating" }
  }
}
```

---

## 5. Screening & Evaluation Endpoints

### 5.1 Start Screening Run — `POST /api/jobs/:jobId/screen` (Auth: Recruiter)
- **Headers:** Optional `Idempotency-Key`.
- **Request Body:** `{ "applicationIds": ["..."] }` (optional — omit to screen all eligible `parsed`/`failed` applications for the job), `{ "forceReevaluate": false }`.
- **Response `202 Accepted`:**
```json
{
  "data": {
    "screeningRunId": "676500000000000000000801",
    "jobId": "...",
    "status": "queued",
    "stage": "queued",
    "counts": { "total": 50, "processed": 0, "succeeded": 0, "failed": 0, "retried": 0 }
  }
}
```
- **Errors:** `409` if an identical active run is already queued/processing for the same job (unless scoped cleanly), `422` if job has no structured `requirements`.

### 5.2 Get Screening Run Status — `GET /api/screening-runs/:runId` (Auth: Recruiter)
- **Response `200 OK`:** Full `ScreeningRun` status, `stage`, `counts`, and sanitized `errors[]`.

### 5.3 Get Ranked Shortlist — `GET /api/jobs/:jobId/shortlist` (Auth: Recruiter)
- **Query Params:** `eligibility`, `recruiterDecision`, `minScore`, `sortBy` (`overallScore`, `evidenceCoverage`, `createdAt`), `order` (`desc`, `asc`), `search`, `page`, `limit`.
- **Response `200 OK`:** Ranked list containing `applicationId`, `candidate` summary (name/email/profiles), `overallScore`, `overriddenScore` (if any), `eligibility`, `confidence`, `evidenceCoverage`, `uncertaintyFlags[]`, `recruiterDecision`, and verification state counts (`verified`, `partially_verified`, `self_reported`, `contradicted`, `not_found`, `unavailable`).

### 5.4 Get Application Details — `GET /api/applications/:applicationId` (Auth: Recruiter)
- **Response `200 OK`:** Combined `Application`, `Candidate`, `Resume` metadata (excluding raw disk path), extracted profile, recruiter notes, decision metadata, and `latestEvaluationId`.

### 5.5 Get Candidate Evaluation — `GET /api/applications/:applicationId/evaluation` (Auth: Recruiter)
- **Response `200 OK`:** Latest `Evaluation` (or `?version=<n>`) including `weightsSnapshot`, `mandatoryChecks`, `criteriaBreakdown`, `overallScore`, `eligibility`, `evidenceCoverage`, `confidence`, `uncertaintyFlags`, grounded `report`, and `override` (if present).

---

## 6. Evidence Endpoints

### 6.1 Get Investigation Findings — `GET /api/applications/:applicationId/evidence` (Auth: Recruiter)
- **Query Params:** Optional `verificationState`, `fetchStatus`, `sourceType`.
- **Response `200 OK`:**
```json
{
  "data": {
    "applicationId": "...",
    "claims": [],
    "evidence": [],
    "summary": {
      "verified": 3,
      "partially_verified": 2,
      "self_reported": 4,
      "not_found": 1,
      "contradicted": 0,
      "unavailable": 1,
      "not_applicable": 0
    },
    "disclaimer": "Public GitHub activity can corroborate project existence and technical implementation, not conclusively prove individual authorship."
  }
}
```

### 6.2 Retry Failed Investigations — `POST /api/applications/:applicationId/reinvestigate` (Auth: Recruiter)
- **Headers:** Optional `Idempotency-Key`.
- **Request Body (optional):** `{ "evidenceIds": ["..."] }` (omit to retry all retryable failed/rate-limited/timed-out sources for this application).
- **Note:** `ssrf_blocked` and `invalid_url` records are **not** bypassed or retried blindly.
- **Response `202 Accepted`:** `{ data: { applicationId, screeningRunId, queuedEvidenceCount } }`.

---

## 7. Recruiter Workflow Endpoints

All recruiter actions append an entry to `AuditLog`.

### 7.1 Update Recruiter Decision — `PATCH /api/applications/:applicationId/status` (Auth: Recruiter)
- **Request Body:** `{ "decision": "approved" | "rejected" | "needs_review" | "pending", "note": "Optional rationale note" }`.
- **Response `200 OK`:** Updated `recruiterDecision`, `decisionUpdatedAt`, `decisionUpdatedBy`.

### 7.2 Add Recruiter Note — `POST /api/applications/:applicationId/notes` (Auth: Recruiter)
- **Request Body:** `{ "text": "Strong system design explanation in portfolio write-up." }` (1–2000 chars).
- **Response `201 Created`:** Newly created note object with author and timestamp.

### 7.3 Override Evaluation (Optional Extension) — `POST /api/applications/:applicationId/evaluation/override` (Auth: Recruiter)
- **Request Body:** `{ "overriddenScore": 78, "overriddenEligibility": "eligible", "reason": "Verified closed-source project references." }` (`reason` required, min 10 chars).
- **Response `200 OK`:** Updated `Evaluation` preserving original deterministic `overallScore`.

> **Security rule:** API contracts must be agreed upon before parallel frontend and backend implementation. Never return private resume storage paths or URLs to unauthorized users.
