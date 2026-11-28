# Workforce competency and capacity planning

## Scope

Milestone 18 adds tenant-scoped maintenance workforce profiles and capacity-aware work-order assignment. It is a planning control, not a timeclock, payroll, certification authority, or dispatch optimizer.

## Workforce profiles

A profile is unique per organization and user. It stores:
- Active/inactive workforce status.
- Explicit eligible plant IDs, all validated against active plants in the current organization.
- Normalized competency codes (for example, `mechanical_repair`, `electrical`, `inspection`).
- Maximum weekly planned effort in minutes (60–10,080).
- Actor attribution and audit-ledger history for profile changes.

Only active organization members with the `maintenance_technician` or `maintenance_manager` role can receive profiles. The client cannot supply an organization ID; tenant scope comes from authenticated membership.

## Scheduled work and assignment

Maintenance work orders may declare:
- Scheduled work start/end timestamps.
- Estimated effort in minutes.
- Required competency codes.

A scheduled work window must be positive and remain within one UTC Monday-to-Monday capacity week. An assignment requires a scheduled window and effort estimate. During create/assign transactions the API verifies:
1. An active workforce profile exists.
2. The technician is eligible for the work order's plant.
3. Every required skill is present in the profile.
4. No other active assignment overlaps the proposed time window.
5. Existing committed effort plus requested effort does not exceed weekly capacity.

The assignment and its maintenance event/audit-ledger entry are written in the same MongoDB transaction. The tenant audit-ledger head is the shared write-conflict point for concurrent assignment mutations; this provides serialization but creates broader per-tenant contention than a per-technician lock.

Workforce profile edits are rejected if they would remove a plant or competency used by an active assignment, or reduce weekly capacity below a week's already committed work.

## API

All routes require authentication. Workforce administration endpoints require owner, admin, plant manager, or maintenance manager.

- `GET /api/v1/workforce?plantId=&skill=&status=&q=` — tenant-scoped configured workforce.
- `PUT /api/v1/workforce/:userId` — replace profile plant scope, skills, weekly capacity, and status.
- `GET /api/v1/workforce/:userId/capacity?from=&to=` — bounded (maximum 31 days) assignment and utilization snapshot.
- `POST /api/v1/maintenance-work-orders` — accepts optional scheduled work window, effort, skills, and technician; if a technician is supplied, all capacity checks apply.
- `PATCH /api/v1/maintenance-work-orders/:workOrderId/assign` — revalidates capacity and writes assignment, event, and audit in one transaction.

## Capacity semantics and limitations

- Weekly capacity is a configured planning ceiling, not an assertion of contractual hours or actual availability.
- Windows and capacity weeks are evaluated in UTC; shift-calendar local time windows are not yet enforced for technician assignments.
- Skills are organization-maintained labels; no external certificate registry or expiry verification is connected.
- The utilization endpoint reports scheduled effort of active assigned/in-progress/on-hold work orders intersecting the requested window. It does not calculate actual worked time.
- This milestone does not implement multi-technician crews, break/lunch modeling, overtime policy, travel time, on-call rotations, automatic assignment optimization, or external HR/payroll integration.
- Deterministic database-backed service tests cover skill, plant, overlap, and weekly-capacity decisions. HTTP-level concurrent assignment races and production load benchmarking remain follow-up verification.
