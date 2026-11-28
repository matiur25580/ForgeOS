# Transactional Reservation Integrity

## Problem

Production schedule creation and rescheduling, and maintenance downtime reservation creation, previously performed overlap checks before opening their write transactions. Two concurrent requests could both observe an empty reservation window and then commit overlapping records.

## Transactional revalidation

The scheduling and maintenance write paths now repeat their relevant conflict queries inside the same MongoDB transaction that creates or updates the reservation:

- Production schedule creation rechecks active production reservations and asset maintenance windows.
- Production schedule rescheduling rechecks active production reservations and asset maintenance windows, excluding the schedule being changed.
- Maintenance work-order creation rechecks active maintenance downtime reservations and active production schedules.
- A conflict discovered during the transactional recheck returns HTTP 409 with the existing domain-specific conflict code; the transaction does not create the reservation.

These writes append to the tenant audit ledger in the same transaction. The audit-ledger head is a shared tenant-scoped write point: concurrent audited mutations contend on that document. MongoDB transaction retry behavior reruns the callback after a transient write conflict, so the reservation checks execute again against the newly committed state before a retry can commit.

## Important boundaries

- This is conflict prevention for the existing exclusive asset/work-cell reservation model, not a finite-capacity optimizer.
- Tenant-level audit-head contention serializes more writes than only scheduling writes. High-volume deployments should move to explicit resource-scoped reservation guard documents or another proven serialization primitive, with an intentional migration and contention benchmark.
- This does not add crew/labor assignment, parallel machine capacity, setup/changeover time, material availability, overtime, cross-midnight shifts, or automatic sequencing.
- MongoDB transactions require a replica set or sharded cluster. Deployments must validate transaction retry behavior on their actual MongoDB topology.
- No claim is made that this replaces industrial control-system interlocks or confirms live machine state.

## Verification checklist

1. Submit two concurrent schedule-create requests for the same asset and overlapping intervals; at most one may succeed.
2. Submit a production schedule and a planned maintenance downtime reservation concurrently for the same asset and overlapping intervals; at most one may succeed.
3. Repeat the race with work-cell schedules.
4. Reschedule an existing schedule into a window that becomes occupied during the request; the reschedule must return 409.
5. Confirm every committed reservation has its corresponding audit-ledger entry and no rejected transaction leaves a reservation or audit event.
6. Run the API typecheck, build, lint, and test suite, then verify CI and CodeQL on the exact PR head.

The repository currently has schema/service unit tests, but deterministic multi-request MongoDB integration tests are still required to turn this checklist into automated concurrency regression coverage.
