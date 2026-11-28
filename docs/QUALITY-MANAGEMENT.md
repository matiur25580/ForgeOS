# Milestone 6 — Quality management

## Scope
Adds tenant-scoped, version-snapshotted quality plans, production/asset/incoming-material inspections, measured inspection results, automatic non-conformance creation for failed checks, controlled product disposition and corrective/preventive action (CAPA) tracking.

## API
All routes are mounted under `/api/v1/quality` and require an authenticated active organization membership.

- GET/POST `/plans` — bounded plan listing and manager-only plan creation. A plan has a plant, applicability, version, and 1–40 uniquely coded checks with method and optional numeric limits.
- GET/POST `/inspections` — list and create draft inspection records from an active tenant plan. The plan's current version and plant are snapshotted. A production order, asset or incoming-material lot is validated against plan applicability and tenant/plant scope.
- PATCH `/inspections/:inspectionId/complete` — complete a draft inspection, calculate pass/fail and create a non-conformance for every failed check.
- GET `/non-conformances` — paginated tenant register with status/severity/search filters.
- PATCH `/non-conformances/:ncId/disposition` — record rework, reject, use-as-is or return-to-supplier with required rationale.
- PATCH `/non-conformances/:ncId/close` — close only after a disposition is recorded.
- GET/POST `/corrective-actions` — list CAPA work and create a corrective action linked to an open non-conformance and active tenant assignee.
- PATCH `/corrective-actions/:actionId/status` — validated open → in-progress → verification → completed lifecycle, with cancellation from open/in-progress and verification notes required.

## Authorization and integrity
- Tenant scope is derived from the authenticated membership; request-body organization IDs are rejected by strict Zod schemas.
- Quality plan creation, disposition, closure and CAPA management require owner/admin/plant-manager/quality-manager roles. Quality inspectors can record and complete inspections.
- Plans and subjects (plant, production order, asset, lot) are validated in the same organization; an inspection cannot use an asset plan for a production order.
- Numeric inspection outcomes are checked against configured minimum/maximum bounds. The client cannot report a pass when the observed value is outside the plan limits.
- Failed checks create individual non-conformance records; disposition and CAPA state transitions are server validated.
- Evidence is stored as a secure reference only. No direct upload endpoint or external laboratory/ERP integration is introduced.

## Limitations and production hardening
- Plan authoring currently creates version 1; plan revision/approval and immutable historical plan editing are not yet exposed.
- Inspection completion and automatic non-conformance creation are not yet wrapped in a MongoDB transaction. A mid-batch failure could leave a completed inspection with only some non-conformance records; transaction-backed atomicity and idempotent retry are required before production.
- CAPA assignment is tenant membership checked; assignment-specific worker permissions, root-cause taxonomy, effectiveness sampling and automated recurrence are future work.
- Quality records do not yet emit a unified cross-module cryptographic audit ledger. Current state is application-level, and external retention/security review remains necessary.
- The current React workspace provides a lightweight single-check plan authoring form and operational lists; bulk plan authoring, richer measurement types, sampling standards, SPC, certificates and supplier portals are not included.
