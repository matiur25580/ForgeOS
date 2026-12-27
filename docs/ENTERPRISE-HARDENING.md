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
- A root `package-lock.json` (npm lockfile version 3) is now committed and records the root, API and web workspaces. On `chore/**` pushes, a dedicated bootstrap job can regenerate it when package manifests change; that job alone receives `contents: write`, while validation remains read-only. The validation job checks out the updated branch and uses `npm ci`. Pull-request validation uses the committed lockfile from the PR merge ref.
- CodeQL analyzes JavaScript/TypeScript on main pushes, pull requests and a weekly schedule.
- Dependabot checks npm workspaces and GitHub Actions dependencies weekly and groups routine update pull requests.
- `SECURITY.md` documents private vulnerability reporting and industrial-safety boundaries.

### Regression tests
- HTTP-level tests exercise the API without a live database for generated and caller-supplied request IDs, invalid ID replacement, Helmet headers, no-store behavior, CORS preflight, and safe not-found responses.
- A MongoDB replica-set integration test races two refresh requests using the same refresh token and asserts that no more than one rotation succeeds, the original session is revoked, and multiple active replacements cannot be left behind. The test runs in CI when `FORGEOS_MONGODB_INTEGRATION_URI` is configured.
- A two-organization API integration test verifies that tenant A cannot list or read tenant B's plants, assets, production orders, materials, inventory lots or quality plans; cannot update tenant B's asset; cannot create assets or inventory receipts using tenant B's references; and cannot add members through tenant B's organization route. It also confirms tenant B's asset remains unchanged and accessible to tenant B.
- A MongoDB replica-set integration test injects an audit-outbox failure during quality-plan creation and verifies that the business record, ledger entry, ledger head and outbox write roll back together. It then exercises quality-plan creation, inspection creation/completion, corrective-action lifecycle and non-conformance disposition/closure, verifying one audit entry per successful mutation and a valid final hash chain.
- A second MongoDB replica-set integration test injects audit-outbox failures during organization creation and member addition, verifies that the organization/membership writes roll back, then verifies successful tenant audit entries and hash chains.
- Maintenance downtime transaction operations now execute sequentially on their shared MongoDB session rather than using unsupported parallel operations.
- The inventory receipt regression exposed parallel MongoDB reads inside a single transaction session. Those tenant-scoped plant/material lookups now run sequentially, avoiding unsupported parallel operations and preserving the intended 404 response for foreign references.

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
2. Extend transactional audit coverage to registration-created organizations and authentication/session lifecycle events; organizations created through the organizations API and member additions, as well as quality-plan, non-conformance and corrective-action lifecycle writes, are now coupled to the tenant ledger.
3. A durable, externally retained, tamper-evident audit ledger and independent verification process; existing domain event collections are not cryptographically immutable.
4. Keep `package-lock.json` synchronized with workspace manifest changes; use `npm install` to intentionally update it during dependency changes and `npm ci` for clean CI/release installs.
5. Deployment-specific secret management, TLS termination, WAF/network policy, least-privilege database credentials, backups and tested restore drills.
6. Load tests, query-plan review and production observability/alerting with log/trace export.
7. A maintainer review of CodeQL alerts and Dependabot advisories; automated scanning does not itself prove the absence of vulnerabilities.
8. Industrial cybersecurity assessment and safety review before connecting to PLC/SCADA or other OT systems.

ForgeOS is an operations coordination application, not a safety-rated industrial control system. Do not connect it to safety-critical control loops without a separate architecture, threat model and formal safety review.

## Authentication and session audit coverage

Successful authentication lifecycle transitions append tenant audit-ledger entries and outbox events inside the same MongoDB transaction as the corresponding session mutation:

- `auth.registered`: account, organization, owner membership and initial session creation.
- `auth.login_succeeded`: session creation after credential and membership validation.
- `auth.session_rotated`: refresh-session revocation and replacement-session creation.
- `auth.logout`: refresh-session revocation.

Request correlation IDs are propagated from the HTTP layer. Audit metadata deliberately excludes credentials, refresh tokens, cookies, email addresses and other authentication secrets. The `auth-audit-lifecycle.integration.test.ts` replica-set test verifies event ordering, request IDs, outbox delivery records and hash-chain integrity. It is gated by `FORGEOS_MONGODB_INTEGRATION_URI`.
