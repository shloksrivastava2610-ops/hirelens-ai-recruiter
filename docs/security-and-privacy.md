# Security and Privacy — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Reminder:** Never commit real candidate resumes, personal data, `.env` files, API keys, tokens, or database URIs to Git.

---

## 1. Candidate Privacy & Data Minimization

- Collect only recruitment-relevant data: name, contact info (email, optional phone), resume contents, and voluntarily submitted/linked professional URLs.
- Separate `Candidate` identity from per-job `Application` records to avoid duplicating unnecessary contact details.
- Never log raw resume text, passwords, auth tokens, API keys, or full personal email lists in application logs.
- Restrict recruiter responses to authorized users only; public portal endpoints (`GET /api/public/jobs/:slug`) never expose candidate lists, notes, or internal scoring configurations.

## 2. Sensitive / Protected Attribute Exclusion

HireLens explicitly excludes protected and demographic attributes from extraction, matching prompts, scoring formulas, and ranking:
- Gender, pronouns, age / date of birth, race / ethnicity, caste, religion, nationality / citizenship (unless legally required work-authorization question configured explicitly outside AI scoring), marital status, disability, and profile photographs.
- `resume-agent.js` instructs Gemini not to extract these attributes, and `matching` services contain no demographic inputs.

## 3. Resume Storage & Access Control

- Local development stores uploaded resumes in `backend/uploads/` (gitignored except `.gitkeep`) using **random UUID storage keys**, never the candidate's original filename (prevents path traversal and overwrites).
- Production should use private object storage (S3-compatible / GCS / R2) with encrypted-at-rest buckets and short-lived authorized downloads (see [docs/deployment.md](deployment.md)).
- Serve resume downloads only through authenticated backend routes after checking recruiter authorization — never expose `backend/uploads/` via `express.static`.

## 4. Access Control & Authentication

- Password hashes use an adaptive slow algorithm (e.g., `bcrypt` or `argon2` or Node `crypto.scrypt`). Never store plaintext or fast hashes (MD5/SHA-256 alone).
- Protect all recruiter routes (`/api/jobs`, `/api/applications`, `/api/screening-runs`) with auth middleware and role checks (`recruiter`, `admin`).
- Verify job/application ownership before returning or mutating documents (prevent IDOR).
- Public endpoints (`/api/public/jobs/:slug`, `POST /api/public/jobs/:slug/apply`) apply strict IP-based rate limiting and return minimal responses.
- Configure CORS strictly to `CLIENT_URL`; set secure HTTP headers (e.g., `helmet`).

## 5. API Key & Secret Security

- `GEMINI_API_KEY`, `GITHUB_TOKEN`, `MONGODB_URI`, and `AUTH_JWT_SECRET` live **exclusively** in backend environment variables.
- Frontend `VITE_*` variables are treated as completely public and never hold secrets.
- Validate required env vars on startup; never print secret values in startup logs or error messages.
- `.gitignore` excludes `.env`, `.env.*`, and `backend/.env`, while committing safe `.env.example` templates.

## 6. File Upload Validation

Every uploaded file (bulk upload or public portal) must pass:
1. **Extension allowlist:** `.pdf` or `.docx` only.
2. **MIME type allowlist:** `application/pdf` or `application/vnd.openxmlformats-officedocument.wordprocessingml.document`.
3. **Magic-byte inspection:** Confirm actual file signature (`%PDF-` for PDF; ZIP PK header + DOCX structure for DOCX) so disguised executables/scripts are rejected.
4. **Size limits:** Enforce `MAX_FILE_SIZE_MB` (default `5 MB` per file) via Multer limits.
5. **Batch limits:** Enforce `MAX_FILES_PER_BATCH` (default `100` files per bulk upload).
6. **Filename sanitization:** Strip directory components, null bytes, and special characters before storing `originalFilename` for display only.
7. **Decompression guard:** Guard DOCX ZIP parsing against zip-bomb/oversized XML expansion.

## 7. External URL Validation & SSRF Protection

All outbound URL fetches (websites, portfolios, certificates, and non-API links) **must** pass a centralized safe-fetch utility (`backend/src/utils/`):

1. **Scheme allowlist:** Permit only `http:` and `https:`. Reject `file:`, `ftp:`, `javascript:`, `data:`, `gopher:`, etc.
2. **URL syntax check:** Reject embedded credentials (`user:pass@host`) and suspicious host encodings.
3. **DNS resolution + IP blocklist:** Resolve hostname to IP address(es) and block:
   - Loopback (`127.0.0.0/8`, `::1`)
   - Private RFC 1918 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`)
   - Link-local & cloud metadata (`169.254.0.0/16`, `169.254.169.254`, `fe80::/10`)
   - Carrier-grade NAT (`100.64.0.0/10`), multicast, unspecified (`0.0.0.0`), and IPv4-mapped IPv6 variants (`::ffff:127.0.0.1`)
4. **Redirect re-validation:** Disable automatic blind redirects; follow max `3` redirects manually and re-run steps 1–3 on every `Location` target.
5. **Resource caps:** Enforce timeout (`6000 ms`), response size cap (`1 MB`), and allowed content types (`text/html`, `text/plain`, `application/json`).
6. **No code execution:** Never load fetched pages into headless browsers or execute remote JavaScript in MVP.

## 8. Prompt Injection Defense

Summarized from [docs/ai-guardrails.md](ai-guardrails.md):
- Delimit untrusted resume and webpage text separately from system instructions.
- Strip hidden HTML/scripts and invisible Unicode characters.
- No LLM tool-execution privileges.
- Deterministic citation verification and backend-only scoring prevent injections from manipulating scores or accessing other records.

## 9. Database Security

- Use MongoDB Atlas TLS-encrypted connections (`mongodb+srv://`), least-privilege database user credentials, and IP allowlisting in production.
- Never interpolate raw user input into MongoDB operators (`$where`, `$regex` from unescaped input); validate ObjectIds and query objects with Zod to prevent NoSQL injection.
- Hide sensitive fields (`passwordHash`, `extractedText` on list routes) using Mongoose `select: false` / explicit projections.

## 10. Audit Logging

Append-only `AuditLog` entries capture:
- Job creation/updates and weight changes.
- Screening run launches and evidence retries.
- Recruiter decisions (`approved`, `rejected`, `needs_review`), notes, and evaluation overrides.
- Auth events (if enabled in Phase 2) and candidate deletion/anonymization requests.

Logs store IDs and minimal metadata — never raw resume contents or secrets.

## 11. Data Retention, Consent & Candidate Deletion Requests

- **Consent & notice:** The public candidate portal displays a concise, versioned notice explaining that HireLens parses the uploaded resume, uses AI assistance to structure claims, and inspects publicly linked URLs to support human recruiter review. Submission requires an explicit consent checkbox stored on `Application.consent`.
- **Retention policy (configurable target):** Organizations should define retention windows (e.g., delete/anonymize rejected applications and raw resume files after 6–12 months unless legally required to retain longer).
- **Deletion requests:** When a candidate requests deletion, update `Candidate.privacyStatus = "deletion_requested"`, remove stored resume files from storage, delete or anonymize PII across `Candidate`, `Application`, `Resume`, `Claim`, and `Evidence`, and retain a non-PII `AuditLog` record confirming completion. (Self-serve deletion portal is post-MVP; manual recruiter/admin process in MVP.)
