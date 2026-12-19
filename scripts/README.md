# Scripts

This directory is reserved for developer utilities, evaluation runners, and database maintenance scripts (for example, seeding synthetic job descriptions, running offline extraction/verification benchmarks against `sample-data/`, or validating environment configuration).

## Status

No scripts have been implemented yet. Future scripts added here must:

- Never contain hardcoded secrets or real candidate data.
- Never commit generated artifacts containing personal information.
- Document required environment variables, usage flags, and safety checks before modifying any database.
- Prefer read-only or `--dry-run` defaults for destructive operations.
