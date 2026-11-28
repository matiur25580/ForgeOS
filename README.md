# ForgeOS

**Industrial Operations & Manufacturing Intelligence Platform**

ForgeOS is a multi-tenant manufacturing operations platform designed to help industrial teams coordinate production execution, machine availability, maintenance, quality inspections, and operational performance from a single system.

> Project status: Milestones 1–17 are merged; Milestone 18 workforce competency and capacity planning is in progress. Production lifecycle controls, tenant audit integrity, signed checkpoint exports, transactional audit event delivery, tenant-scoped outbox health visibility, plant-level material inventory and lot traceability, maintenance-aware scheduling, and timezone-aware shift-window governance are implemented. External provider activation, production infrastructure, and recovery drills remain operator responsibilities.

## Product vision

Manufacturing teams often manage production schedules, machine downtime, maintenance requests, quality checks, and shift handovers across disconnected tools. ForgeOS brings these operational workflows together with clear ownership, traceable state changes, and actionable production metrics.

## Target users

- Plant and operations managers
- Production supervisors and shift leads
- Maintenance engineers and technicians
- Quality assurance inspectors
- Industrial engineering and continuous-improvement teams
- Enterprise administrators managing multiple plants

## Core product areas

1. **Enterprise identity and tenancy** — organizations, plant membership, role-based permissions, and tenant isolation.
2. **Plant and asset registry** — plants, production lines, work cells, machines, and criticality.
3. **Production execution** — production orders, routing steps, shift plans, output capture, and order progress.
4. **Maintenance operations** — preventive/corrective work orders, assignment, downtime windows, and maintenance history.
5. **Quality management** — versioned inspection plans, inspection outcomes, non-conformance records, disposition, and corrective actions.
6. **Operational intelligence** — OEE inputs and explainable metrics for availability, performance, quality, downtime, and throughput.
7. **Operations intelligence** — tenant-scoped production throughput, recorded downtime, quality yield and inspection trends with transparent metric definitions.
8. **Material inventory** — material masters, plant-level lots, receipts, issues, stock adjustments and movement history.
9. **Audit and traceability** — append-oriented business events, actor attribution, and operational history.

## Engineering principles

- Tenant scope is derived from authenticated membership, never trusted from client-supplied organization identifiers.
- Every state transition is validated server-side and recorded with actor and timestamp.
- Metrics expose their formulas and source data; no fabricated AI or sensor data is presented as real.
- Integrations (PLC/SCADA, ERP, MES, IoT gateways) are explicit adapters and are not simulated as connected systems.
- Operational commands are validated, permission-checked, and auditable.
- Production readiness requires automated tests, deployment configuration, observability, backup/recovery, and security review.

## Planned technology

- Frontend: React, TypeScript, Vite
- Backend: Node.js, Express, TypeScript
- Database: MongoDB with Mongoose
- Validation: Zod
- Testing: Vitest / Node test runner / Supertest as appropriate
- Tooling: ESLint, Prettier, Docker Compose, GitHub Actions

## Delivery roadmap

| Milestone | Scope |
| --- | --- |
| 1. Platform foundation | Monorepo, typed API, environment validation, health checks, Docker, CI |
| 2. Enterprise identity | Authentication, organizations, membership, RBAC, tenant isolation — merged |
| 3. Plant & asset registry | Plants, lines, work cells, machines, criticality, asset lifecycle — merged |
| 4. Production execution | Tenant-scoped orders, SKU/routing, work-cell/shift assignment, operation lifecycle and good/scrap reporting — merged |
| 5. Maintenance operations | Preventive/corrective work orders, technician assignment, explicit downtime intervals and asset maintenance history — merged |
| 6. Quality management | Versioned inspection plans, quality inspections, non-conformance, disposition, corrective actions — merged |
| 7. Operations intelligence | Production throughput, downtime, quality yield and inspection dashboards — merged; full OEE awaits planned-time and ideal-cycle standards |
| 8. Enterprise hardening | Request correlation, API security regression tests, CodeQL and Dependabot — merged |
| 9. Production readiness | Graceful shutdown, structured request logs, draining-aware health checks, container hardening, backup/restore helpers and operational runbook — merged; production infrastructure and recovery drills remain operator gates |
| 10. Audit integrity & performance | Tenant-scoped hash-chained audit ledger, transaction-coupled critical workflow events, integrity verification API, query-oriented compound indexes and performance runbook — merged |
| 11. Enterprise integration & external audit anchoring | Transactional tenant-scoped audit outbox, leased/retryable delivery worker contract, HMAC-signed checkpoint export and verification API — merged; external provider activation remains an operator task |
| 12. Event governance & integration reliability | Tenant-scoped outbox health snapshot, backlog age/expired lease/failure visibility, deterministic health evaluation and operational reliability runbook — merged |
| 13. Material inventory & lot traceability | Tenant-scoped material master, plant-level lots, transactional receipts/issues/adjustments, append-only movement history and audit coupling — merged |
| 14. Production planning & scheduling intelligence | Tenant-scoped work-cell/asset allocations, overlap conflict checks, schedule lifecycle, revision history and audit integration — merged |
| 15. Maintenance-aware production scheduling | Planned asset downtime reservations, bidirectional maintenance/production conflict checks, transactional maintenance creation and audit integration — merged |
| 16. Shift calendar & operating-window governance | Plant-local weekly shift windows, timezone-aware calendar administration, schedule-to-shift validation and audit history — merged |
| 17. Transactional reservation integrity | Transactional revalidation of production and maintenance reservations, plus MongoDB-backed concurrent reservation regression coverage — merged |\n| 18. Workforce competency & capacity planning | Tenant-scoped technician skills, plant eligibility, scheduled work windows, weekly capacity controls and utilization visibility — in progress |

## Local development

Copy `.env.example` to `.env`, then run `docker compose up --build` to start MongoDB (single-node replica set) and the API. Start the web client with `npm run dev:web`. For a host-run API, configure a replica set whose advertised member hostname is reachable from the host. Never commit real credentials; use environment templates with placeholders only.

## Implemented identity milestone

- bcrypt password hashing, validated registration and login, signed short-lived access JWTs.
- HttpOnly refresh cookie with rotation, token-family reuse detection and session revocation.
- Organization, membership and operational role models with active-status checks on each request.
- Tenant context is derived from the access token and verified membership, not client-supplied organization IDs.
- Organization membership listing and role-restricted member provisioning for existing accounts.
- Authenticated React workspace, current organization context and owner/admin team access panel.
- MongoDB replica-set transactions for registration and refresh rotation.

See [Audit integrity and performance](docs/AUDIT-INTEGRITY-PERFORMANCE.md), [Production readiness](docs/PRODUCTION-READINESS.md), [Enterprise hardening](docs/ENTERPRISE-HARDENING.md), [Security policy](SECURITY.md), [Identity and tenancy documentation](docs/IDENTITY-AND-TENANCY.md), [Plant and asset registry](docs/PLANT-AND-ASSET-REGISTRY.md), [Production execution](docs/PRODUCTION-EXECUTION.md), [Maintenance operations](docs/MAINTENANCE-OPERATIONS.md), [Quality management](docs/QUALITY-MANAGEMENT.md), [Operations intelligence](docs/OPERATIONS-INTELLIGENCE.md), and [Material inventory and lot traceability](docs/MATERIAL-INVENTORY-TRACEABILITY.md), [Production planning and scheduling](docs/PRODUCTION-PLANNING-SCHEDULING.md), and [Maintenance-aware scheduling](docs/MAINTENANCE-AWARE-SCHEDULING.md), and [Shift calendars and operating windows](docs/SHIFT-CALENDAR-OPERATING-WINDOWS.md), and [Transactional reservation integrity](docs/TRANSACTIONAL-RESERVATION-INTEGRITY.md), and [Workforce capacity planning](docs/WORKFORCE-CAPACITY-PLANNING.md).

## Security disclosure

Do not use real plant credentials, production secrets, customer information, or sensitive industrial network details in issues or sample data. Report security concerns privately to the repository maintainer.
