# ForgeOS

**Industrial Operations & Manufacturing Intelligence Platform**

ForgeOS is a multi-tenant manufacturing operations platform for coordinating production execution, machine availability, maintenance, quality inspections, workforce capacity, material inventory and operational performance in one auditable workspace.

> **Project status:** Milestones 1–18 are merged into `main`. The current repository includes enterprise identity and tenancy, plant and asset registry, production execution, maintenance and quality workflows, operations intelligence, audit integrity, integration event governance, material lot traceability, production scheduling, shift calendars, transactional reservation integrity, and maintenance workforce competency/capacity planning. External provider activation, production infrastructure and recovery drills remain operator responsibilities.

## At a glance

- **Audience:** Plant and operations managers, production supervisors, maintenance teams, quality inspectors, industrial engineers and enterprise administrators.
- **Architecture:** TypeScript monorepo with a React/Vite browser client, Express API and MongoDB/Mongoose persistence.
- **Tenant model:** Organization membership and role-based access; tenant scope is derived from authenticated membership rather than trusted from client-supplied organization IDs.
- **Operational focus:** Validated state transitions, reservation conflict checks, audit history and transparent metric definitions.
- **Integration boundary:** PLC/SCADA, ERP, MES and IoT gateways are not represented as connected live systems.

## Dashboard gallery

The following 12 original SVGs are **illustrative design mockups**, not screenshots of a deployed environment. All values and records shown are synthetic examples; they do not represent live plant telemetry, customer data or measured production performance.

<figure>
  <img src="docs/readme-dashboard/01-plant-operations-command.svg" alt="ForgeOS Plant operations command dashboard illustration" width="1440" />
  <figcaption><strong>01. Plant operations command</strong> — Executive view of production, assets, maintenance and quality indicators.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/02-plant-and-asset-registry.svg" alt="ForgeOS Plant and asset registry dashboard illustration" width="1440" />
  <figcaption><strong>02. Plant and asset registry</strong> — Plant hierarchy, production lines, work cells, machine records and criticality.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/03-production-execution.svg" alt="ForgeOS Production execution dashboard illustration" width="1440" />
  <figcaption><strong>03. Production execution</strong> — Production orders, routing steps, shift assignment and good/scrap output capture.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/04-shift-scheduling.svg" alt="ForgeOS Shift and production scheduling dashboard illustration" width="1440" />
  <figcaption><strong>04. Shift and production scheduling</strong> — Resource reservations, overlap controls and plant operating windows.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/05-maintenance-work-orders.svg" alt="ForgeOS Maintenance operations dashboard illustration" width="1440" />
  <figcaption><strong>05. Maintenance operations</strong> — Preventive/corrective work orders, technician assignment and downtime history.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/06-workforce-capacity.svg" alt="ForgeOS Workforce competency and capacity dashboard illustration" width="1440" />
  <figcaption><strong>06. Workforce competency and capacity</strong> — Technician skills, eligible plants, weekly planned effort and utilization.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/07-quality-inspection.svg" alt="ForgeOS Quality and corrective actions dashboard illustration" width="1440" />
  <figcaption><strong>07. Quality and corrective actions</strong> — Versioned inspection plans, outcomes, non-conformance and CAPA workflow.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/08-material-inventory.svg" alt="ForgeOS Material inventory and lot traceability dashboard illustration" width="1440" />
  <figcaption><strong>08. Material inventory and lot traceability</strong> — Plant-level material lots, receipts, issues, adjustments and movement history.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/09-operations-intelligence.svg" alt="ForgeOS Operations intelligence dashboard illustration" width="1440" />
  <figcaption><strong>09. Operations intelligence</strong> — Explainable throughput, recorded downtime and quality-yield trends.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/10-audit-integrity.svg" alt="ForgeOS Audit integrity and event ledger dashboard illustration" width="1440" />
  <figcaption><strong>10. Audit integrity and event ledger</strong> — Tenant-scoped audit history, integrity checkpoints and verification controls.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/11-enterprise-integration.svg" alt="ForgeOS Integration and event reliability dashboard illustration" width="1440" />
  <figcaption><strong>11. Integration and event reliability</strong> — Outbox health, retry/lease visibility and signed checkpoint export concepts.</figcaption>
</figure>

<figure>
  <img src="docs/readme-dashboard/12-enterprise-workspace.svg" alt="ForgeOS Enterprise workspace dashboard illustration" width="1440" />
  <figcaption><strong>12. Enterprise workspace</strong> — Organization access, operational modules, governance and roadmap overview.</figcaption>
</figure>

## Product capabilities

### Enterprise identity and plant registry
- Password-based identity with bcrypt hashing, short-lived signed access JWTs and rotating HttpOnly refresh sessions.
- Organization membership, active-status checks, role-based permissions and tenant-scoped request context.
- Tenant-scoped plants, production lines, work cells and machine/asset records with criticality and lifecycle data.

### Production execution and scheduling
- Tenant-scoped production orders, SKU/routing data, work-cell and shift assignment, operation lifecycle and good/scrap reporting.
- Work-cell and asset reservations with overlap conflict checks, schedule lifecycle and revision history.
- Plant-local weekly shift windows with timezone-aware calendar administration and schedule-to-shift validation.
- Transactional reservation revalidation for production and maintenance scheduling, with MongoDB-backed concurrency regression coverage.

### Maintenance and workforce
- Preventive/corrective maintenance work orders, technician assignment, explicit downtime intervals and maintenance history.
- Maintenance-aware production scheduling with bidirectional conflict checks.
- Workforce profiles with eligible plants, normalized competency codes, active/inactive status and weekly planned-effort ceilings.
- Assignment validation for active profile, plant eligibility, required skills, overlapping windows and weekly capacity. Assignment, maintenance event and audit entry are committed in one MongoDB transaction.

### Quality, inventory and intelligence
- Versioned inspection plans, quality inspections, non-conformance records, disposition and corrective actions.
- Material masters and plant-level lots with transactional receipts, issues, adjustments and append-only movement history.
- Explainable production throughput, recorded downtime, quality yield and inspection trends. Full OEE remains incomplete until planned-time and ideal-cycle standards are available.

### Audit and integration governance
- Tenant-scoped hash-chained audit ledger, integrity verification and signed checkpoint export/verification.
- Transactional audit outbox, leased/retryable delivery worker contract and tenant-scoped outbox health snapshots.
- External audit provider activation is not automatic; credentials, provider configuration and operational monitoring must be supplied by the operator.

## Delivery status

| Milestone | Scope | Status |
| --- | --- | --- |
| 1 | Platform foundation, typed API, environment validation, health checks, Docker and CI | Merged |
| 2 | Enterprise identity, organizations, membership, RBAC and tenant isolation | Merged |
| 3 | Plant and asset registry | Merged |
| 4 | Production execution and output capture | Merged |
| 5 | Maintenance work orders and downtime tracking | Merged |
| 6 | Quality inspections, non-conformance and corrective actions | Merged |
| 7 | Operations intelligence and explainable metrics | Merged |
| 8 | Enterprise hardening and security regression coverage | Merged |
| 9 | Process lifecycle, health/readiness, structured logs and backup/restore helpers | Merged |
| 10 | Audit integrity, verification and performance foundations | Merged |
| 11 | Audit outbox and signed checkpoint export contract | Merged |
| 12 | Event governance and integration reliability visibility | Merged |
| 13 | Material inventory and lot traceability | Merged |
| 14 | Production planning and scheduling intelligence | Merged |
| 15 | Maintenance-aware production scheduling | Merged |
| 16 | Shift calendar and operating-window governance | Merged |
| 17 | Transactional reservation integrity and concurrency regression coverage | Merged |
| 18 | Workforce competency and capacity planning | Merged |

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Lucide React |
| Backend | Node.js 22+, Express 5, TypeScript |
| Database | MongoDB 7, Mongoose 8, replica-set transactions |
| Validation | Zod |
| Authentication | bcryptjs, JSON Web Tokens, HttpOnly refresh cookie |
| Testing | Node test runner, Vitest, Supertest where used, MongoDB-backed integration tests |
| Quality/tooling | ESLint, Prettier, TypeScript |
| Delivery | Docker, Docker Compose, GitHub Actions CI, CodeQL, Dependabot |

## Repository structure

```text
ForgeOS/
├── apps/
│   ├── api/                 # Express API, domain routes, models and services
│   └── web/                 # React + Vite browser workspace
├── docs/                    # Architecture, milestones, security and runbooks
├── scripts/                 # MongoDB backup and restore helpers
├── .github/workflows/       # CI and CodeQL
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── package.json             # npm workspaces and root scripts
```

## Local development

### Prerequisites
- Node.js **22 or newer**
- npm **10 or newer**
- Docker Engine and Docker Compose

### Start MongoDB and the API

```bash
git clone https://github.com/matiur25580/ForgeOS.git
cd ForgeOS
cp .env.example .env
```

Set `JWT_ACCESS_SECRET` in `.env` to a unique random value of at least 32 characters. Then start the MongoDB single-node replica set and API:

```bash
docker compose up --build
```

The Compose configuration exposes MongoDB and the API on loopback interfaces. Start the browser client in a second terminal:

```bash
npm install
npm run dev:web
```

For a host-run API, use a MongoDB replica set whose advertised member hostname is reachable from the host. MongoDB transactions require replica-set support; a standalone MongoDB server is not sufficient.

### Environment variables

| Variable | Purpose | Example/default |
| --- | --- | --- |
| `NODE_ENV` | Runtime environment | `development` |
| `API_PORT` | API listen port | `4000` |
| `API_PREFIX` | Versioned API prefix | `/api/v1` |
| `WEB_ORIGIN` | Allowed browser origin | `http://localhost:5173` |
| `MONGODB_URI` | MongoDB replica-set connection | Local `rs0` URI |
| `JWT_ACCESS_SECRET` | Access-token signing secret | Replace placeholder; use 32+ random characters |
| `LOG_LEVEL` | Structured log level | `info` |
| `SHUTDOWN_TIMEOUT_MS` | Graceful shutdown deadline | `10000` |
| `ACCESS_TOKEN_TTL` | Access-token lifetime | `15m` |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh-session lifetime | `30` |
| `BCRYPT_ROUNDS` | Password hashing cost | `12` |
| `AUDIT_CHECKPOINT_SIGNING_KEY` | Optional checkpoint signing key | Configure through a secret manager |
| `AUDIT_CHECKPOINT_KEY_ID` | Checkpoint key identifier | `forgeos-checkpoint-v1` |

Never commit real credentials or production secrets.

## API surface

The API is versioned under `/api/v1`. Implemented route groups include:

| Domain | Route group / examples |
| --- | --- |
| Health | `/health/live`, `/health/ready` |
| Identity | `/auth` |
| Organizations | `/organizations` |
| Plants and assets | `/plants`, `/assets` |
| Production | `/production-orders` and production operation routes |
| Maintenance | `/maintenance-work-orders` |
| Workforce | `/workforce` |
| Quality | `/quality` |
| Operations intelligence | `/operations-intelligence` |
| Materials and lots | `/materials`, `/inventory` |
| Scheduling | `/production-schedules`, `/shift-calendars` |
| Audit and integration | `/audit`, `/audit-integration` |

Consult the route modules in `apps/api/src/routes` and the domain documents below for request schemas and workflow semantics.

## Security and operational boundaries

- Tenant context comes from authenticated membership; client-provided organization IDs are not trusted as the authorization boundary.
- API input is validated, security middleware and rate limiting are enabled, and CORS is restricted to the configured browser origin.
- Readiness is separate from liveness and reports database connectivity; shutdown drains requests before closing MongoDB.
- Request logs omit query strings, bodies, cookies, authorization headers, IP addresses and raw error messages.
- Backup/restore scripts are operator-invoked local helpers. They are not a scheduled, encrypted off-site backup service.
- The repository does not provision production cloud infrastructure, TLS ingress, secret management, external log shipping, alerting or recovery drills.
- ForgeOS is an operations coordination application, **not** a safety-rated industrial control system. Do not connect it to operational technology without independent industrial cybersecurity and safety review.
- Workforce capacity is a planning ceiling, not timesheet/payroll evidence. Skills are organization-maintained labels, not externally verified certificates.

## Validation

The GitHub Actions CI workflow runs:

```bash
npm install
npm run typecheck
npm run build
npm run lint
npm run test
```

CI starts a MongoDB replica set before the integration test suite. CodeQL is configured separately. Passing CI does not establish production readiness, load capacity, an uptime SLA or a security certification.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Product requirements](docs/PRODUCT-REQUIREMENTS.md)
- [Identity and tenancy](docs/IDENTITY-AND-TENANCY.md)
- [Plant and asset registry](docs/PLANT-AND-ASSET-REGISTRY.md)
- [Production execution](docs/PRODUCTION-EXECUTION.md)
- [Maintenance operations](docs/MAINTENANCE-OPERATIONS.md)
- [Quality management](docs/QUALITY-MANAGEMENT.md)
- [Operations intelligence](docs/OPERATIONS-INTELLIGENCE.md)
- [Enterprise hardening](docs/ENTERPRISE-HARDENING.md)
- [Production readiness](docs/PRODUCTION-READINESS.md)
- [Audit integrity and performance](docs/AUDIT-INTEGRITY-PERFORMANCE.md)
- [Enterprise integrations and audit anchoring](docs/ENTERPRISE-INTEGRATIONS-AUDIT-ANCHORING.md)
- [Event governance and reliability](docs/EVENT-GOVERNANCE-RELIABILITY.md)
- [Material inventory and lot traceability](docs/MATERIAL-INVENTORY-TRACEABILITY.md)
- [Production planning and scheduling](docs/PRODUCTION-PLANNING-SCHEDULING.md)
- [Maintenance-aware scheduling](docs/MAINTENANCE-AWARE-SCHEDULING.md)
- [Shift calendars and operating windows](docs/SHIFT-CALENDAR-OPERATING-WINDOWS.md)
- [Transactional reservation integrity](docs/TRANSACTIONAL-RESERVATION-INTEGRITY.md)
- [Workforce competency and capacity planning](docs/WORKFORCE-CAPACITY-PLANNING.md)
- [Security policy](SECURITY.md)

## Contributing

Contributions should preserve tenant isolation, permission checks, validated state transitions, transaction boundaries and audit coupling. Add or update tests and the relevant domain documentation when changing operational workflows.

## License

No license file is currently included. Unless a license is added, the repository should be treated as having no explicit open-source reuse grant.
