# Production planning and scheduling

Milestone 14 adds tenant-scoped resource scheduling for released production-order operations.

## Capabilities

- Allocate a routing operation to a plant work cell or operational asset.
- Calculate the scheduled end from a start timestamp and bounded duration.
- Detect overlapping planned/published allocations for the same resource and plant.
- Publish or cancel a planned schedule; cancelled records remain available for traceability.
- Reschedule planned allocations with a mandatory reason and an incremented revision snapshot.
- Apply organization scope from authenticated membership, writer-role authorization, and audit-ledger entries.
- List schedules with plant/status/date filters and bounded pagination.

## API

All endpoints are under `/api/v1/production-schedules` and require authentication.

- `GET /`: paginated schedule list; optional `plantId`, `status`, `from`, `to`, `page`, `limit`.
- `POST /`: create a planned allocation for a released/in-progress order operation. Choose exactly one resource type: `asset` with `assetId`, or `work_cell` with `workCellCode`.
- `PATCH /:scheduleId`: reschedule a planned allocation with `scheduledStartAt`, `durationMinutes`, and a required `reason`.
- `PATCH /:scheduleId/status`: publish or cancel a planned schedule.

Resource conflicts return HTTP 409 with `RESOURCE_SCHEDULE_CONFLICT`. An operation has one schedule record. A planned schedule can be revised; a published schedule is immutable except for cancellation, and a cancelled schedule is terminal.

## Planning assumptions and limitations

- Times are stored as UTC instants; the UI converts the operator's local datetime input to ISO UTC.
- Conflict detection uses half-open intervals: `existing.start < requested.end` and `existing.end > requested.start`.
- Current capacity is a single exclusive allocation per selected work cell or asset. Parallel capacity, crew/labor, shift calendars, setup/changeover, material availability, maintenance windows, finite-capacity optimization and automatic sequencing are not inferred.
- Work-cell and asset availability are checked against the current plant/asset registry. This is not a live machine-state integration.
- Conflict checks are application-level validation; deployments requiring hard real-time concurrent dispatch should add a serialized resource-reservation/locking strategy.
- Schedule publication is a planning commitment, not proof that a machine or operator is online.

## Validation

Schema tests cover resource selection, tenant/lifecycle field rejection, duration bounds, reschedule reasons and date-range pagination. CI also runs repository typecheck, build, lint and test suites.
