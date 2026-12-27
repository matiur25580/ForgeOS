# Milestone 10 — Audit integrity and performance engineering

## Tenant audit ledger

ForgeOS now has a dedicated tenant-scoped audit ledger separate from the operational timeline collections.

Each ledger entry records:
- tenant organization and monotonically increasing sequence;
- authenticated actor, action, resource type and resource identifier;
- request correlation ID and occurrence timestamp;
- bounded operational metadata;
- previous entry hash and current SHA-256 hash.

The hash is calculated from a canonical JSON representation with sorted object keys. Each tenant has a ledger head containing the latest sequence and hash. Appending an entry updates the head and inserts the entry inside the same MongoDB transaction as the selected business mutation and domain event writes. Concurrent head updates contend on the same tenant head document and MongoDB transaction conflict handling protects sequence progression.

### Mutations currently coupled to the ledger

- Production order create, status transition, operation start and operation completion/output.
- Asset create, update and status transition.
- Maintenance work-order status transition and downtime start/end (including linked asset status and domain events).
- Quality plan creation; quality inspection create and completion, including generated non-conformance records; non-conformance disposition and closure; corrective-action creation and status transitions.

These paths commit the business write, corresponding operational event(s), and audit ledger entry together. A failed transaction aborts all writes in that unit.

Quality-plan creation, non-conformance disposition and closure, corrective-action creation/status transitions, organization creation through the organizations API, and member addition now also write their tenant audit entry in the same MongoDB transaction as the business mutation. Their state checks are repeated inside the transaction so concurrent transitions cannot commit from stale pre-transaction reads. `quality-audit-atomicity.integration.test.ts` injects an outbox write failure and verifies that the quality plan, ledger entry, ledger head and outbox message all roll back; it then exercises the successful quality lifecycle and verifies the resulting hash chain. `organization-audit-atomicity.integration.test.ts` injects failures during organization and membership creation and verifies their business records and audit writes roll back together, then verifies the successful audit chains. Registration-created initial organizations, organization/member lifecycle changes outside the instrumented API operations, and authentication/session lifecycle events still need explicit ledger instrumentation. Existing operational event collections remain useful domain history but are not a replacement for the new ledger.

## Integrity controls and verification

- Ledger entries are immutable at the Mongoose schema level and reject model-level update/delete operations.
- The chain verifier checks sequence continuity, previous-hash linkage, each entry hash and the tenant head.
- A gap, reordered entry, modified field, broken link or head mismatch causes verification to return invalid.
- The API is restricted to owner/admin roles and always derives tenant scope from authenticated membership.

Endpoints:
- `GET /api/v1/audit?limit=50&beforeSequence=123` — newest entries, tenant scoped, bounded pagination.
- `GET /api/v1/audit/verify` — verifies the tenant chain and returns HTTP 409 if integrity checks fail.

Metadata policy deliberately permits only a small set of bounded scalar fields and rejects keys resembling passwords, secrets, tokens, cookies, authorization, email, phone or address. Do not place free-form user content or sensitive personal/industrial details in audit metadata.

## Query and index review

Additional compound indexes support frequent tenant-scoped list paths:
- Maintenance work orders: tenant + plant + status with created-at ordering; tenant + plant + due date.
- Non-conformances: tenant + plant + status recency and status/severity recency.
- Corrective actions: tenant + plant + due date and created-at ordering.
- Quality plans: tenant + plant + applies-to + status + updated-at ordering.

Existing asset, production order, inspection and domain-event indexes were reviewed and retained. Indexes increase write and storage costs; do not add indexes without validating representative query plans and cardinality.

### Explain-plan review procedure

Run against a staging dataset with representative tenant sizes and realistic filters:

```javascript
db.maintenanceworkorders.find({
  organizationId: ObjectId("<tenant>"),
  plantId: ObjectId("<plant>"),
  status: "requested"
}).sort({ createdAt: -1 }).limit(20).explain("executionStats")

db.nonconformances.find({
  organizationId: ObjectId("<tenant>"),
  plantId: ObjectId("<plant>"),
  status: "open",
  severity: "major"
}).sort({ createdAt: -1 }).limit(20).explain("executionStats")

db.correctiveactions.find({
  organizationId: ObjectId("<tenant>"),
  plantId: ObjectId("<plant>")
}).sort({ dueAt: 1 }).limit(20).explain("executionStats")
```

Review `winningPlan`, `totalKeysExamined`, `totalDocsExamined`, `nReturned`, sort stages and execution time. Compare with a production-like baseline before claiming improvement. Collection names may differ according to Mongoose pluralization; confirm with `show collections`.

## Transaction and deployment requirements

- MongoDB must run as a replica set or supported sharded deployment with transaction support. Local Compose configures a single-node replica set for development only. Do not run parallel operations on a single transaction session; transaction-scoped reads and writes in maintenance downtime paths are intentionally serialized.
- Run migrations/index builds during a controlled deployment window and inspect index build impact.
- Monitor transaction retries/aborts, tenant audit-head contention, p95/p99 latency, slow queries, pool saturation and index growth.
- Export/anchor tenant head hashes to an independently controlled external store if protection against privileged database administrators is required.

## Security and assurance limitations

A hash chain is tamper-evident, not cryptographically immutable. A database administrator with sufficient privileges could rewrite entries and the head together. Mongoose hooks do not protect direct database writes. External anchoring, restricted database roles, backups with immutable retention and independent verification are required for stronger assurance.

This milestone does not claim measured latency reduction, throughput, RPO/RTO, formal compliance certification or protection against a fully privileged database attacker. Load tests, cross-tenant integration tests and external audit anchoring remain deployment gates. ForgeOS is not a safety-rated industrial control system.
