# Deployment Guide — HireLens

**Status:** Draft (Pre-Implementation Baseline)  
**Note:** Hosting providers change pricing and free-tier terms frequently. This document describes **provider-agnostic architectural options** without assuming any specific provider remains permanently free.

---

## 1. Deployment Topology

HireLens deploys as a simple **modular monolith** with three runtime components:

1. **Frontend Static Bundle (`frontend/dist`):** React + Vite SPA served over HTTPS via any static host/CDN with SPA fallback routing to `index.html`.
2. **Backend API Service (`backend/`):** Single Node.js (`>= 20`) Express server (containerized or PaaS runtime) executing HTTP APIs and in-process async screening workers.
3. **Database (`MongoDB Atlas`):** Managed MongoDB cluster with TLS (`mongodb+srv://`), authentication, and backups.

Optional production enhancement:
4. **Private Object Storage:** S3-compatible bucket (e.g., AWS S3, Google Cloud Storage, Cloudflare R2, or equivalent) for persistent resume files instead of ephemeral local container disk.

## 2. Hosting Options (Examples)

| Component | Suitable Hosting Patterns | Key Consideration |
| --- | --- | --- |
| Frontend (`frontend/dist`) | Static CDN hosts (Vercel, Netlify, Cloudflare Pages, S3 + CDN, Nginx) | Configure SPA rewrite rules (`/*` → `/index.html`) and set `VITE_API_URL` at **build time**. |
| Backend (`backend/`) | Node.js PaaS or container hosts (Render, Railway, Fly.io, Cloud Run, AWS App Runner, VPS + Docker/PM2) | Note that ephemeral filesystems wipe `backend/uploads/` on restart/redeploy; prefer object storage or a persistent volume for resumes. Ensure memory/CPU can handle 50–100 resume parsing + bounded worker concurrency. |
| Database | MongoDB Atlas (or self-managed MongoDB with TLS & backups) | Restrict network access appropriately, use least-privilege DB user, enable automated backups. |
| Resume Storage | Local persistent volume (small demo) or private S3-compatible object storage (production) | Never expose bucket publicly; serve downloads only via authorized backend routes. |

## 3. Environment Variables Checklist

### Frontend (Build-Time — **Public Only**)
| Variable | Description |
| --- | --- |
| `VITE_API_URL` | Full HTTPS backend API base URL including `/api` (e.g., `https://api.example.com/api`) |

### Backend (Runtime — **Private Secrets**)
| Variable | Required in Prod | Description |
| --- | --- | --- |
| `PORT` | Yes (often injected by host) | Listening port (e.g., `5000`) |
| `NODE_ENV` | Yes | Must be `production` |
| `CLIENT_URL` | Yes | Exact frontend origin(s) for strict CORS |
| `MONGODB_URI` | Yes | `mongodb+srv://...` connection string with TLS |
| `GEMINI_API_KEY` | Yes | Backend-only Gemini API key |
| `GEMINI_MODEL` | Optional | Configured Gemini model identifier |
| `AUTH_JWT_SECRET` | Yes | High-entropy random secret (rotate if compromised) |
| `AUTH_TOKEN_EXPIRES_IN` | Optional | Token lifetime (e.g., `1d`) |
| `COOKIE_SAME_SITE` | Cross-origin only | Default `lax`; set `none` when frontend and backend are on different domains (auto-enforces `Secure`) |
| `COOKIE_SECURE` | Optional | Defaults to `true` in `production` and whenever `COOKIE_SAME_SITE=none` |
| `EVALUATOR_MODE` | Optional | Default `false`; opt-in buildathon evaluator bypass using the seeded workspace account |
| `GITHUB_TOKEN` | Strongly recommended | Higher GitHub REST API quota for batch investigations |
| `GITHUB_API_TIMEOUT_MS` | Optional | Default `8000` |
| `WEBSITE_FETCH_TIMEOUT_MS` | Optional | Default `6000` |
| `WEBSITE_MAX_BYTES` | Optional | Default `1048576` (1 MB) |
| `EVIDENCE_MAX_RETRIES` | Optional | Default `2` |
| `UPLOAD_DIR` | Local/volume mode | Default `uploads` |
| `MAX_FILE_SIZE_MB` | Optional | Default `5` |
| `MAX_FILES_PER_BATCH` | Optional | Default `100` |
| `LOG_LEVEL` | Optional | e.g., `info` or `warn` |
| `RATE_LIMIT_WINDOW_MS` | Optional | Default `900000` (15 min) |
| `RATE_LIMIT_MAX_REQUESTS` | Optional | Default `100` |

## 4. API & Proxy Configuration

- `app.set('trust proxy', 1)` is enabled in `backend/src/app.js` so rate limiting and HTTPS cookie flags read the real client IP/protocol behind reverse proxies (Render, Railway, Fly.io, Cloud Run, Nginx).
- Enforce strict CORS allowing only `CLIENT_URL` (no `*` wildcard with credentials).
- **Same-origin vs cross-origin cookies & CSRF:**
  - `POST /api/auth/login` and `GET /api/auth/me` return the non-secret double-submit `csrfToken` in JSON alongside the `hl_csrf` cookie, and the frontend stores it in memory so `X-CSRF-Token` works even across separate origins (`COOKIE_SAME_SITE=none` + `COOKIE_SECURE=true`).
  - For maximum browser compatibility (including Safari ITP blocking third-party cookies), prefer proxying `/api/*` through your frontend host (`frontend/vercel.json`) with `VITE_API_URL=/api` so requests stay same-origin.
- `frontend/vercel.json` includes an SPA fallback rewrite (`/((?!api/).*)` → `/index.html`) so React Router deep links never return `404` on refresh.
- Configure request timeouts on the reverse proxy slightly above normal API latency; long screening runs execute asynchronously (`202 Accepted`) so they do not trip HTTP gateway timeouts.

## 5. Health Checks & Monitoring

- **Endpoint:** `GET /api/health`
  - Returns `200 OK` when the server is running and MongoDB is connected.
  - Returns `503 Service Unavailable` if MongoDB connection is down.
- Track structured logs (without PII or secrets) for:
  - Failed `ScreeningRun` jobs or stuck `processing` runs.
  - Elevated Gemini `429`/`5xx`/Zod validation failures.
  - GitHub API quota exhaustion (`X-RateLimit-Remaining`).
  - SSRF block events and rejected uploads (possible abuse indicators).

## 6. Production Security Checklist

- [ ] HTTPS enforced end-to-end (frontend, backend, MongoDB TLS).
- [ ] `NODE_ENV=production` hides stack traces in API error responses.
- [ ] No secrets in frontend bundle, Docker layers, or Git history.
- [ ] Strict CORS, `helmet` security headers, and rate limits active on public endpoints.
- [ ] Resumes stored in private storage with no public static serving.
- [ ] Startup env validation fails fast if required secrets are missing.
- [ ] Automated backups enabled on MongoDB Atlas.
- [ ] Synthetic data only in staging/demo environments (no real candidate resumes exposed in public demos).
