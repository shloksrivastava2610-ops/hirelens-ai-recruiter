# API Contracts — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Base URL:** `/api` (configured via `VITE_API_URL=http://localhost:5000/api`)  
**Format:** JSON (`application/json`), except resume uploads (`multipart/form-data`)

---

## 1. Global Conventions

### Authentication
- **Protected (Recruiter):** Requires valid JWT stored in an **HttpOnly cookie** (`Secure` in production, `SameSite` policy, credentialed CORS restricted to `CLIENT_URL`, and CSRF protection via `X-CSRF-Token` / origin checks — implemented in Phase 2). Development uses a seeded recruiter account; **open public recruiter registration is not part of the MVP**.
- **Public (Candidate Portal):** Strictly scoped endpoints allowing open job viewing and application submission, protected by rate limits, file checks, and consent validation.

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
- Auth routes (`/api/auth/login`, `/api/auth/logout`, `/api/auth/me`) will be implemented in Phase 2 using HttpOnly JWT cookies and a seeded development recruiter account (no open public recruiter registration in MVP).

---

## 3. Jobs Endpoints

### 3.1 Create Job — `POST /api/jobs` (Auth: Recruiter)
**Request Body (Zod-validated):**
```json
{
  "title": "Backend Engineer (Node.js)",
  "department": "Engineering",
  "location": "Remote",
  "employmentType": "full_time",
  "rawDescription": "We are hiring a Node.js engineer experienced with Express and MongoDB...",
  "portalEnabled": true,
  "scoringWeights": {
    "technicalSkills": 35,
    "relevantExperience": 25,
    "projectRelevance": 20,
    "problemSolvingEvidence": 10,
    "preferredRequirements": 10
  }
}
```
- **Validation:** `title` required (2–140 chars); `rawDescription` required (min 20 chars); `scoringWeights` optional (defaults applied) and must sum to `100`.
- **Response `201 Created`:** Created `Job` object with generated `slug`.

### 3.2 List Jobs — `GET /api/jobs` (Auth: Recruiter)
- **Query Params:** `status`, `search`, `page` (default `1`), `limit` (default `20`, max `100`).
- **Response `200 OK`:** Array of `Job` summaries plus application counts and latest screening status.

### 3.3 Get Job Details — `GET /api/jobs/:jobId` (Auth: Recruiter)
- **Response `200 OK`:** Full `Job` document including `requirements`, `scoringWeights`, `generatedPosting`, `distributionRecommendations`.
- **Errors:** `400` invalid ObjectId, `404` job not found.

### 3.4 Update Job — `PATCH /api/jobs/:jobId` (Auth: Recruiter)
- **Request Body:** Partial subset of `title`, `status`, `location`, `employmentType`, `rawDescription`, `requirements`, `scoringWeights`, `portalEnabled`.
- **Validation:** Updating `scoringWeights` requires all 5 keys summing to `100`. Does **not** retroactively overwrite historical `Evaluation` snapshots; recruiters trigger re-screening to apply new weights.
- **Response `200 OK`:** Updated `Job`.

### 3.5 Analyse Job Description — `POST /api/jobs/:jobId/analyze` (Auth: Recruiter)
- **Request Body (optional):** `{ "rawDescription": "override text if analyzing unsaved edits" }`.
- **Behavior:** Invokes `jd-agent.js` with Gemini structured JSON output validated by Zod, persists structured `requirements` on `Job` (preserving recruiter approval flow).
- **Response `200 OK`:** `{ jobId, requirements: { mandatorySkills, preferredSkills, skillEquivalences, minYearsExperience, maxYearsExperience, educationNotes, domainKeywords } }`.
- **Errors:** `422` unreadable/empty JD, `502`/`504` AI provider failure.

### 3.6 Generate Job Description & Distribution Plan — `POST /api/jobs/:jobId/generate-description` (Auth: Recruiter)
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
