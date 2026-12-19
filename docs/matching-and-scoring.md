# Matching and Deterministic Scoring — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Core Rule:** Final numerical candidate scores, eligibility decisions, and rankings **must be calculated by deterministic backend code** (`backend/src/services/matching/`), never generated directly by an LLM.

---

## 1. Initial Configurable Scoring Model

The default criteria weights below are **initial configurable starting points** for the MVP — they are **not** universal hiring standards. Recruiters may adjust them per `Job` (all 5 weights must be non-negative integers summing to `100`):

| Criterion Key | Label | Default Weight | Primary Inputs |
| --- | --- | --- | --- |
| `technicalSkills` | Technical skills | **35%** | Match against mandatory & preferred technical skills, weighted by verification state |
| `relevantExperience` | Relevant experience | **25%** | Years/depth of role-relevant experience, domain alignment, progression |
| `projectRelevance` | Project relevance | **20%** | Similarity of candidate projects to job domain/responsibilities + implementation evidence |
| `problemSolvingEvidence` | Problem-solving evidence | **10%** | Evidence of testing, architecture, debugging, non-trivial engineering trade-offs, system design |
| `preferredRequirements` | Preferred requirements | **10%** | Match against nice-to-have skills, certifications, domain bonuses |
| **Total** | | **100%** | |

> Historical `Evaluation` records always store a `weightsSnapshot` and `scoringConfigVersion` so past rankings remain reproducible even if a recruiter later changes a job's weights.

## 2. Job Requirement Extraction & Approval

1. `jd-agent.js` extracts structured requirements from `Job.rawDescription`:
   - `mandatorySkills[]` (non-negotiable requirements)
   - `preferredSkills[]` (bonus requirements)
   - `skillEquivalences[]` (e.g., `["PostgreSQL", "Postgres"]`, `["Node.js", "Express.js", "Node"]`)
   - `minYearsExperience`, `maxYearsExperience`
   - `educationNotes`
   - `domainKeywords[]`
2. Recruiters review and can edit/remove/promote requirements before running screening.
3. Sensitive/protected attributes are explicitly excluded from requirement extraction and scoring.

## 3. Skill Equivalence Normalization

Deterministic normalization maps aliases before matching:
- Lowercase, strip punctuation variance (`node.js` → `nodejs`, `react.js` → `react`, `mongo` → `mongodb`).
- Apply recruiter-approved `Job.requirements.skillEquivalences[]` and a small, audited static alias map maintained in `backend/src/services/matching/`.
- Do not assume broad equivalence without explicit mapping (e.g., `Java` ≠ `JavaScript`; `ML` ≠ `Frontend`).

## 4. Evidence-Backed Criterion Scoring

Each criterion produces a deterministic `rawScore` in `[0, 100]`, multiplied by `weight / 100`:

$$\text{overallScore} = \sum_{i=1}^{5} \text{rawScore}_i \times \frac{\text{weight}_i}{100}$$

### Evidence Confidence Multipliers (Initial Configurable Defaults)

When a resume claim supports a requirement or project, its verification state modulates its credit without silently punishing candidates whose work is legitimately closed-source:

| Claim `verificationState` | Illustrative Credit Factor | Rationale |
| --- | --- | --- |
| `verified` | `1.00` | Directly supported by stored external evidence |
| `partially_verified` | `0.80` | Core artifact/stack exists; subset of claim unobservable |
| `self_reported` | `0.60` | Unverified resume statement (no link provided; e.g., private employer work) |
| `unavailable` | `0.55` | Link existed but could not be inspected (private repo, timeout, rate limit) — do not penalize as dishonest |
| `not_found` | `0.25` | Provided link returned `404` / broken; flag clearly for recruiter review |
| `contradicted` | `0.00` | Retrieved evidence materially conflicts with the claim; emit contradiction warning |
| `not_applicable` | Excluded | Not used in numerator or denominator |

> Exact factors are versioned inside `scoringConfigVersion` (e.g., `v1.0-initial`) and must be covered by unit tests.

### Avoiding Unfair Penalty for Private Work
- Candidates with strictly closed-source enterprise experience often lack public GitHub links.
- Their `evidenceCoverage` and `confidence` will reflect lower external observability, and `uncertaintyFlags` will include `missing_github` or `private_repo` — **not** `contradicted`.

## 5. Mandatory Requirements & Eligibility Gate

Eligibility is computed **separately** from `overallScore` so a candidate with high preferred skills cannot silently bypass a mandatory gap:

| `eligibility` State | Rule (Deterministic) |
| --- | --- |
| `eligible` | All mandatory requirements are satisfied (at least `verified`, `partially_verified`, or credible `self_reported` meeting experience threshold) and no unresolved critical contradiction invalidates a mandatory requirement. |
| `needs_review` | One or more mandatory requirements are `unavailable`, ambiguous, partially met, or contradicted — human recruiter inspection required. |
| `ineligible` | Clearly missing one or more mandatory requirements (absent from resume and evidence) or below explicit mandatory minimum threshold after review. |
| `insufficient_data` | Resume failed parsing (`parse_failed`), was empty/scanned, or extraction could not run cleanly. |

## 6. Ranking Rules

Shortlist sorting (`GET /api/jobs/:jobId/shortlist`) is deterministic:
1. Primary sort (default): `eligibility` tier order (`eligible` → `needs_review` → `ineligible` → `insufficient_data`) **or** recruiter-selected filter.
2. Secondary sort (default): `overallScore` descending (using `override.overriddenScore` only when explicitly toggled/displayed alongside original score).
3. Tie-breakers: `evidenceCoverage` descending → count of `verified` mandatory claims descending → earlier `Application.createdAt`.

## 7. Missing Information, Confidence & Uncertainty

Every `Evaluation` records:
- **`evidenceCoverage`** (`0.0`–`1.0`): `(verified + partially_verified + contradicted claims) / total verifiable claims`.
- **`confidence`** (`high`, `medium`, `low`):
  - `high`: parsed cleanly, `evidenceCoverage >= 0.6`, no rate-limited/timed-out critical sources.
  - `medium`: parsed cleanly, partial external coverage (`0.25 <= coverage < 0.6`) or minor unavailable sources.
  - `low`: `parse_failed`, very low coverage (`< 0.25`), major unavailable sources, or active contradictions.
- **`missingInfo[]`:** Explicit list of job requirements not addressed by the resume or evidence.
- **`uncertaintyFlags[]`:** Machine-readable flags (e.g., `missing_github`, `private_repo`, `rate_limited`, `broken_link`, `contradicted_claim`, `scanned_pdf`, `forked_repo`).

## 8. Recruiter Overrides

Recruiters retain full authority over final outcomes:
- Overrides via `POST /api/applications/:applicationId/evaluation/override` store `override.overriddenScore`, `override.overriddenEligibility`, `override.reason` (mandatory), `overriddenBy`, and `overriddenAt`.
- **Immutability rule:** Original `overallScore`, `eligibility`, and `criteriaBreakdown` are **never** overwritten.
- UI displays both the deterministic HireLens score and the recruiter override badge side by side.
- Every override appends an `AuditLog` record.
