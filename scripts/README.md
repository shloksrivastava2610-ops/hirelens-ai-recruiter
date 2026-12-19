# Scripts

This directory is reserved for developer utilities, evaluation runners, and database maintenance scripts (for example, seeding synthetic job descriptions, running offline extraction/verification benchmarks against `sample-data/`, or validating environment configuration).

## Current Scripts

- `scripts/dev.js` — Zero-dependency cross-platform launcher invoked by `npm run dev` to run the `backend` and `frontend` dev servers simultaneously with prefixed logs and clean `SIGINT`/`SIGTERM` shutdown.

## Conventions

All scripts added here must:

- Never contain hardcoded secrets or real candidate data.
- Never commit generated artifacts containing personal information.
- Document required environment variables, usage flags, and safety checks before modifying any database.
- Prefer read-only or `--dry-run` defaults for destructive operations.
