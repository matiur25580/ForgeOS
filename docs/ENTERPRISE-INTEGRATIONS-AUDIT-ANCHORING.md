# Milestone 11 — Enterprise integration and external audit anchoring

## Transactional audit event outbox

Every new audit ledger append now inserts a minimal `audit.entry.appended` delivery record in the same MongoDB transaction as the audit entry and tenant ledger-head update. A committed business mutation therefore cannot leave its corresponding audit entry without a matching outbox message; a transaction abort removes both.

The outbox envelope is versioned and tenant-scoped. It contains the tenant identifier, stable event ID, audit sequence and hash, action, resource type/identifier, actor identifier and occurrence time. It deliberately excludes arbitrary audit metadata, credentials and personal contact fields.

The publisher contract is provider-neutral. A worker calls `deliverAuditOutboxBatch(organizationId, publisher, limit)` with an organization ID obtained from trusted worker configuration, not from an event payload or an untrusted client. The worker:
- atomically claims the next due tenant message with a 30-second lease;
- increments attempts and uses a lease token to prevent stale workers from acknowledging a message reclaimed by another worker;
- publishes outside the database transaction;
- marks successful delivery with an optional provider receipt;
- retries failures with capped exponential backoff, up to eight attempts, then marks the message failed for operator review.

Delivery is at-least-once, not exactly-once. Publishers must use the stable `eventId` as an idempotency key. A crash after a remote publish but before the local acknowledgement can cause redelivery. No external broker or webhook provider is configured by default, and no outbound delivery is claimed until an operator supplies and runs a publisher adapter.

Admin endpoints (tenant scope is derived from the authenticated membership):
- `GET /api/v1/audit/integrations/outbox?status=pending&limit=50` — inspect delivery metadata without exposing event payloads.
- `POST /api/v1/audit/integrations/checkpoints` — sign the current tenant ledger head and return a portable checkpoint envelope.
- `GET /api/v1/audit/integrations/checkpoints?limit=25` — list stored checkpoints.
- `POST /api/v1/audit/integrations/checkpoints/:checkpointId/verify` — verify a stored checkpoint with the configured signing key.

All list limits are bounded. Checkpoint endpoints are owner/admin only. The API never accepts a client-supplied organization ID for these operations.

## Signed audit checkpoints

A checkpoint binds the organization ID, monotonically increasing audit sequence, ledger head hash, key ID, algorithm and signing timestamp. The current implementation uses HMAC-SHA256 with constant-time signature comparison. Configure `AUDIT_CHECKPOINT_SIGNING_KEY` with at least 32 characters from a secret manager and set `AUDIT_CHECKPOINT_KEY_ID` to identify the key version. The signing key is optional at boot; checkpoint creation and verification return 503 until it is configured.

The returned `exportPayload` is designed for a separately controlled external anchor (for example, a customer-managed immutable object store, SIEM evidence vault or timestamping service). Keep the exported envelope and its receipt outside the ForgeOS database. Key rotation requires retaining the appropriate verification keys for old key IDs; the current API uses the active configured key and does not implement a multi-key registry.

The adapter contract `ExternalAuditAnchor` is the integration seam for a provider-specific publisher. No cloud storage, blockchain, timestamp authority, SIEM or webhook is wired in this milestone. Do not describe a prepared/signed checkpoint as externally anchored until a provider has acknowledged it and its receipt has been retained independently.

## Reliability and security boundaries

- Outbox records are created in the same transaction as the ledger entry.
- Tenant filters are applied when claiming and inspecting messages.
- Lease-token matching prevents an expired worker from acknowledging a newer worker's claim.
- Retry delay is exponential and capped at one minute; delivery attempts are capped at eight.
- Event payloads are intentionally minimal; publisher adapters must authenticate destinations, enforce TLS, bound payload size/timeouts and avoid logging secrets.
- HMAC signatures provide integrity/authenticity only while the signing key remains secret. They do not provide public verifiability or protect against a compromised signing key. Use asymmetric signatures or a managed signing service if third parties must verify without receiving a shared secret.
- Delivery is at-least-once. Downstream consumers must deduplicate on event ID.
- The current worker is an injectable service contract, not a continuously running scheduler. Production deployment must run a supervised worker with bounded concurrency, per-tenant fairness, dead-letter alerting and graceful shutdown.
- The outbox does not replace the append-only ledger or independent external retention. Database administrators can still rewrite local records; independently retained checkpoints are needed to detect that class of tampering.

## Operational rollout

1. Provision a high-entropy signing key in a secret manager; never commit it to `.env`, source control or logs.
2. Deploy the API and build the outbox/checkpoint indexes.
3. Export a checkpoint and store the envelope outside the primary database; record the external receipt independently.
4. Implement and review a provider-specific `AuditEventPublisher` and `ExternalAuditAnchor` adapter.
5. Run a supervised worker with tenant-aware scheduling, bounded concurrency, timeouts and idempotency.
6. Alert on oldest pending age, retry count, expired leases, failed messages and checkpoint age.
7. Exercise crash-after-publish, duplicate delivery, provider outage, key rotation and cross-tenant isolation in staging before production activation.

This milestone adds integration primitives and verification tests; it does not claim an active external provider, exactly-once delivery, measured throughput gains, compliance certification or independent immutable retention.
