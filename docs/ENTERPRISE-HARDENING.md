# Milestone 8 — Enterprise hardening

## Delivered in this milestone slice

### Request correlation and API response hygiene
- Every API request receives an `X-Request-Id`; a safe caller-supplied ID is preserved, while malformed values are replaced with a generated UUID.
- API responses use `Cache-Control: no-store` to reduce accidental caching of operational and identity data.
- Error and not-found response bodies include the request ID so support teams can correlate client reports with gateway/application telemetry.
- Existing Helmet security headers, explicit credentialed CORS origin, JSON body limit, global API rate limit and stricter authentication rate limit remain enabled.

### Automated security maintenance
- A fresh GitHub Actions audit on 2026-12-27 reported **zero vulnerabilities** across the resolved dependency tree and **zero vulnerabilities** in production dependencies. This supersedes the older four-finding snapshot recorded in an earlier review; the currently resolved graph did not require package-version changes.
- CI now prints both full-tree and production-only audit summaries and enforces `npm audit --audit-level=high`, so high and critical findings fail validation.
- A manual, branch-scoped GitHub Actions workflow (`Bootstrap npm lockfile`) now generates the root npm workspaces lockfile with scripts disabled and commits only `package-lock.json` to the selected `chore/**` branch. Trigger it once from the Actions tab while viewing this hardening branch. The main CI workflow now uses `npm ci`, which requires that generated lockfile and installs its exact dependency graph. Confirm the bootstrap commit appears before relying on subsequent CI runs.
- CodeQL analyzes JavaScript/TypeScript on main pushes, pull requests and a weekly schedule.
- Dependabot checks npm workspaces and GitHub Actions dependencies weekly and groups routine update pull requests.
- `SECURITY.md` documents private vulnerability reporting and industrial-safety boundaries.

### Regression tests
- HTTP-level tests exercise the API without a live database for generated and caller-supplied request IDs, invalid ID replacement, Helmet headers, no-store behavior, CORS preflight, and safe not-found responses.
- A MongoDB replica-set integration test races two refresh requests using the same refresh token and asserts that no more than one rotation succeeds, the original session is revoked, and multiple active replacements cannot be left behind. The test runs in CI when `FORGEOS_MONGODB_INTEGRATION_URI` is configured.

## Existing controls confirmed during review
- Access tokens are verified and each request re-checks active user, organization, membership and session state.
- Role checks are server-side.
- Organization scope is taken from authenticated context in feature routes.
- Login/register endpoints have a dedicated rate limiter.
- The API JSON parser is capped at 1 MB.
- Liveness and database readiness endpoints are separate.

## Remaining production gates — not claimed as complete
1. MongoDB-backed integration tests for cross-tenant isolation and concurrency across all resource routes.
2. Transactional coupling of every business mutation and its event/audit writes; several maintenance and quality paths still have multi-document partial-failure windows.
3. A durable, externally retained, tamper-evident audit ledger and independent verification process; existing domain event collections are not cryptographically immutable.
4. Trigger the lockfile bootstrap workflow on the hardening branch, verify the generated root lockfile is committed, and confirm CI passes with `npm ci`.
5. Deployment-specific secret management, TLS termination, WAF/network policy, least-privilege database credentials, backups and tested restore drills.
6. Load tests, query-plan review and production observability/alerting with log/trace export.
7. A maintainer review of CodeQL alerts and Dependabot advisories; automated scanning does not itself prove the absence of vulnerabilities.
8. Industrial cybersecurity assessment and safety review before connecting to PLC/SCADA or other OT systems.

ForgeOS is an operations coordination application, not a safety-rated industrial control system. Do not connect it to safety-critical control loops without a separate architecture, threat model and formal safety review.
