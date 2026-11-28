# Maintenance-aware production scheduling

Milestone 15 connects the maintenance work-order lifecycle with production resource planning so planned or active asset downtime cannot silently overlap production allocations.

## Planned downtime reservations

Maintenance managers can optionally add both `plannedDowntimeStartAt` and `plannedDowntimeEndAt` when creating a maintenance work order. The timestamps are UTC instants; the UI converts the operator's local datetime input to ISO timestamps. Both values are required together and end must be later than start.

A reservation is considered active while its work order is in `requested`, `assigned`, `in_progress`, or `on_hold`. Completed and cancelled work orders no longer reserve the planned window. Existing open downtime intervals are also treated as unavailable.

## Bidirectional conflict prevention

- Creating or rescheduling an asset-backed production schedule checks for overlapping planned maintenance windows and open downtime intervals. Conflicts return HTTP 409 `ASSET_MAINTENANCE_WINDOW_CONFLICT`.
- Creating a maintenance work order with a planned downtime window checks for overlapping active maintenance reservations and planned/published production schedules. Conflicts return HTTP 409 `MAINTENANCE_WINDOW_CONFLICT` or `PRODUCTION_SCHEDULE_CONFLICT`.
- Work-cell schedules are unaffected unless they are explicitly asset-backed; this avoids inventing a machine mapping for a work cell.
- Interval overlap uses half-open boundaries: `existing.start < requested.end` and `existing.end > requested.start`. Adjacent windows can meet exactly without being treated as overlapping.

## Audit and persistence

Maintenance work-order creation, its initial maintenance event, optional assignment event, and audit-ledger entry are committed in one MongoDB transaction. Planned downtime timestamps are included in the event and audit metadata. A compound index supports tenant/asset/window/status lookups.

## API contract

`POST /api/v1/maintenance-work-orders` accepts optional paired ISO timestamps:

- `plannedDowntimeStartAt`
- `plannedDowntimeEndAt`

The existing `POST /api/v1/production-schedules` and `PATCH /api/v1/production-schedules/:scheduleId` endpoints enforce maintenance availability for asset-backed schedules.

## Operational limitations

- This is an application-level preflight check. Concurrent maintenance and production requests can still race between conflict lookup and write; high-concurrency dispatch requires a serialized asset-reservation/locking design.
- Planned windows are explicit work-order reservations, not a generated preventive-maintenance calendar.
- No external CMMS, PLC/SCADA, machine telemetry, shift calendar, or live machine-state integration is claimed.
- Work-cell allocations do not automatically imply a particular asset. Assign the asset explicitly to receive asset-level maintenance conflict checks.

## Validation

Schema tests verify paired timestamps and chronological ordering. Repository CI runs typecheck, build, lint and tests; CodeQL validates the changed TypeScript paths.
