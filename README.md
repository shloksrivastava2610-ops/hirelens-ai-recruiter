# HireLens

**Evidence-backed AI recruitment intelligence — verify claims before you shortlist.**

> **Project Status:** **Live in production** on branch `feat/phase-2-auth-jobs`. Core **Resume Verification & Candidate Intelligence** workspace (up to 100 PDF resumes per analysis), SSRF-safe GitHub & website investigation, citation-guarded claim verification, deterministic weighted scoring (`35/25/20/10/10`), analytics dashboard, candidate comparison, and the single persistent **AI Recruitment Analyst** chatbot are deployed and verified.

## Live Deployment

| Component | URL / Host | Status |
| --- | --- | --- |
| **Web App (Frontend + `/api` proxy)** | https://hirelens-ai-recruiter.vercel.app (Vercel) | Live |
| **Backend API** | https://backend-production-20426dab.up.railway.app (Railway) | Live |
| **Health Check** | https://hirelens-ai-recruiter.vercel.app/api/health | `200 OK` (MongoDB connected) |
| **Database** | MongoDB Atlas | Connected |

- **Evaluation access:** Login is currently **inactive** (`EVALUATOR_MODE=true` on Railway) so reviewers and judges open the **Verify Resumes** workspace directly without signing in. Set `EVALUATOR_MODE=false` (or remove the variable) in Railway to re-enable HttpOnly JWT recruiter authentication.
- **Same-origin API proxy:** `frontend/vercel.json` proxies `/api/:path*` to the Railway backend and serves `/index.html` for SPA deep links (`/analyst`, `/analyses/:id`, `/history`).
- **Cross-origin CSRF support:** `POST /api/auth/login` and `GET /api/auth/me` return the non-secret double-submit `csrfToken` alongside the `hl_csrf` cookie, keeping mutating requests working whether proxied or called cross-origin.

---

## Product Overview

HireLens is a production-minded AI HR Recruiter Agent built for the **SuperKreatives Buildathon**. It helps recruiters move beyond keyword-based resume screening by extracting structured claims from resumes, investigating publicly accessible project evidence (GitHub profiles/repositories, live websites, portfolios, and certificate URLs), cross-checking resume claims against fetched evidence, and generating transparent, deterministic, evidence-backed candidate scores.

Recruiters always retain control over final hiring decisions.

## Problem Statement

Hiring teams reviewing 50–100+ applications per role face three compounding problems:

1. **Unverified claims at scale:** Resumes are self-reported. Manually opening GitHub profiles, repositories, portfolios, and live demos for dozens of applicants is slow and inconsistent.
2. **Opaque AI screening:** Typical LLM-based screeners output black-box scores, hallucinate skills or experience, and treat unsupported claims as facts.
3. **Fragmented workflows:** Job description analysis, bulk resume screening, evidence review, job posting distribution, and public candidate intake are scattered across disconnected tools.

## Solution

HireLens combines a **modular monolithic web application** with an **evidence-first AI investigation engine**:

- Parses bulk PDF and DOCX resumes into structured candidate profiles and atomic claims.
- Separates AI extraction/synthesis (Gemini API with Zod-validated JSON schemas) from **deterministic scoring** in backend code.
- Safely investigates public URLs (GitHub REST API and SSRF-protected website inspection) with explicit timeouts, retries, and rate-limit handling.
- Labels every claim with a transparent verification state (`verified`, `partially_verified`, `self_reported`, `not_found`, `contradicted`, `unavailable`, `not_applicable`) backed by stored `Evidence` records.
- Keeps recruiters in the loop with override capabilities, review notes, and audit logs.

## Planned Core Features

- Job creation, structured job description (JD) analysis, and mandatory vs. preferred requirement extraction.
- Bulk PDF and DOCX resume upload (targeting ~50–100 resumes per job).
- Structured candidate extraction and separation between `Candidate` identity and per-job `Application` records.
- Automatic discovery of project links, GitHub profiles/repositories, portfolios, live demos, and certificate URLs.
- Controlled external evidence investigation and claim-to-evidence cross-checking.
- Inconsistency, unsupported claim, and missing-information detection.
- Configurable deterministic weighted scoring and ranked shortlists.
- Grounded candidate investigation reports and recruiter review workflows (approve, reject, mark for review, add notes).
- AI-assisted professional job description generation and distribution platform recommendations.
- Public candidate application portal.

## Key Differentiators

- **Evidence-first verification:** No claim is marked verified without linking to a stored external `Evidence` record.
- **Strict honesty about authorship:** Public GitHub activity can corroborate project existence and technical implementation, not conclusively prove individual authorship.
- **Deterministic scoring boundary:** The LLM never outputs final numerical candidate scores or hiring decisions.
- **Prompt injection resilience:** Resume text and scraped web pages are treated as untrusted data, never instructions.
- **Recruiter control & auditability:** Overrides, decisions, and notes are persisted in `AuditLog`.

## Technology Stack

| Layer | Planned Technology |
| --- | --- |
| Frontend | React, Vite, Tailwind CSS, React Router |
| Backend | Node.js (>= 20), Express.js, JavaScript ES Modules |
| Database | MongoDB Atlas, Mongoose |
| AI Integration | Gemini API via official `@google/genai` SDK (backend-only, model via `GEMINI_MODEL`), Zod validation |
| Resume Processing | PDF parser, DOCX parser, Multer (file uploads) |
| Evidence Investigation | GitHub REST API, controlled SSRF-safe website inspection |
| Testing | Vitest + Supertest for backend APIs |

No microservices, Kubernetes, Kafka, vector databases, or heavy agent frameworks are used.

## Architecture Overview

HireLens uses a **modular monolith** with a React SPA frontend, an Express REST API backend, MongoDB Atlas for persistence, and backend-only AI and external investigation services. Asynchronous screening runs process batches of 50–100 resumes without blocking HTTP requests.

See [docs/architecture.md](docs/architecture.md) for Mermaid diagrams and pipeline details.

## Repository Structure

```text
hirelens-ai-recruiter/
├── README.md
├── AGENTS.md                         # Mandatory engineering & AI-agent rules
├── .gitignore
├── .env.example                      # Root env reference template
├── package.json                      # npm workspaces root (frontend, backend)
├── LICENSE
├── docs/                             # Complete product, architecture & safety specs
│   ├── product-requirements.md
│   ├── architecture.md
│   ├── database-schema.md
│   ├── api-contracts.md
│   ├── evidence-verification.md
│   ├── matching-and-scoring.md
│   ├── ai-guardrails.md
│   ├── security-and-privacy.md
│   ├── testing-and-evaluation.md
│   ├── implementation-plan.md
│   ├── user-flows.md
│   └── deployment.md
├── frontend/                         # React + Vite SPA workspace (@hirelens/frontend)
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/{common,dashboard,jobs,candidates,evidence,screening,layout}/
│   │   ├── pages/
│   │   ├── layouts/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── context/
│   │   ├── utils/
│   │   ├── constants/
│   │   ├── App.jsx                   # Placeholder
│   │   └── main.jsx                  # Placeholder
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js                # Placeholder
│   └── .env.example
├── backend/                          # Express + Mongoose API workspace (@hirelens/backend)
│   ├── src/
│   │   ├── config/
│   │   ├── routes/
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── validators/
│   │   ├── services/{resume,evidence,github,website,matching,jobs,storage}/
│   │   ├── agents/{resume-agent,jd-agent,verification-agent,report-agent}.js
│   │   ├── workers/
│   │   ├── utils/
│   │   ├── app.js                    # Placeholder
│   │   └── server.js                 # Placeholder
│   ├── tests/{unit,integration,fixtures}/
│   ├── uploads/                      # Ignored by git except .gitkeep
│   ├── package.json
│   └── .env.example
├── sample-data/                      # Synthetic fixtures only (no real resumes)
│   ├── resumes/{valid-pdf,valid-docx,edge-cases}/
│   ├── job-descriptions/
│   └── expected-results/
├── scripts/                          # Utility & evaluation scripts (none yet)
└── .github/
    ├── ISSUE_TEMPLATE/bug_report.md
    └── PULL_REQUEST_TEMPLATE.md
```

## Installation Prerequisites

- **Node.js** `>= 20.0.0`
- **npm** `>= 10.0.0` (workspaces support)
- **MongoDB Atlas** cluster (or local MongoDB instance for development)
- **Gemini API key** (backend-only)
- **GitHub Personal Access Token** (recommended for higher REST API rate limits during public repository investigation)

## Local Setup Instructions

```bash
# 1. Clone the repository
git clone https://github.com/shloksrivastava2610-ops/hirelens-ai-recruiter.git
cd hirelens-ai-recruiter

# 2. Install workspace dependencies
npm install

# 3. Configure environment files (never commit .env files)
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
# Edit backend/.env and frontend/.env with your local values

# 4. Seed the single-workspace development recruiter account (configure SEED_RECRUITER_* in backend/.env first)
npm run seed:recruiter

# 5. Run backend & frontend together
npm run dev
# (Or separately: npm run dev:backend and npm run dev:frontend)
```

## Environment Configuration

| File | Purpose | Exposure |
| --- | --- | --- |
| `.env.example` | Top-level reference of core environment variables | Template only |
| `backend/.env.example` | Full backend config (`MONGODB_URI`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, upload/timeout/auth settings) | Private (server-only) |
| `frontend/.env.example` | Public SPA config (`VITE_API_URL=http://localhost:5000/api`) | Public (bundled into client) |

Never place API keys, database credentials, or GitHub tokens inside `frontend/.env`.

## Development Commands

Defined in root [package.json](package.json):

| Command | Description |
| --- | --- |
| `npm run install:all` | Install dependencies across all npm workspaces |
| `npm run dev` | Start frontend and backend dev servers concurrently via `scripts/dev.js` |
| `npm run dev:frontend` | Start Vite frontend workspace only |
| `npm run dev:backend` | Start Node `--watch` backend workspace only |
| `npm run seed:recruiter` | Idempotently create/update the seeded recruiter account from `backend/.env` |
| `npm run build` / `npm run build:frontend` | Build frontend production bundle |
| `npm test` | Run backend and frontend test scripts |
| `npm run test:backend` | Run backend tests only |
| `npm run test:frontend` | Run frontend tests only |

> Cross-platform note: On Windows PowerShell/CMD, run `npm run dev:backend` and `npm run dev:frontend` in separate terminals instead of `npm run dev`.

## API Overview

Planned REST endpoints are mounted under `/api` (full contracts in [docs/api-contracts.md](docs/api-contracts.md)):

- **Jobs:** Create, list, read, update, analyze JD, generate job posting & distribution recommendations.
- **Resume Ingestion & Portal:** Bulk resume upload, public candidate application intake, batch processing status.
- **Screening & Evaluation:** Start screening run, fetch shortlist, inspect application details & evaluation breakdown.
- **Evidence Investigation:** Retrieve findings per application, retry failed external investigations.
- **Recruiter Workflow:** Approve, reject, mark for review, override score/eligibility, add recruiter notes.

## Testing Instructions

Testing strategy, fixtures, security/adversarial tests, and evaluation metrics are specified in [docs/testing-and-evaluation.md](docs/testing-and-evaluation.md). Run `npm test` (or `npm run test:backend` / `npm run test:frontend`) to execute the Vitest + Supertest suites; backend integration tests use an isolated in-memory MongoDB instance (`mongodb-memory-server`) and never touch Atlas.

## Security Principles

- Backend-only Gemini and GitHub credentials; strict `.gitignore` for `.env` files and uploads.
- Safe URL validation and SSRF protection (block private/loopback/link-local/metadata IPs, restrict schemes to `http`/`https`, enforce timeouts and byte limits).
- Prompt injection isolation for untrusted resume and webpage text.
- File validation (MIME/extension/magic-bytes, size limits, batch limits).
- Sensitive/protected attribute exclusion from scoring and ranking.
- No real candidate resumes or secrets committed to version control.

Full details: [docs/security-and-privacy.md](docs/security-and-privacy.md).

## Current Implementation Status

| Phase | Status |
| --- | --- |
| Repository scaffold, configs, GitHub templates & complete docs | Complete |
| Phase 1 (Foundation, env validation, MongoDB connector, logger, error handling, `/api/health`, React shell, Vitest/Supertest) | Complete (`feat/foundation`) |
| Phase 2 (Seeded-recruiter HttpOnly JWT auth, CSRF, rate limiting, `User`/`Job`/`AuditLog` models, Jobs CRUD, React auth & Jobs UI, isolated tests) | Complete (`feat/phase-2-auth-jobs`, pending review) |
| Core Pipeline — Phases 3–9 (Bulk PDF/DOCX upload, parsing, `@google/genai` agents, SSRF guard, GitHub & website investigation, verification guard, deterministic scoring, shortlist, Candidate Report UI, recruiter decisions & overrides) | Complete (`feat/phase-2-auth-jobs`, pending review) |
| Phases 10–12 (JD posting generation, public candidate portal, deployment hardening & benchmark) | Vercel + Railway + MongoDB Atlas live (`EVALUATOR_MODE=true`); JD generation & public portal not started |

## Buildathon Information

- **Event:** SuperKreatives Buildathon
- **Track / Focus:** End-to-end AI HR Recruiter Agent
- **Architecture Style:** Modular monolith (React + Express + MongoDB + Gemini)

## Future Roadmap

Planned enhancements beyond the Buildathon MVP (see [docs/product-requirements.md](docs/product-requirements.md) and [docs/implementation-plan.md](docs/implementation-plan.md)):

- Multi-recruiter workspaces / RBAC and SSO.
- Object storage (S3-compatible / GCS) for resume files instead of local disk.
- Webhook integrations and direct ATS export.
- Expanded evidence sources (published npm/PyPI packages, public research articles).
- Recruiter feedback calibration for configurable scoring weights.

## Important Disclaimer

HireLens provides decision-support information, not automated employment decisions. External evidence may be incomplete, private, or unavailable. Recruiters must review candidate assessments before making any hiring decision.

## License

Licensed under the [MIT License](LICENSE).
