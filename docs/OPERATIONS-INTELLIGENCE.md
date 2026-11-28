# Milestone 7 — Operations intelligence

## Dashboard API
Authenticated endpoint: `GET /api/v1/operations-intelligence/dashboard`.

Query parameters:
- `startDate`, `endDate`: ISO-8601 timestamps; defaults to the last seven days.
- `plantId`: optional 24-character plant ID, validated against the authenticated organization.
- Maximum reporting window: 93 days. Aggregation dates and chart buckets use UTC.

All database queries are constrained by the authenticated organization. The API never accepts an organization ID from the caller.

## Metrics and definitions

### Production throughput
Sums `quantity.good` and `quantity.scrap` from `output.reported` production events recorded in the selected period. Each event is joined to its production order and scoped to the selected tenant and optional plant. Daily buckets include zero-output days.

### Recorded maintenance downtime
Sums the overlap between each recorded maintenance downtime interval and the requested reporting window. Open intervals are clipped at the current time. This is recorded work-order downtime, not an inferred machine-state signal. Overlapping intervals are not deduplicated and may double-count if operations create overlapping work orders for one asset.

### Quality
- Production good yield = good units / (good units + scrap units).
- Inspection pass rate = passed completed inspections / all completed inspections.
- Non-conformance counts are grouped by current status for records raised during the reporting window.

Production good yield and inspection pass rate are separate measures; one is not substituted for the other.

## OEE disclosure
The API returns the three OEE components and an overall OEE field, but availability, performance and overall OEE remain `null` until the platform has the required master data:
1. Planned production minutes / shift calendars by plant, line or asset.
2. Ideal cycle-time standards by SKU and operation.

Quality component currently shows production good yield as a transparent proxy. It is not labeled as a verified OEE score. The dashboard explicitly lists missing inputs rather than inventing availability or performance percentages. Asset counts are contextual only and are not used as a fabricated availability denominator.

## Data limitations and future hardening
- Output metrics reflect submitted production output events, not PLC/SCADA counter readings. Duplicate event submission protections and reconciliation remain future work.
- Recorded downtime is based on maintenance work-order intervals; unreported stoppages and overlapping intervals can affect totals.
- Inspection metrics include only completed inspections in the selected date window. Reopened/voided inspection semantics are not included.
- Reporting is UTC; plant-local shift calendars and daylight-saving boundaries are not modeled.
- No forecasting, anomaly detection or AI-generated recommendations are claimed.
- Dashboard queries are bounded to 93 days but need production-scale load tests, query-plan review and possibly pre-aggregated daily facts for large tenants.

## Tests
Pure metric tests cover zero-filled daily output, clipped downtime overlaps and null-safe percentages. Query schema tests cover date ordering, range bounds, tenant-field rejection and plant ID format. Database-backed tenant-isolation and aggregation integration tests should be added with the platform's replica-set test harness before production rollout.
