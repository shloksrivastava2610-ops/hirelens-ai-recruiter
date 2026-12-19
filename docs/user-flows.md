# User Flows — HireLens

**Status:** Draft (Pre-Implementation Baseline)

---

## 1. End-to-End Recruiter Journey

```mermaid
flowchart TD
    A["Recruiter Onboarding / Sign-In"] --> B["Dashboard & Jobs List"]
    B --> C["Create Job (Draft)<br/>title, rawDescription, weights"]
    C --> D["Analyse JD (AI + Zod)<br/>Extract mandatory & preferred reqs"]
    D --> E["Review & Edit Requirements"]
    E --> F["Optional: Generate Job Posting<br/>& Distribution Recommendations"]
    F --> G["Enable Public Portal (/apply/:slug)<br/>AND/OR Bulk Upload 50–100 Resumes"]
    G --> H["Upload Validation & Parsing Progress<br/>(accepted vs rejected, parse_failed)"]
    H --> I["Start Screening Run (202 Accepted)<br/>Extract → Investigate → Verify → Score → Report"]
    I --> J["Monitor Processing Progress<br/>(queued / processing / partial_failure / completed)"]
    J --> K["Review Ranked Shortlist<br/>(filter by eligibility, score, flags)"]
    K --> L["Open Candidate Investigation View<br/>(claims, linked evidence, score breakdown, report)"]
    L --> M{"Any failed/rate-limited<br/>evidence?"}
    M -->|"Yes"| N["Retry Failed Investigations"]
    N --> L
    M -->|"No"| O["Recruiter Decision<br/>Approve / Reject / Mark for Review<br/>+ Notes / Optional Override"]
    O --> P["Persist Decision & AuditLog"]
```

---

## 2. Detailed Recruiter Flows

### 2.1 Recruiter Onboarding & Job Creation
1. Recruiter signs in via `/login` (Phase 2).
2. Creates a new job with title, department/location, raw JD text, and initial scoring weights (`35/25/20/10/10` default).
3. Runs **Analyse JD** to extract structured mandatory skills, preferred skills, skill equivalences, and experience targets.
4. Edits any extracted requirement manually and saves.

### 2.2 Job Posting Generation & Distribution
1. From the job detail page, recruiter clicks **Generate Posting**.
2. Reviews AI-drafted summary, responsibilities, qualifications, and suggested distribution platforms with rationale.
3. Edits copy as needed, marks as approved, and optionally toggles `portalEnabled: true` to open `/apply/:slug`.

### 2.3 Bulk Resume Upload & Progress
1. Recruiter drags/drops up to 100 PDF or DOCX files.
2. Backend validates file type, magic bytes, and size per file.
3. UI displays immediate summary: accepted count, duplicate flags, and rejected files with clear reasons (e.g., unsupported type, oversized).
4. Parser status updates as files move from `uploaded` → `parsed` (or `parse_failed`).

### 2.4 Evidence Investigation & Screening Progress
1. Recruiter triggers **Start Screening**.
2. UI polls `GET /api/screening-runs/:runId` and shows stage progress (`extracting` → `investigating` → `verifying` → `scoring` → `reporting` → `done`) plus processed/failed counts.
3. Failed individual files or rate-limited external URLs never halt the entire run; the run finishes as `partial_failure` if any item needs attention.

### 2.5 Shortlist Review & Candidate Investigation
1. Recruiter opens the ranked shortlist filtered by `eligibility` (`eligible`, `needs_review`, `ineligible`, `insufficient_data`), minimum score, decision status, or uncertainty flags.
2. Clicks a candidate to inspect:
   - Deterministic score breakdown (each criterion's raw score, weight, contribution, missing info).
   - Claims grouped by verification state (`verified`, `partially_verified`, `self_reported`, `contradicted`, `not_found`, `unavailable`, `not_applicable`).
   - Exact external `Evidence` snippets, URLs, HTTP status, and fetch timestamp — plus the public-GitHub authorship caveat.
   - Grounded investigation report and suggested interview questions.
3. If sources timed out or hit rate limits, clicks **Retry Failed Investigations**.

### 2.6 Recruiter Decisions
1. Recruiter clicks **Approve**, **Reject**, or **Mark for Review** (with optional rationale note).
2. Optionally records a **Score/Eligibility Override** with mandatory written reason; HireLens retains and displays the original deterministic score alongside the override.
3. Every action appends an `AuditLog` entry.

---

## 3. Public Candidate Application Journey

```mermaid
flowchart TD
    A["Candidate opens /apply/:slug"] --> B{"Job open &<br/>portalEnabled?"}
    B -->|"No"| C["Show Closed / Not Found Message"]
    B -->|"Yes"| D["Display Public Job Details<br/>& Privacy / Evidence-Review Notice"]
    D --> E["Candidate enters Name, Email,<br/>optional Phone, GitHub & Portfolio URLs"]
    E --> F["Upload PDF or DOCX Resume<br/>& Check Required Consent Box"]
    F --> G["Submit Application<br/>(rate-limited, validated)"]
    G --> H{"Validation & Duplicate Check"}
    H -->|"Invalid file / missing consent"| I["Show Inline Error"]
    I --> E
    H -->|"Duplicate email for job"| J["Show Already Applied (409)"]
    H -->|"Valid"| K["Create/Link Candidate, Store Resume<br/>& Create Application (source: public_portal)"]
    K --> L["Display Confirmation + Reference ID"]
    L --> M["Appears in Recruiter Queue for Job"]
```

### Key Guardrails in Candidate Flow
- Candidate never sees recruiter notes, scoring weights, other applicants, or internal IDs.
- Explicit consent notice states that HireLens parses resumes, uses AI assistance to structure claims, and inspects publicly linked project URLs for human recruiter review.
- Application enters the recruiter's queue with `processingStatus: "uploaded"` / `"parsed"` for screening when the recruiter initiates a run (or per configured job workflow).
