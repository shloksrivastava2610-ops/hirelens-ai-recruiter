# Product Requirements Document (PRD) — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Project:** HireLens — AI Recruitment Intelligence Platform  
**Context:** SuperKreatives Buildathon

---

## 1. Product Vision

HireLens enables recruiters to evaluate **50–100 candidates per job** rapidly and fairly by turning self-reported resumes into **evidence-backed candidate investigations**. Rather than relying on opaque keyword filters or hallucination-prone LLM rankings, HireLens extracts verifiable claims, safely investigates public project artifacts, surfaces contradictions and gaps, and scores applicants deterministically against job-specific requirements.

Recruiters always make the final hiring decision.

## 2. Target Users

| Persona | Goals | Pain Points |
| --- | --- | --- |
| **Technical Recruiter / Talent Acquisition Specialist** | Triage 50–100 applicants per role quickly; defend shortlists to hiring managers; draft and distribute strong JDs. | Slow manual link-checking; keyword spam; inconsistent screening notes; unclear evidence for claims. |
| **Hiring Manager / Engineering Lead** | Review top candidates with technical proof (repos, live demos, stack alignment) and targeted interview questions. | Resumes exaggerate ownership; wasting interview hours on weak or unverified skill claims. |
| **Candidate (External Applicant)** | Submit a resume and optional portfolio/GitHub links through a clean, transparent public portal. | Clunky application forms; unclear privacy notice about how submitted data and links are reviewed. |

## 3. Recruiter Problems Solved

1. **Verification bottleneck:** Manually inspecting GitHub repos, READMEs, dependencies, and portfolios across 50–100 applicants is impractical.
2. **Opaque AI scoring:** Black-box scores lack traceability, eroding trust and risking unfair rejections.
3. **False positives & exaggerated claims:** Claimed skills often lack supporting project or code evidence, or contradict public records.
4. **Disconnected tooling:** JD drafting, job distribution planning, candidate intake, screening, and review happen across too many tools.

## 4. Candidate Workflow

1. Candidate visits a public job application link (`/apply/:jobId` or slug).
2. Reviews job details, mandatory/preferred criteria, and concise privacy/evidence-review notice.
3. Uploads a PDF or DOCX resume, enters contact details and optional public links (GitHub, portfolio, live project URLs), and confirms submission consent.
4. Receives confirmation with an application reference ID; backend stores the resume, creates/updates the `Candidate`, creates an `Application`, and queues processing for the recruiter.

## 5. Functional Requirements (FR)

### Jobs & JD Intelligence
- **FR-1:** Recruiters can create, view, edit, and archive jobs.
- **FR-2:** Recruiters can run AI-assisted JD analysis to extract structured mandatory requirements, preferred requirements, technical skills, experience expectations, and role domain.
- **FR-3:** Recruiters can review and edit extracted requirements before screening begins.
- **FR-4:** Recruiters can generate a polished job description/posting from role notes and receive recommendations for suitable distribution platforms (e.g., LinkedIn, GitHub-adjacent communities, niche engineering boards) with rationale.

### Resume Ingestion & Candidate Portal
- **FR-5:** Recruiters can bulk upload PDF and DOCX resumes (target: 50–100 per job) with per-file validation and error reporting.
- **FR-6:** Candidates can submit applications through a public job application portal.
- **FR-7:** The system parses PDF/DOCX text reliably and reports corrupt/unreadable/scanned files clearly rather than failing the whole batch.
- **FR-8:** The system preserves separate `Candidate` and `Application` records so repeat applicants across different jobs retain distinct evaluations and histories.

### Extraction & Evidence Investigation
- **FR-9:** Extract structured candidate profile data, work experience, education, skills, projects, atomic claims, and all relevant URLs (GitHub profile/repos, live websites, portfolios, certificates).
- **FR-10:** Investigate publicly accessible GitHub profiles, repositories, READMEs, languages, directory structures, dependency manifests, and commit metadata via GitHub REST API.
- **FR-11:** Safely inspect public project/portfolio/certificate URLs with strict SSRF protection, timeouts, and size limits.
- **FR-12:** Assign each claim an explicit verification state (`verified`, `partially_verified`, `self_reported`, `not_found`, `contradicted`, `unavailable`, `not_applicable`) linked to `Evidence` records.
- **FR-13:** Detect inconsistencies, unsupported claims, broken/404 links, private repositories, and missing mandatory information.
- **FR-14:** Allow recruiters to retry failed or timed-out external investigations per application or batch.

### Matching, Scoring & Shortlisting
- **FR-15:** Score candidates deterministically using configurable weighted criteria (initial defaults: Technical skills 35%, Relevant experience 25%, Project relevance 20%, Problem-solving evidence 10%, Preferred requirements 10%).
- **FR-16:** Produce explicit eligibility decisions (`eligible`, `needs_review`, `ineligible`, `insufficient_data`) distinct from numerical scores.
- **FR-17:** Rank applications and display a filterable, sortable shortlist with evidence coverage indicators and confidence/uncertainty flags.

### Investigation Reports & Recruiter Workflow
- **FR-18:** Generate grounded candidate investigation reports summarizing verified strengths, unverified/contradicted claims, missing requirements, and suggested interview questions.
- **FR-19:** Recruiters can approve, reject, mark for review, override scores/eligibility with a reason, and add timestamped notes.
- **FR-20:** Record all key recruiter actions, overrides, and screening runs in an append-only `AuditLog`.

## 6. Non-Functional Requirements (NFR)

| Category | Requirement |
| --- | --- |
| **Scale** | Support batches of ~50–100 resumes per job on a single modular-monolith backend instance using controlled concurrency. |
| **Performance** | Bulk upload acknowledges immediately; screening runs asynchronously with live progress polling (e.g., `queued`, `processing`, `completed`, `partial_failure`, `failed`). |
| **Reliability** | Failure on one resume or external URL must never crash or abort the batch. External calls use timeouts and bounded retries. |
| **Determinism & Auditability** | Final scores and rankings are reproducible from stored data and weight configurations. All verification states link to `Evidence` IDs. |
| **Security & Privacy** | SSRF protection, upload validation, backend-only secrets, role-scoped auth, prompt injection resistance, and sensitive attribute exclusion. |
| **Maintainability** | Clear ES module boundaries, Zod schemas at API and AI boundaries, comprehensive documentation, and automated unit/integration tests. |

## 7. MVP Scope (Buildathon Core)

Included in the MVP:
- Recruiter authentication (single-org / basic auth or JWT).
- Job creation, JD analysis, and editable requirements.
- Bulk PDF/DOCX upload + parsing (50–100 resume target, tested with synthetic batch).
- Structured candidate/claim extraction + URL discovery (Gemini + Zod).
- GitHub REST API investigation + SSRF-safe website inspection.
- Claim verification state assignment with stored `Evidence` records.
- Deterministic configurable weighted scoring, eligibility, and ranked shortlist.
- Candidate investigation report with source citations and recruiter review actions (approve/reject/review/notes/overrides).
- Job posting generation + distribution platform recommendations.
- Public candidate application portal.

## 8. Advanced / Post-MVP Features

- Multi-tenant organizations, teams, and granular RBAC (Admin, Recruiter, Hiring Manager).
- Real-time Server-Sent Events (SSE) or WebSockets instead of polling for screening progress.
- Cloud object storage (S3/GCS/R2) for resumes with signed URLs and automated retention policies.
- Optical Character Recognition (OCR) for image-only scanned PDFs.
- Additional evidence sources (published npm/PyPI packages, public technical blogs, Kaggle/open-source PRs).
- ATS integrations, email notifications, and interview calendar scheduling.
- Self-serve candidate data deletion / export portal.

## 9. User Stories & Acceptance Criteria

### US-1: Analyze a Job Description
*As a recruiter, I want to paste a rough JD and extract structured mandatory and preferred requirements so I can screen candidates consistently.*
- **AC:** Submitting a JD returns Zod-validated mandatory skills, preferred skills, experience range, and role summary; recruiter can edit and save before screening.

### US-2: Bulk Upload & Track 50–100 Resumes
*As a recruiter, I want to upload up to 100 resumes at once and see which ones parsed cleanly or failed.*
- **AC:** Valid PDF/DOCX files are accepted; invalid/oversized files are rejected with per-file error reasons; valid files remain persisted even if a subset fails; `ScreeningRun` progress reflects processed/failed counts.

### US-3: Evidence-Backed Claim Verification
*As a recruiter, I want to see which resume project claims are backed by public GitHub or live-site evidence versus self-reported or contradicted.*
- **AC:** Every `verified`/`partially_verified`/`contradicted` claim displays linked `Evidence` (URL, timestamp, snippet, status); private/404 repos show `unavailable`/`not_found` rather than failing or guessing; UI explicitly notes GitHub cannot conclusively prove solo authorship.

### US-4: Transparent Scoring & Recruiter Override
*As a hiring manager, I want to inspect exactly how a candidate's score was computed and override it with a reason when needed.*
- **AC:** Score breakdown displays each criterion's raw score, weight, contribution, and evidence coverage; recruiter overrides preserve the original deterministic score and append an `AuditLog` entry.

### US-5: Public Candidate Application
*As a candidate, I want to apply to an open job directly through a public link.*
- **AC:** Unauthenticated public endpoint validates file type/size, rate-limits requests, requires consent checkbox, stores `Candidate` + `Application`, and prevents exposure of any recruiter-only data.

## 10. Out of Scope

- Automated final hiring/rejection decisions without human review.
- Scraping behind logins, paywalls, CAPTCHAs, or private repositories.
- Evaluating protected characteristics, photos, voice, video, or facial analysis.
- Real-time automated posting directly to third-party job boards (recommendations only in MVP).
- Microservices, Kubernetes, Kafka, vector databases, or complex multi-agent frameworks.
