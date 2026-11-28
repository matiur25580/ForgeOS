# Shift calendars and operating windows

Milestone 16 introduces plant-scoped weekly operating windows used by production scheduling.

## Calendar contract

- One shift calendar is stored per organization and plant.
- The calendar timezone is an IANA timezone and represents plant-local wall-clock time.
- Each weekly window has a shift code/name, weekday (Sunday = 0 through Saturday = 6), start minute and end minute.
- Windows must have a positive duration, remain within one local weekday, and cannot overlap on the same weekday.
- Shift codes may repeat on different weekdays; within one weekday they are unique.
- The API replaces the complete weekly window set and increments a revision. Tenant identity and revision are server-controlled.
- Calendar create/update writes an audit-ledger event in the same MongoDB transaction.

## API

All endpoints require authentication and derive organization scope from the authenticated membership.

- `GET /api/v1/shift-calendars?plantId=<id>` returns the plant calendar or `null`.
- `PUT /api/v1/shift-calendars` replaces a calendar using `plantId`, `timezone`, and `windows`. Writers are owner, admin, plant manager and production supervisor.

Each window uses `code`, `name`, `weekday`, `startMinute` and `endMinute`. Minute values are local wall-clock minutes from midnight; an end minute of 1440 means midnight at the end of that weekday.

## Scheduling enforcement

When a plant has a configured calendar, creating or rescheduling a production schedule requires the complete half-open schedule interval to fit inside one window on one local weekday. Violations return HTTP 409 `SHIFT_WINDOW_CONFLICT` and include the calendar timezone. Plants without a configured calendar retain the previous scheduling behavior for backward compatibility.

## Explicit limitations

- Cross-midnight shift windows are not supported; model them as separate weekday windows only when their actual operating semantics permit it.
- Calendar exceptions, holidays, temporary closures, rotating patterns, labor/crew capacity, parallel resource capacity, overtime and automatic schedule optimization are not included.
- The calendar is a planning rule, not evidence of live plant operation or machine connectivity.
- DST transitions follow the plant's IANA timezone. Deployments should validate local operating policy for ambiguous or skipped wall-clock times during DST changes.
- Scheduling conflict checks remain application-level preflight checks; they are not a serialized reservation lock.

## Validation

Schema tests cover weekday bounds, shift ordering, overlap prevention and server-owned fields. Service tests cover timezone conversion and schedule fit at shift boundaries. CI remains the authoritative typecheck/build/lint/test gate.
