# Milestone 4 — Production orders and execution

## Scope
Adds organization-scoped manufacturing orders with SKU identity, planned quantity, priority and due date. Each order carries an ordered routing snapshot with operation codes, line/work-cell assignments, optional operational asset, operator and shift. Operations move through pending → ready → in progress → completed. Order release and cancellation are explicit server-validated transitions.

## API
- GET /api/v1/production-orders — bounded pagination, search, plant/status/priority filters and deterministic sorting.
- POST /api/v1/production-orders — create a draft order and ordered routing (owner, admin, plant manager, production supervisor).
- GET /api/v1/production-orders/:orderId — tenant-scoped order, routing, and latest 100 events.
- PATCH /api/v1/production-orders/:orderId/status — release or cancel with lifecycle validation.
- PATCH /api/v1/production-orders/:orderId/operations/:operationId/start — start the next ready operation.
- PATCH /api/v1/production-orders/:orderId/operations/:operationId/complete — capture good/scrap output and complete the operation.

## Controls and data integrity
- Tenant context comes only from verified authentication; organizationId/status/quantities cannot be injected at order creation.
- Plant, line, work-cell, assigned asset and operator references are validated against the active organization.
- Order numbers are unique within an organization; routing sequence values must be unique and ascending.
- Only the next ready operation can start; an order cannot run two operations concurrently.
- Output is bounded by planned quantity. Final-operation output determines order-level good and scrap totals.
- Production events retain actor, timestamp, operation, transition and output details. There is no event mutation API.

## Limitations and next hardening
- Event writes are append-only at the application/API level, not cryptographically immutable. Order and event writes are not yet wrapped in a single MongoDB transaction; reconcile failures and concurrency behavior with database-backed integration tests before production.
- Operator and shift assignments are captured as routing snapshots; shift roster/scheduling and real ERP/MES integrations are not implemented.
- No real machine telemetry or production output is synthesized. Values are user-reported operational records.
