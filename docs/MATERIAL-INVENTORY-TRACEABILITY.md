# Milestone 13 — Material inventory and lot traceability

## Purpose
Adds a tenant-scoped material master and plant-level inventory lots so production teams can record receipts, issues and controlled stock adjustments with an auditable movement history.

## Capabilities
- Material master records with organization-unique material codes, category, unit of measure, reorder point and active/inactive lifecycle.
- Plant-level lot receipts with supplier references and optional expiry dates.
- Explicit lot issue transactions, optionally linked to an active production order in the same organization and plant.
- Reason-required stock adjustments with increase/decrease direction.
- Transaction-coupled lot balance updates, immutable movement records and hash-chained audit events.
- Tenant-scoped, paginated material, lot and movement queries; bounded filters and compound indexes.
- Role controls: owner/admin/plant manager manage materials, receipts and adjustments; production supervisors may issue stock.

## Data integrity and security
- Organization scope is always derived from verified authentication; client organization IDs are rejected by strict request schemas.
- Plant and material references are checked inside the authenticated organization.
- A lot cannot be issued or adjusted when blocked or expired; stock cannot become negative.
- Each write updates the lot balance, appends a movement and appends the audit record in one MongoDB transaction.
- Movement history has no update/delete API. This is application-level append-only behavior, not a database-admin-proof immutable ledger.
- Inventory transactions use explicit user-entered quantities. The system does not claim automatic BOM consumption, lot allocation, reservations or ERP synchronization.

## API
- GET/POST /api/v1/materials
- GET /api/v1/materials/:materialId
- PATCH /api/v1/materials/:materialId
- GET /api/v1/inventory/lots
- POST /api/v1/inventory/receipts
- PATCH /api/v1/inventory/lots/:lotId/status\n- POST /api/v1/inventory/lots/:lotId/transactions
- GET /api/v1/inventory/movements\n- GET /api/v1/inventory/summary (usable stock excludes blocked and expired lots)

## Operational notes and limitations
- MongoDB transactions require a replica set or sharded deployment.
- Reorder-point visibility is a simple on-hand comparison across currently loaded lot records; it is not a procurement recommendation or demand forecast.
- FIFO/FEFO selection, reservations, bill of materials, supplier master, purchase-order receiving, cycle-count workflows and load-tested concurrency are future work.
- Database-backed cross-tenant integration tests and production-scale load tests remain deployment gates.
