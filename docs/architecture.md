# Architecture — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Style:** Modular Monolith

---

## 1. Architectural Principles

1. **Modular monolith over distributed complexity:** A single Node.js/Express backend with well-factored internal modules supports 50–100 resumes per job reliably, simplifies debugging, and avoids microservice overhead.
2. **Evidence-first separation of concerns:** External data gathering, AI interpretation, and deterministic scoring live in separate services with explicit MongoDB records between stages.
3. **Resilient async screening:** Long-running extraction and investigation pipelines execute in background workers tracked by `ScreeningRun` documents so HTTP requests remain responsive.
4. **Fail-soft per item:** Errors parsing one PDF, calling GitHub for one repo, or validating one Gemini response isolate to that item and surface clearly to the recruiter.
5. **Security by default:** All AI keys and tokens stay strictly on the backend; all outbound HTTP requests pass SSRF validation.

## 2. High-Level System Architecture

```mermaid
flowchart LR
    Recruiter["Recruiter Browser"] --> SPA["React + Vite SPA<br/>(frontend/)"]
    Candidate["Candidate Browser"] --> SPA
    SPA -->|"REST /api (JSON & multipart)"| API["Express API Server<br/>(backend/src/app.js)"]

    subgraph Backend["HireLens Modular Monolith (backend/)"]
        API --> MW["Middleware<br/>(Auth, Zod, Multer, RateLimit, Errors)"]
        MW --> CTRL["Controllers & Routes"]
        CTRL --> SVC["Domain Services<br/>(jobs, resume, evidence, github, website, matching, storage)"]
        SVC --> WORKER["In-Process Async Worker<br/>(backend/src/workers/)"]
        WORKER --> SVC
        SVC --> AGENTS["AI Agents (Gemini + Zod)<br/>(resume, jd, verification, report)"]
        SVC --> DET["Deterministic Scoring Engine<br/>(services/matching/)"]
    end

    SVC --> DB[("MongoDB Atlas<br/>(Mongoose)")]
    SVC --> FS[("File Storage<br/>(uploads/ local dev; object storage prod)")]
    AGENTS --> GEMINI["Gemini API"]
    SVC --> GH["GitHub REST API"]
    SVC --> WEB["Public Project / Portfolio URLs<br/>(SSRF-guarded fetch)"]
```

## 3. Frontend & Backend Responsibilities

### Frontend (`frontend/`)
- React SPA with React Router and Tailwind CSS.
- Public routes: open job view and candidate application portal (`/apply/:jobId`).
- Protected recruiter routes: dashboard, jobs list/detail, JD analyzer/generator, bulk upload & screening progress, shortlist table, candidate investigation detail & evidence drawer, settings/weights.
- Talks strictly to `VITE_API_URL` (`http://localhost:5000/api` in local dev).
- Never computes authoritative candidate scores, never calls Gemini/GitHub directly, and never holds private secrets.

### Backend (`backend/`)
- Express.js REST API (ES modules) handling auth, validation, persistence, file uploads, background screening orchestration, external investigation, AI calls, and deterministic scoring.
- Centralized error handler returning standardized JSON errors with correlation IDs.
- Exposes health endpoint (`GET /api/health`) for uptime and DB readiness checks.

## 4. AI Service Architecture

All AI calls live exclusively inside `backend/src/agents/` and share a backend-only Gemini client configured in `backend/src/config/`:

| Agent Module | Input | Output (Zod-Validated JSON) | Deterministic Post-Check |
| --- | --- | --- | --- |
| `jd-agent.js` | Raw JD text or recruiter role brief | Structured requirements (mandatory/preferred skills, experience, domain) OR generated JD posting + distribution platform suggestions | Normalize skill names; recruiter approval required before lock |
| `resume-agent.js` | Sanitized parsed resume text | Candidate identity hints, experiences, education, skills, projects, discovered URLs, atomic claims | Validate URLs syntactically; deduplicate; store as `self_reported` |
| `verification-agent.js` | Atomic `Claim` + fetched `Evidence[]` summaries | Proposed verification state, rationale, matched `evidenceIds[]`, detected discrepancies | Verify every cited `evidenceId` exists in DB; cap state if source is missing/unavailable; strip unsupported statements |
| `report-agent.js` | Verified `Claim[]`, `Evidence[]`, deterministic `Evaluation` | Executive summary, strengths, risk/gap bullets, tailored interview questions | Verify citations exist; never alter numerical scores or eligibility |

## 5. Resume Ingestion Pipeline

```mermaid
flowchart TD
    A["Recruiter Bulk Upload or<br/>Public Candidate Portal"] --> B["Multer + File Validation<br/>(MIME, ext, magic bytes, size, batch cap)"]
    B --> C["SHA-256 Hash & Storage Write<br/>(services/storage/)"]
    C --> D["Create/Match Candidate + Create Application & Resume"]
    D --> E["PDF / DOCX Text Extraction<br/>(services/resume/)"]
    E -->|"Readable text"| F["Store extractedText & quality metadata<br/>Status: parsed"]
    E -->|"Corrupt / empty / scanned"| G["Record parseError & quality flag<br/>Status: parse_failed"]
```

- Deduplication checks normalized email (for `Candidate`) and `jobId + resumeHash` (to flag duplicate uploads inside the same job without silently deleting history).
- Resume file contents are persisted independently of extraction success so recruiters can inspect errors and re-upload.

## 6. Evidence Investigation Pipeline

```mermaid
flowchart TD
    Start["Structured Claims & Discovered URLs"] --> Classify["URL Normalization & Classification<br/>(GitHub profile, GitHub repo, website/portfolio, certificate, other)"]
    Classify --> SSRF["Safe URL & SSRF Validator<br/>(scheme, DNS resolution, private/metadata IP block)"]
    SSRF -->|"Blocked"| BlockEv["Save Evidence: unavailable<br/>(reason: ssrf_blocked)"]
    SSRF -->|"Allowed"| Route{"Source Type"}
    Route -->|"GitHub"| GH["GitHub REST API Client<br/>(profile, repo meta, README, languages, tree, manifests, commits)"]
    Route -->|"Web / Portfolio / Cert"| WEB["Controlled HTTP Fetcher<br/>(redirects re-checked, timeout, max bytes, text strip)"]
    GH --> Store["Persist Evidence Records<br/>(url, status, snippet, hash, fetchedAt, metadata)"]
    WEB --> Store
    Store --> Verify["verification-agent.js<br/>(claim vs. Evidence[])"]
    Verify --> Guard["Deterministic Citation & State Guard"]
    Guard --> Save["Update Claim verificationState & evidenceIds"]
```

Concurrency and rate limits:
- Process applications in bounded worker pools (e.g., 3–5 concurrent applications, 2–3 concurrent external requests per application) to avoid exhausting GitHub API quotas or memory on 100-resume batches.
- Share a per-run cache for repeated URLs/GitHub repos (e.g., duplicate submissions or common framework docs).

## 7. Matching & Deterministic Scoring Pipeline

```mermaid
flowchart LR
    JobReqs["Job Mandatory & Preferred Requirements<br/>+ Configurable Weights"] --> Match["Deterministic Matching Engine<br/>(services/matching/)"]
    Claims["Verified Claims & Evidence Coverage"] --> Match
    Match --> Elig["Eligibility Gate<br/>(eligible / needs_review / ineligible / insufficient_data)"]
    Match --> Scores["Weighted Criterion Scores<br/>(Tech 35, Exp 25, Proj 20, PS 10, Pref 10)"]
    Elig --> Eval["Persist Evaluation Document<br/>(score breakdown, confidence, missing info)"]
    Scores --> Eval
    Eval --> Rank["Deterministic Shortlist Ranking"]
    Rank --> Report["report-agent.js<br/>(grounded narrative & interview questions)"]
```

- Every `Evaluation` snapshots the exact `weights` and `scoringConfigVersion` used so historical rankings remain reproducible even if a recruiter edits job weights later.

## 8. Database Interactions

MongoDB Atlas via Mongoose (`backend/src/models/`). Core collections:
`User`, `Job`, `Candidate`, `Application`, `Resume`, `Claim`, `Evidence`, `Evaluation`, `ScreeningRun`, `AuditLog`.

See [docs/database-schema.md](docs/database-schema.md) for field definitions, relationships, and indexes.

## 9. Asynchronous Processing

- Triggering a screening run (`POST /api/jobs/:jobId/screen`) creates a `ScreeningRun` document (`status: "queued"`), returns `202 Accepted` immediately with `screeningRunId`, and enqueues processing inside `backend/src/workers/`.
- In the modular monolith MVP, workers run **in-process** with a concurrency limiter and MongoDB-backed status tracking (no Kafka/Redis required).
- On server restart, any `ScreeningRun` stuck in `processing` can be marked interrupted/recoverable and retried safely via idempotent step checks.
- Each stage writes incremental progress counts (`totalApplications`, `processedCount`, `failedCount`, `stage`) so the frontend can poll `GET /api/screening-runs/:runId`.

## 10. External API Integrations

| Integration | Purpose | Failure Handling |
| --- | --- | --- |
| **Gemini API** | JD analysis/generation, resume extraction, claim verification, report synthesis | Strict timeout, bounded retries with exponential backoff on 429/5xx, Zod validation + 1 repair retry, fallback to `unavailable`/manual review |
| **GitHub REST API** | Profile, repo metadata, README, languages, file tree, manifests, commits | Token auth for quota, rate-limit header awareness (`X-RateLimit-Remaining`/`Reset`), 404 → `not_found`, 403/private → `unavailable`, retry on transient 5xx |
| **Public Websites** | Portfolios, deployed apps, certificate verification pages | SSRF-guarded fetch, max redirects (3), timeout (6s), max body (1 MB), HTML-to-text sanitization; failure → `unavailable` or `not_found` |

## 11. Error Handling Strategy

- Typed application errors (e.g., `ValidationError`, `AuthError`, `NotFoundError`, `ConflictError`, `RateLimitError`, `ExternalSourceError`).
- Centralized Express middleware maps errors to consistent JSON payloads with safe client-facing messages (no stack traces in production).
- Partial batch failures are stored on the relevant `Application`, `Resume`, `Evidence`, or `ScreeningRun.errors[]` entry instead of aborting the run.

## 12. Deployment Architecture

```mermaid
flowchart TB
    Users["Recruiters & Candidates"] --> FEHost["Static SPA Host<br/>(frontend/dist via CDN)"]
    FEHost -->|"HTTPS /api"| BEHost["Node.js Container / App Service<br/>(backend/)"]
    BEHost --> Atlas[("MongoDB Atlas<br/>(Managed Cluster)")]
    BEHost --> ObjStore[("Resume Storage<br/>(Local disk dev / Object Storage prod)")]
    BEHost --> ExtAPIs["Gemini API + GitHub REST API + Public Web"]
```

Hosting options and environment guidance are documented in [docs/deployment.md](docs/deployment.md).
