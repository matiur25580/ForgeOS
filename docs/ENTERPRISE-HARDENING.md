# Milestone 8 — Enterprise hardening

## Delivered in this milestone slice

### Request correlation and API response hygiene
- Every API request receives an `X-Request-Id`; a safe caller-supplied ID is preserved, while malformed values are replaced with a generated UUID.
- API responses use `Cache-Control: no-store` to reduce accidental caching of operational and identity data.
- Error and not-found response bodies include the request ID so support teams can correlate client reports with gateway/application telemetry.
- Existing Helmet security headers, explicit credentialed CORS origin, JSON body limit, global API rate limit and stricter authentication rate limit remain enabled.

### Automated security maintenance
- CI dependency installation currently reports 4 npm audit findings in the resolved dependency tree (1 moderate, 1 high, 2 critical). These alerts have not yet been triaged or remediated; obtain a fresh `npm audit --json`, identify direct/transitive dependency paths, and apply compatible updates before production release.
- CodeQL analyzes JavaScript/TypeScript on main pushes, pull requests and a weekly schedule.
- Dependabot checks npm workspaces and GitHub Actions dependencies weekly and groups routine update pull requests.
- `SECURITY.md` documents private vulnerability reporting and industrial-safety boundaries.

### Regression tests
HTTP-level tests exercise the API without a live database for generated and caller-supplied request IDs, invalid ID replacement, Helmet headers, no-store behavior, CORS preflight, and safe not-found responses.

## Existing controls confirmed during review
- Access tokens are verified and each request re-checks active user, organization, membership and session state.
- Role checks are server-side.
- Organization scope is taken from authenticated context in feature routes.
- Login/register endpoints have a dedicated rate limiter.
- The API JSON parser is capped at 1 MB.
- Liveness and database readiness endpoints are separate.

### Refresh-token replay during concurrent rotation
- Refresh-token rotation now treats a failed conditional claim of an unexpired, unrevoked session as a replay conflict. The conflict is recorded through the transaction callback, then the entire token family is revoked after the transaction completes; this also invalidates a replacement session that may have been issued by the competing request.
- The successful request still uses a conditional database update (`revokedAt: null` and `expiresAt > now`) as the one-time claim. Only the request that claims the old session can issue a replacement token.
- `apps/api/src/services/auth-session.integration.test.ts` exercises two concurrent rotations and asserts that only one request succeeds and every session in the token family ends revoked.
- Run the database-backed test against a MongoDB replica set (transactions are required): set `FORGEOS_MONGODB_INTEGRATION_URI` and run `npm test --workspace @forgeos/api`. The test is skipped when that variable is absent.
- This hardening does not replace the remaining cross-tenant, full business-mutation/audit atomicity, backup/restore, dependency-audit and production security gates listed below.

## Remaining production gates — not claimed as complete
1. MongoDB-backed integration tests for cross-tenant isolation and concurrency across all resource routes.
2. Transactional coupling of every business mutation and its event/audit writes; several maintenance and quality paths still have multi-document partial-failure windows.
3. A durable, externally retained, tamper-evident audit ledger and independent verification process; existing domain event collections are not cryptographically immutable.
4. Deployment-specific secret management, TLS termination, WAF/network policy, least-privilege database credentials, backups and tested restore drills.
5. Load tests, query-plan review and production observability/alerting with log/trace export.
6. A maintainer review of CodeQL alerts and Dependabot advisories; automated scanning does not itself prove the absence of vulnerabilities.
7. Industrial cybersecurity assessment and safety review before connecting to PLC/SCADA or other OT systems.

ForgeOS is an operations coordination application, not a safety-rated industrial control system. Do not connect it to safety-critical control loops without a separate architecture, threat model and formal safety review.
