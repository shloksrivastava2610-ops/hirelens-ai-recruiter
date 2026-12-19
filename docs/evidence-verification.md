# Evidence Verification Specification — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Core Principle:** Public evidence can corroborate claims, surface gaps, or flag contradictions — it must never be fabricated or overstated as conclusive proof of authorship.

---

## 1. Evidence Sources Investigated

| Source Type (`Evidence.sourceType`) | Investigation Method | Data Collected |
| --- | --- | --- |
| `github_profile` | GitHub REST API (`GET /users/:username`, `/repos`) | Handle existence, bio/name consistency (non-scoring), public repo count, pinned/recent repos, account creation date |
| `github_repo` | GitHub REST API (`GET /repos/:owner/:repo`) | Existence, description, visibility, `isFork`, stars/forks, license, primary language, `pushedAt`, default branch, archived status |
| `github_readme` | GitHub REST API (`/readme`, decoded UTF-8, truncated) | Project description, claimed stack, setup/architecture documentation, demo links |
| `github_manifest` | GitHub REST API (targeted fetch of `package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `pom.xml`, `Cargo.toml`, etc.) | Declared dependencies, frameworks, testing libraries, scripts, build tooling |
| `github_commits` | GitHub REST API (`/commits?per_page=...`, bounded sample) | Recent commit cadence, message quality, contributor count, commit author email/username correlation (sample-limited) |
| Repo languages & structure | GitHub REST API (`/languages`, `/git/trees/:branch?recursive=1` capped) | Language byte distribution, directory organization (`src/`, `tests/`, CI workflows, Dockerfiles) |
| `website` / `portfolio` | Controlled SSRF-guarded HTTP GET | Final URL after validated redirects, HTTP status, title, meta description, stripped plain text (truncated), presence of claimed project references |
| `certificate` | Controlled SSRF-guarded HTTP GET | Page accessibility, HTTP status, issuer domain match, title/credential text if publicly rendered (never bypasses logins/CAPTCHAs) |
| `other` | Controlled SSRF-guarded HTTP GET | Publicly readable project links (e.g., documentation pages, published write-ups) |

## 2. Canonical Verification States

Every extracted `Claim` must carry exactly one of these 7 states:

| State | Meaning | Requires Linked `Evidence` ID? |
| --- | --- | --- |
| `verified` | Publicly retrieved evidence directly and unambiguously supports the specific claim (e.g., repo exists, README + manifest + source structure match claimed stack). | **Yes (mandatory)** |
| `partially_verified` | Evidence supports part of the claim (e.g., project exists and uses Express, but claimed GraphQL layer, scale metric, or individual role is not observable). | **Yes (mandatory)** |
| `self_reported` | Claim comes only from the resume with no external URL provided and no public source contradicting it (common for closed-source work experience). | No |
| `not_found` | A specific URL/profile/repo was provided by the candidate or extracted from the resume, and lookup returned HTTP `404` / deleted / non-existent resource. | Optional (recommended: store the `not_found` `Evidence` record) |
| `contradicted` | Retrieved public evidence materially conflicts with the resume claim (e.g., resume claims Python/FastAPI repo, repo is empty or exclusively static HTML; resume claims original solo project, repo is an unmodified fork with unrelated commit history). | **Yes (mandatory)** |
| `unavailable` | External evidence could not be retrieved due to private repository (`403`), rate limit (`429`), timeout, network error, CAPTCHA/login gate, or SSRF block. **Never treat as `contradicted` or dishonest.** | Optional (recommended: store the failed `Evidence` record with `fetchStatus`) |
| `not_applicable` | Statement is not externally verifiable or is outside verification scope (e.g., subjective traits, soft skills, internal company KPIs). | No |

## 3. Crucial Conceptual Distinctions

HireLens explicitly separates five distinct concepts so recruiters are never misled:

1. **Project existence:** Does the linked URL or repository resolve to a real, non-empty artifact?
2. **Technical implementation evidence:** Do languages, directory layout, dependencies, tests, and README details match the claimed technical stack and architecture?
3. **Candidate contribution evidence:** Do sampled commit histories, PRs, or profile links show activity matching the candidate's public handle? (Only a *sample* is fetched; commit email spoofing and squash merges limit certainty.)
4. **Individual ownership:** **Public GitHub activity NEVER conclusively proves individual authorship.** A candidate may have collaborated under another account, squashed commits, forked a template, or used a pseudonym; conversely, someone can list a repo they did not write. HireLens must always display this caveat alongside GitHub findings.
5. **Resume claim verification:** Does the aggregate evidence support, partially support, fail to locate, or contradict a *specific atomic statement* made on the resume?

> **Hard rule:** Claims like *"Led architecture of microservices serving 1M daily users"* cannot be marked `verified` purely because a public repository exists. Existence + stack may be `partially_verified`; traffic metrics and leadership remain `self_reported` unless corroborated by independent public evidence.

## 4. Verification Pipeline Rules

1. **URL Extraction & Normalization:** Strip trailing punctuation, canonicalize `http`/`https`, parse GitHub `owner/repo` cleanly, deduplicate identical targets per application.
2. **Safe Fetching & SSRF Guard:** Every URL passes DNS + IP range checks before fetch and on every redirect (see [docs/security-and-privacy.md](security-and-privacy.md)). Blocked URLs record `Evidence` with `fetchStatus: "ssrf_blocked"` and claim fallback `unavailable`.
3. **Evidence Storage First:** Store immutable `Evidence` documents *before* invoking `verification-agent.js`.
4. **Bounded Claim Verification:** Pass only the atomic `Claim` and relevant `Evidence` summaries (with IDs) to Gemini. Validate output with Zod.
5. **Deterministic Citation Enforcement:**
   - Reject or downgrade any LLM-proposed `verified`, `partially_verified`, or `contradicted` state whose `evidenceIds` are empty or do not exist in MongoDB for that `applicationId`.
   - If the only linked `Evidence` has `fetchStatus` in `["private_or_forbidden", "rate_limited", "timeout", "error", "ssrf_blocked"]`, deterministically force state to `unavailable`.
   - If a linked `Evidence` has `fetchStatus: "not_found"`, deterministically prevent `verified`.

## 5. Fork, Template & Empty Repo Handling

- If `isFork: true`, record `isFork` in `Evidence.metadata` and check commit divergence/ahead status when available. Never treat an unmodified fork as verified original implementation; surface a clear note and downgrade to `partially_verified` or `contradicted` depending on the exact resume claim.
- If a repository is empty or contains only a placeholder README, flag `implementation_evidence` as absent.

## 6. API Rate Limits, Timeouts, Retries & Failure Handling

| Control | Initial Default | Behavior |
| --- | --- | --- |
| GitHub API auth | Optional `GITHUB_TOKEN` (strongly recommended) | Authenticated requests substantially increase quota over unauthenticated IP limits. |
| GitHub API timeout | `8000 ms` (`GITHUB_API_TIMEOUT_MS`) | Abort request; retry transient errors. |
| Website fetch timeout | `6000 ms` (`WEBSITE_FETCH_TIMEOUT_MS`) | Abort request; never wait indefinitely on slow hosts. |
| Website response size | `1 MB` (`WEBSITE_MAX_BYTES`) | Stream-limit bytes read; stop immediately if exceeded. |
| Redirect limit | Max `3` redirects | Re-run full SSRF validation on every `Location` header. |
| Retries | Max `2` (`EVIDENCE_MAX_RETRIES`) | Exponential backoff with jitter for HTTP `5xx` and transient network timeouts **only**. Never retry `404`, `403` private repo, `ssrf_blocked`, or `invalid_url`. |
| Rate limit (`429` / GitHub `X-RateLimit-Remaining: 0`) | Respect `Retry-After` / reset header within cap | Defer or mark `Evidence.fetchStatus = "rate_limited"` (`unavailable`) so recruiter can retry later via `POST /api/applications/:applicationId/reinvestigate`. |
| Per-application cap | Cap URLs & repos inspected per candidate (e.g., max 15 URLs, max 8 GitHub repos deep-inspected) | Prioritize URLs referenced by job-relevant project claims; note skipped URLs as `unavailable` due to budget cap. |
| Per-run URL cache | Deduplicate identical URL fetches within a `ScreeningRun` | Prevents redundant hits across duplicate resumes. |
| Partial failure isolation | Item-level try/catch | One broken link never aborts verification for other claims or candidates. |
