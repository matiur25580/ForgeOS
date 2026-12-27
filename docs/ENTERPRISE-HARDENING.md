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

## Remaining production gates — not claimed as complete
1. MongoDB-backed integration tests for cross-tenant isolation and concurrency across all resource routes.
2. Extend transactional audit coverage to remaining session-administration operations; registration, login, refresh rotation, logout, refresh-token replay, session expiry, organization creation/member addition, and member activation/suspension/revocation are now coupled to the tenant ledger.
3. A durable, externally retained, tamper-evident audit ledger and independent verification process; existing domain event collections are not cryptographically immutable.
4. Keep `package-lock.json` synchronized with workspace manifest changes; use `npm install` to intentionally update it during dependency changes and `npm ci` for clean CI/release installs.
5. Deployment-specific secret management, TLS termination, WAF/network policy, least-privilege database credentials, backups and tested restore drills.
6. Load tests, query-plan review and production observability/alerting with log/trace export.
7. A maintainer review of CodeQL alerts and Dependabot advisories; automated scanning does not itself prove the absence of vulnerabilities.
8. Industrial cybersecurity assessment and safety review before connecting to PLC/SCADA or other OT systems.

ForgeOS is an operations coordination application, not a safety-rated industrial control system. Do not connect it to safety-critical control loops without a separate architecture, threat model and formal safety review.

## Audit checkpoint verification

The owner/admin checkpoint verification endpoint checks two independent properties: the HMAC signature over the checkpoint payload, and the complete tenant audit-ledger prefix through the checkpoint sequence. It rejects missing, reordered, truncated, tampered or cross-tenant ledger entries even when a checkpoint signature itself is valid. A checkpoint remains valid against its historical prefix when later ledger entries are appended. Export checkpoint payloads and retain them outside the application database to protect against a database administrator rewriting both ledger data and locally stored checkpoint records.

Member status changes (`active`, `suspended`, `revoked`) are performed transactionally with `organization.member_status_changed` audit/outbox entries. Suspending or revoking a membership also revokes all refresh sessions for that user in the affected tenant; reactivation does not resurrect old sessions. The final active owner is protected from suspension or revocation, and admins cannot alter owner memberships. Membership mutations increment a tenant-scoped revision inside the transaction to serialize concurrent additions/status changes around the last-owner invariant; existing suspended/revoked memberships must be reactivated rather than duplicated.

## Authentication and session audit coverage

Successful authentication lifecycle transitions append tenant audit-ledger entries and outbox events inside the same MongoDB transaction as the corresponding session mutation:

- `auth.registered`: account, organization, owner membership and initial session creation.
- `auth.login_succeeded`: session creation after credential and membership validation.
- `auth.session_rotated`: refresh-session revocation and replacement-session creation.
- `auth.logout`: refresh-session revocation.
- `auth.refresh_reuse_detected`: replay detection and revocation of every still-active session in the token family. Revocation is scoped by token-family ID, user ID and organization ID, preventing a duplicated/corrupted family identifier from affecting another user or tenant.
- `auth.session_expired`: expiry handling and revocation of any remaining active sessions in the token family.
- `auth.membership_revoked`: revocation of the token family after the user, organization or membership is no longer active.

Request correlation IDs are propagated from the HTTP layer. Audit metadata deliberately excludes credentials, refresh tokens, cookies, email addresses and other authentication secrets. The `auth-audit-lifecycle.integration.test.ts` replica-set test verifies event ordering, request IDs, outbox delivery records, replay/expiry/membership-revocation behavior, token-family invalidation and hash-chain integrity. It is gated by `FORGEOS_MONGODB_INTEGRATION_URI`.
