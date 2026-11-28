# Milestone 12 — Event governance and integration reliability

## Tenant-scoped delivery health

GET /api/v1/audit/integrations/outbox/health exposes an operational snapshot for the authenticated organization only. It reports counts for pending, in-flight, delivered and failed messages, expired leases, the age of the oldest pending event, an evaluation timestamp and a derived state:

- healthy: no failed messages or expired leases and no pending item older than five minutes.
- degraded: the oldest pending item exceeds the five-minute warning threshold.
- attention_required: at least one terminally failed message or expired in-flight lease is present.

The endpoint does not expose payloads, tenant identifiers, provider receipts or raw exception text. It is owner/admin protected. The state is a snapshot, not a promise that a worker is running or an external destination is reachable.

## Operational interpretation

- Monitor queue counts and oldest-pending age over time; alert on attention_required immediately and on sustained degraded state.
- A failed message requires operator investigation; this API intentionally does not silently reset attempts or replay events.
- Expired leases can indicate a crashed or slow worker. Confirm the prior worker is stopped before operational recovery.
- Delivered counts are cumulative records retained in the outbox, not a throughput rate. Derive rates from time-series snapshots in an external monitoring system.
- Do not expose this endpoint publicly or treat it as a replacement for infrastructure-level monitoring.

## Reliability boundaries

The existing outbox remains at-least-once with stable event IDs for downstream deduplication, capped retry attempts and lease-token acknowledgements. The health endpoint adds visibility only; it does not start a scheduler, publish messages, mutate queue state or verify third-party availability. External publishers, supervised worker deployment, alert routing, retention policy and staging failure drills remain operator tasks.