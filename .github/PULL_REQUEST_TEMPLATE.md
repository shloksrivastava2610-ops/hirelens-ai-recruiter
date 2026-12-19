## Summary

Briefly describe the purpose of this pull request and which phase/milestone from `docs/implementation-plan.md` it addresses.

## Changes

- List the key additions, updates, or removals.
- Reference related issue(s) if applicable (e.g., `Closes #12`).

## Testing Performed

- [ ] Unit tests added/updated and passing
- [ ] Integration / API tests added/updated and passing
- [ ] Edge cases considered (e.g., malformed resume, private/404 GitHub repo, SSRF URL, prompt injection, contradictory claims)
- [ ] Manual verification steps run:
  - Describe commands or flows tested

## Documentation Updated

- [ ] `README.md` (if setup, scripts, or status changed)
- [ ] `docs/api-contracts.md` (if routes, payloads, or errors changed)
- [ ] `docs/database-schema.md` (if models or indexes changed)
- [ ] Other relevant docs updated (specify below)
- [ ] No documentation changes required

## Security Considerations

- [ ] No secrets, tokens, `.env` files, or real candidate resumes committed
- [ ] External inputs validated (Zod / Multer / safe URL checks)
- [ ] AI outputs validated against schemas and grounded in `Evidence` records
- [ ] Auth / authorization checks applied to protected endpoints
- [ ] Sensitive attributes excluded from scoring and ranking
- [ ] Relevant actions recorded in `AuditLog` (if applicable)

## Breaking Changes

- [ ] No breaking changes
- [ ] Breaking changes (describe migration steps below)
