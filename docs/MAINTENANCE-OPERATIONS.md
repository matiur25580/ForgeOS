# Milestone 5 — Maintenance operations

## Scope
Tenant-scoped preventive, corrective, inspection and emergency maintenance work orders. Each work order references one active tenant plant and an asset belonging to that plant. Work can be assigned to active maintenance technicians or maintenance managers, progressed through a validated lifecycle, and associated with one or more explicit downtime intervals.

## API
- GET /api/v1/maintenance-work-orders — bounded pagination, search, plant/asset/status/type/priority/assignee filters. Technician role sees only assigned work.
- POST /api/v1/maintenance-work-orders — create a work order (owner, admin, plant manager, maintenance manager).
- GET /api/v1/maintenance-work-orders/:workOrderId — tenant-scoped details and latest 100 events; technicians can see only assigned work.
- PATCH /api/v1/maintenance-work-orders/:workOrderId/assign — assign an active tenant maintenance technician/manager before work starts.
- PATCH /api/v1/maintenance-work-orders/:workOrderId/status — requested → assigned → in_progress ↔ on_hold → completed, with cancellation from non-terminal states.
- POST /api/v1/maintenance-work-orders/:workOrderId/downtime/start — open a downtime interval during in-progress work and mark the asset as in maintenance.
- POST /api/v1/maintenance-work-orders/:workOrderId/downtime/end — close the interval, calculate elapsed minutes and restore the asset's previous operational/standby status.

## Security and integrity
- Organization scope is taken from verified authentication, never request-body tenant IDs.
- Technician assignment is checked against active membership and an eligible maintenance role.
- Maintenance technicians may read and update only work orders assigned to them.
- Work order numbers are unique per organization; all list queries are bounded and tenant-scoped.
- Downtime cannot overlap another open downtime interval for the same asset (application-level check).
- Event records capture actor, timestamps, state changes, assignment and downtime details. No event update/delete API is exposed.

## Limitations and production hardening
- Work order, asset status and event writes are not yet transactionally coupled; use MongoDB replica-set transactions plus database-backed concurrency tests before production.
- Preventive maintenance schedules/recurrence generation, parts inventory, labor time sheets, approvals, CMMS/ERP integrations and notifications are not included.
- Event immutability is application-level, not cryptographic or externally retained.
- Downtime duration is wall-clock elapsed time rounded up to whole minutes; plant calendars and planned-vs-unplanned availability classification are future work.
