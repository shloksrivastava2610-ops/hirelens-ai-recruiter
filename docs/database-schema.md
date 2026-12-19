# Database Schema — HireLens (MongoDB / Mongoose)

**Status:** Draft (Pre-Implementation Baseline)  
**Database:** MongoDB Atlas via Mongoose (`backend/src/models/`)

---

## 1. Core Modeling Principle: `Candidate` vs. `Application`

A single person may apply to multiple jobs over time. HireLens strictly separates identity from job-specific evaluation:

- **`Candidate`** stores reusable, deduplicated person-level identity (contact info, canonical profiles).
- **`Application`** stores the job-specific submission linking `jobId` + `candidateId` + `resumeId`, along with screening status, recruiter workflow state, and override decisions.
- **`Claim`**, **`Evidence`**, and **`Evaluation`** belong to an **`Application`** (not globally to `Candidate`) so evidence snapshots, verification states, and scoring always reflect what the candidate submitted for *that specific role at that point in time*.

All collections enable Mongoose `timestamps: true` (`createdAt`, `updatedAt`).

## 2. Entity Relationship Diagram

```mermaid
erDiagram
    User ||--o{ Job : creates
    Job ||--o{ Application : receives
    Job ||--o{ ScreeningRun : executes
    Candidate ||--o{ Application : submits
    Application ||--|| Resume : uses
    Application ||--o{ Claim : extracts
    Application ||--o{ Evidence : collects
    Claim }o--o{ Evidence : cites
    Application ||--o{ Evaluation : scored_by
    ScreeningRun ||--o{ Evaluation : produces
    User ||--o{ AuditLog : performs
    Application ||--o{ AuditLog : tracks
```

## 3. Collection Specifications

### 3.1 `User` (`users`)
Recruiter/admin accounts who manage jobs and review candidates.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `email` | String | Yes | Lowercase, trimmed, valid email, **unique** |
| `passwordHash` | String | Yes | Strong adaptive hash (bcrypt/scrypt/argon2); `select: false` |
| `name` | String | Yes | 2–100 chars |
| `role` | String | Yes | Enum: `recruiter`, `admin` (default: `recruiter`) |
| `organization` | String | No | Optional org/team label |
| `isActive` | Boolean | Yes | Default: `true` |
| `lastLoginAt` | Date | No | Updated on sign-in |

- **Indexes:** `{ email: 1 }` (unique).

### 3.2 `Job` (`jobs`)
Job definition, extracted requirements, scoring configuration, and generated posting.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `createdBy` | ObjectId (`User`) | Yes | Owner recruiter |
| `title` | String | Yes | 2–140 chars |
| `slug` | String | Yes | URL-safe public identifier for `/apply/:slug`, **unique** |
| `department` | String | No | e.g., Engineering |
| `location` | String | No | City / Remote / Hybrid |
| `employmentType` | String | No | Enum: `full_time`, `part_time`, `contract`, `internship` |
| `status` | String | Yes | Enum: `draft`, `open`, `paused`, `closed`, `archived` |
| `rawDescription` | String | Yes | Original recruiter-provided JD text |
| `generatedPosting` | Object | No | `{ summary, responsibilities[], qualifications[], niceToHave[], generatedAt, approvedByRecruiter }` |
| `distributionRecommendations` | Array | No | `[{ platform, rationale, priority }]` |
| `requirements` | Object | No | Extracted/edited structured criteria: `{ mandatorySkills[], preferredSkills[], skillEquivalences[], minYearsExperience, maxYearsExperience, educationNotes, domainKeywords[], rawAnalysisVersion }` |
| `scoringWeights` | Object | Yes | Defaults: `{ technicalSkills: 35, relevantExperience: 25, projectRelevance: 20, problemSolvingEvidence: 10, preferredRequirements: 10 }`; must sum to `100` |
| `portalEnabled` | Boolean | Yes | Default: `false` (true enables public `/apply/:slug`) |

- **Indexes:** `{ slug: 1 }` (unique), `{ createdBy: 1, status: 1 }`, `{ createdAt: -1 }`.

### 3.3 `Candidate` (`candidates`)
Deduplicated person-level record shared across multiple job applications.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `fullName` | String | Yes | Extracted or submitted full name |
| `email` | String | No | Lowercase, normalized (sparse unique when present) |
| `phone` | String | No | Normalized optional phone |
| `location` | String | No | City/country if voluntarily provided (never used in scoring) |
| `profiles` | Object | No | `{ githubUrl, portfolioUrl, linkedinUrl, otherUrls[] }` |
| `privacyStatus` | String | Yes | Enum: `active`, `deletion_requested`, `anonymized` (default: `active`) |

- **Indexes:** `{ email: 1 }` (unique, sparse), `{ "profiles.githubUrl": 1 }` (sparse).
- **Note:** Protected attributes (age, gender, race, religion, marital status, disability, photo) are **never** stored here.

### 3.4 `Application` (`applications`)
Represents one candidate applying to one job.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `jobId` | ObjectId (`Job`) | Yes | Target job |
| `candidateId` | ObjectId (`Candidate`) | Yes | Linked person record |
| `resumeId` | ObjectId (`Resume`) | Yes | Submitted resume snapshot for this application |
| `source` | String | Yes | Enum: `bulk_upload`, `public_portal`, `manual` |
| `submittedLinks` | Object | No | Links explicitly provided on application form |
| `consent` | Object | No | `{ accepted: Boolean, acceptedAt: Date, noticeVersion: String }` (required for `public_portal`) |
| `processingStatus` | String | Yes | Enum: `uploaded`, `parsing`, `parsed`, `parse_failed`, `extracting`, `investigating`, `scored`, `failed` |
| `processingError` | Object | No | `{ stage, code, message, retryable }` |
| `recruiterDecision` | String | Yes | Enum: `pending`, `approved`, `rejected`, `needs_review` (default: `pending`) |
| `decisionUpdatedBy` | ObjectId (`User`) | No | Last recruiter who changed decision |
| `decisionUpdatedAt` | Date | No | Timestamp of last decision update |
| `recruiterNotes` | Array | No | `[{ authorId, text, createdAt }]` |
| `latestEvaluationId` | ObjectId (`Evaluation`) | No | Pointer to most recent evaluation |
| `latestScreeningRunId` | ObjectId (`ScreeningRun`) | No | Pointer to most recent screening run touching this app |
| `extractedProfile` | Object | No | Job-snapshot extracted summary (`headline`, `skills[]`, `experience[]`, `education[]`, `projects[]`, `discoveredUrls[]`) |

- **Indexes:** `{ jobId: 1, candidateId: 1 }` (unique — one active application per candidate per job), `{ jobId: 1, recruiterDecision: 1 }`, `{ jobId: 1, processingStatus: 1 }`, `{ createdAt: -1 }`.

### 3.5 `Resume` (`resumes`)
File storage metadata and parsed text content.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `jobId` | ObjectId (`Job`) | Yes | Scoped job |
| `uploadedBy` | ObjectId (`User`) | No | Null for public portal submissions |
| `originalFilename` | String | Yes | Sanitized display name |
| `storageKey` | String | Yes | Internal disk/object key (never exposed directly as filesystem path) |
| `mimeType` | String | Yes | Allowed: `application/pdf`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document` |
| `sizeBytes` | Number | Yes | `1` to `MAX_FILE_SIZE_MB * 1024 * 1024` |
| `sha256` | String | Yes | Content hash for duplicate detection within a job |
| `parseStatus` | String | Yes | Enum: `pending`, `parsed`, `failed` |
| `extractedText` | String | No | Plain extracted text (`select: false` on list queries) |
| `parseMetadata` | Object | No | `{ pageCount, charCount, wordCount, isLikelyScanned, parserVersion, errorMessage }` |

- **Indexes:** `{ jobId: 1, sha256: 1 }`, `{ parseStatus: 1 }`.

### 3.6 `Claim` (`claims`)
Atomic, verifiable statements extracted from an application's resume.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `applicationId` | ObjectId (`Application`) | Yes | Owning application |
| `jobId` | ObjectId (`Job`) | Yes | Denormalized for fast querying |
| `category` | String | Yes | Enum: `skill`, `experience`, `project`, `education`, `certification`, `metric`, `authorship`, `other` |
| `statement` | String | Yes | Normalized atomic claim text |
| `sourceExcerpt` | String | Yes | Verbatim snippet from parsed resume text |
| `sourcePage` | Number | No | 1-indexed page number from PDF parser when available |
| `relatedUrls` | Array | No | Normalized URLs associated with this claim |
| `verificationState` | String | Yes | Enum: `verified`, `partially_verified`, `self_reported`, `not_found`, `contradicted`, `unavailable`, `not_applicable` |
| `evidenceIds` | [ObjectId (`Evidence`)] | Yes | May be empty **only** for `self_reported`, `not_found`, `unavailable`, `not_applicable` |
| `verificationDimension` | String | No | Enum: `project_existence`, `implementation_evidence`, `contribution_evidence`, `claim_consistency`, `unverifiable` |
| `confidence` | String | Yes | Enum: `high`, `medium`, `low`, `none` |
| `rationale` | String | No | Concise explanation grounded strictly in cited `evidenceIds` |
| `discrepancy` | String | No | Populated when `verificationState` is `contradicted` or `partially_verified` |
| `verifiedAt` | Date | No | Last verification timestamp |

- **Indexes:** `{ applicationId: 1, verificationState: 1 }`, `{ jobId: 1, verificationState: 1 }`.

### 3.7 `Evidence` (`evidences`)
Immutable snapshots of external investigation results.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `applicationId` | ObjectId (`Application`) | Yes | Owning application |
| `jobId` | ObjectId (`Job`) | Yes | Denormalized for fast querying |
| `sourceType` | String | Yes | Enum: `github_profile`, `github_repo`, `github_readme`, `github_manifest`, `github_commits`, `website`, `portfolio`, `certificate`, `other` |
| `url` | String | Yes | Canonical external URL investigated |
| `finalUrl` | String | No | Final URL after validated redirects |
| `fetchStatus` | String | Yes | Enum: `success`, `not_found`, `private_or_forbidden`, `rate_limited`, `timeout`, `ssrf_blocked`, `invalid_url`, `error` |
| `httpStatus` | Number | No | HTTP status code if a response was received |
| `fetchedAt` | Date | Yes | UTC timestamp of retrieval |
| `contentHash` | String | No | SHA-256 of extracted snippet/payload |
| `summary` | String | No | Safe, plain-text extracted summary (no raw HTML) |
| `metadata` | Object | No | Structured facts (e.g., repo `languages`, `stars`, `forks`, `isFork`, `defaultBranch`, `dependencies[]`, `commitCountSample`, `authorCommitRatio`, `pushedAt`, `pageTitle`) |
| `attemptCount` | Number | Yes | Default: `1` |
| `claimIds` | [ObjectId (`Claim`)] | No | Associated claim IDs referencing this evidence record |
| `limitations` | [String] | No | Explicit verification caveats (e.g., `commit_sample_only`, `cannot_prove_authorship`, `truncated_content`) |
| `errorMessage` | String | No | Sanitized error explanation if fetch failed |

- **Indexes:** `{ applicationId: 1, sourceType: 1 }`, `{ applicationId: 1, url: 1 }`, `{ fetchStatus: 1 }`.

### 3.8 `Evaluation` (`evaluations`)
Versioned, deterministic scoring snapshot and grounded AI investigation report for an application.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `applicationId` | ObjectId (`Application`) | Yes | Owning application |
| `jobId` | ObjectId (`Job`) | Yes | Target job |
| `screeningRunId` | ObjectId (`ScreeningRun`) | No | Run that generated this evaluation |
| `version` | Number | Yes | Incremented per re-evaluation |
| `scoringConfigVersion` | String | Yes | Identifier of deterministic scoring algorithm |
| `weightsSnapshot` | Object | Yes | Exact weights applied (must sum to `100`) |
| `eligibility` | String | Yes | Enum: `eligible`, `needs_review`, `ineligible`, `insufficient_data` |
| `mandatoryChecks` | Array | No | `[{ requirement, status, evidenceIds[], note }]` |
| `criteriaBreakdown` | Array | Yes | `[{ key, label, weight, rawScore, weightedScore, evidenceCoverage, missingInfo[], rationale }]` |
| `overallScore` | Number | Yes | Deterministic `0`–`100` (computed in backend only) |
| `evidenceCoverage` | Number | Yes | `0`–`1` ratio of verifiable claims backed by retrieved evidence |
| `confidence` | String | Yes | Enum: `high`, `medium`, `low` |
| `uncertaintyFlags` | Array | No | Strings e.g. `missing_github`, `private_repo`, `rate_limited`, `scanned_pdf`, `contradicted_claim` |
| `report` | Object | No | Grounded narrative from `report-agent.js`: `{ executiveSummary, verifiedStrengths[], concernsAndGaps[], contradictions[], interviewQuestions[], citationEvidenceIds[] }` |
| `override` | Object | No | `{ overriddenScore, overriddenEligibility, reason, overriddenBy, overriddenAt }` (preserves original `overallScore`) |

- **Indexes:** `{ applicationId: 1, version: -1 }`, `{ jobId: 1, overallScore: -1 }`, `{ jobId: 1, eligibility: 1 }`.

### 3.9 `ScreeningRun` (`screening_runs`)
Tracks an asynchronous batch or single-application screening run.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `jobId` | ObjectId (`Job`) | Yes | Target job |
| `triggeredBy` | ObjectId (`User`) | Yes | Recruiter who launched the run |
| `idempotencyKey` | String | No | Optional client key to prevent duplicate runs |
| `status` | String | Yes | Enum: `queued`, `processing`, `completed`, `partial_failure`, `failed`, `cancelled` |
| `stage` | String | Yes | Enum: `queued`, `parsing`, `extracting`, `investigating`, `verifying`, `scoring`, `reporting`, `done` |
| `applicationIds` | [ObjectId (`Application`)] | Yes | Scope of this run |
| `counts` | Object | Yes | `{ total, processed, succeeded, failed, retried }` |
| `startedAt` | Date | No | Worker pickup time |
| `completedAt` | Date | No | Completion time |
| `errors` | Array | No | `[{ applicationId, stage, code, message }]` |

- **Indexes:** `{ jobId: 1, createdAt: -1 }`, `{ status: 1 }`, `{ jobId: 1, idempotencyKey: 1 }` (unique, sparse).

### 3.10 `AuditLog` (`audit_logs`)
Append-only trail of security-relevant and recruiter actions.

| Field | Type | Req | Notes / Validation |
| --- | --- | --- | --- |
| `actorId` | ObjectId (`User`) | No | Null for system or public portal events |
| `actorType` | String | Yes | Enum: `recruiter`, `admin`, `system`, `candidate_portal` |
| `action` | String | Yes | e.g., `job.created`, `screening.started`, `application.approved`, `application.rejected`, `evaluation.overridden`, `evidence.retried`, `candidate.deletion_requested` |
| `resourceType` | String | Yes | e.g., `Job`, `Application`, `Evaluation`, `ScreeningRun`, `Candidate` |
| `resourceId` | ObjectId | Yes | Target document ID |
| `jobId` | ObjectId (`Job`) | No | Optional job scope |
| `metadata` | Object | No | Minimal before/after summary (no raw resume text, passwords, or secrets) |
| `ipHash` | String | No | Optional salted hash for abuse investigation |

- **Indexes:** `{ resourceType: 1, resourceId: 1, createdAt: -1 }`, `{ jobId: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`.

## 4. Example Documents

### `Application` (abbreviated)
```json
{
  "_id": "676500000000000000000201",
  "jobId": "676500000000000000000101",
  "candidateId": "676500000000000000000301",
  "resumeId": "676500000000000000000401",
  "source": "bulk_upload",
  "processingStatus": "scored",
  "recruiterDecision": "needs_review",
  "latestEvaluationId": "676500000000000000000701",
  "recruiterNotes": [
    {
      "authorId": "676500000000000000000001",
      "text": "Strong backend repo; confirm production ownership during screen.",
      "createdAt": "2026-12-20T10:15:00.000Z"
    }
  ]
}
```

### `Claim` (abbreviated)
```json
{
  "_id": "676500000000000000000501",
  "applicationId": "676500000000000000000201",
  "jobId": "676500000000000000000101",
  "category": "project",
  "statement": "Built an Express and MongoDB REST API with JWT authentication.",
  "sourceExcerpt": "TaskFlow API — Node.js, Express, MongoDB, JWT auth",
  "relatedUrls": ["https://github.com/example-dev/taskflow-api"],
  "verificationState": "partially_verified",
  "evidenceIds": ["676500000000000000000601", "676500000000000000000602"],
  "verificationDimension": "implementation_evidence",
  "confidence": "medium",
  "rationale": "Repository exists with Express and Mongoose dependencies in package.json (676500000000000000000602); individual authorship cannot be conclusively proven from public history alone."
}
```

### `Evidence` (abbreviated)
```json
{
  "_id": "676500000000000000000602",
  "applicationId": "676500000000000000000201",
  "jobId": "676500000000000000000101",
  "sourceType": "github_manifest",
  "url": "https://github.com/example-dev/taskflow-api/blob/main/package.json",
  "fetchStatus": "success",
  "httpStatus": 200,
  "fetchedAt": "2026-12-20T10:02:14.000Z",
  "contentHash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  "metadata": {
    "dependencies": ["express", "mongoose", "jsonwebtoken", "zod"]
  },
  "attemptCount": 1
}
```
