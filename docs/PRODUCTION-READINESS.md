# Milestone 9 — Production readiness and reliability

## Implemented controls

### Process lifecycle
- API startup connects to MongoDB before accepting traffic.
- SIGTERM and SIGINT begin draining: readiness changes to HTTP 503 before the listener closes.
- Existing HTTP connections are allowed to finish for the configured `SHUTDOWN_TIMEOUT_MS`; remaining connections are closed after the deadline.
- MongoDB disconnect is awaited before process exit. Shutdown outcome and failure class are logged.
- Uncaught exceptions and unhandled rejections are logged by error type and trigger shutdown. The process exits with a failure code.

### Operational telemetry
- API request completion logs are structured JSON with timestamp, service, level, request ID, HTTP method, route template, status and duration.
- Query strings, request bodies, cookies, authorization headers, IP addresses and raw error messages are deliberately excluded from request logs.
- Log level is controlled by `LOG_LEVEL`; startup, shutdown and process failure events use the same JSON format.

### Health and container behavior
- `/api/v1/health/live` indicates that the process can serve requests and stays live during drain.
- `/api/v1/health/ready` returns 503 if MongoDB is disconnected or shutdown has begun.
- Docker Compose has an API readiness healthcheck, MongoDB healthcheck, startup grace periods and a stop grace period.
- Development compose ports bind to loopback only; they are not intended as a production ingress configuration.
- The runtime image runs as the unprivileged Node `node` user. `.dockerignore` excludes environment files, Git metadata, local dependencies, build outputs and backups.

### Backup and restore helpers
- `scripts/backup-mongodb.sh` creates a compressed archive with restrictive local file permissions.
- `scripts/restore-mongodb.sh` refuses to run unless `CONFIRM_RESTORE=YES` is explicitly set and requires an archive path.
- Restore uses `mongorestore --drop`; it is destructive for matching collections. Test on an isolated environment first.

## Local validation

```bash
cp .env.example .env
# Replace JWT_ACCESS_SECRET with a unique random secret.
docker compose up --build -d
curl -i http://127.0.0.1:4000/api/v1/health/live
curl -i http://127.0.0.1:4000/api/v1/health/ready
npm test
```

Create a local backup:

```bash
bash scripts/backup-mongodb.sh
```

Restore a backup only against a verified target:

```bash
CONFIRM_RESTORE=YES bash scripts/restore-mongodb.sh ./backups/forgeos-YYYYMMDDTHHMMSSZ.archive.gz
```

After restore, verify collection counts, unique indexes, tenant boundaries, representative reads, and both health endpoints before directing traffic to the instance.

## Production deployment checklist — not automatically provisioned here

1. Terminate TLS at a managed ingress/reverse proxy; do not expose MongoDB publicly.
2. Remove direct host port publishing from Compose and restrict the API to a private network behind ingress.
3. Inject JWT/database credentials from a managed secret store; rotate any credentials that may have appeared in local development.
4. Configure MongoDB authentication, least-privilege users, encrypted storage, network allow-lists and a supported replica-set topology.
5. Store backups off-host with encryption, retention, access controls and immutable copies. The included scripts create local archives only.
6. Schedule backups and perform regular restore drills with documented recovery point and recovery time objectives.
7. Export JSON logs to centralized retention, add alerting for 5xx rates, readiness failures, latency, database pool saturation, disk pressure and backup failures.
8. Run tenant-isolation, concurrency, load and failure-injection tests against a production-like MongoDB deployment.
9. Review CodeQL and Dependabot alerts, and remediate outstanding npm audit findings before production release.
10. Complete an independent industrial cybersecurity and safety review before any OT/PLC/SCADA connection.

## Explicit limitations

- This milestone adds lifecycle behavior and operational foundations; it does not deploy ForgeOS or provision cloud infrastructure.
- The backup scripts are operator-invoked and local. They are not a scheduled, off-site, encrypted backup service.
- No measured RPO/RTO, uptime SLA, load capacity, disaster-recovery certification or security certification is claimed.
- Request logs are structured but no external log shipper, metrics backend, tracing collector or alert rules are provisioned.
- MongoDB-backed cross-tenant/concurrency integration coverage and full transactional audit/event coupling remain separate engineering gates.
- ForgeOS is an operations coordination application, not a safety-rated industrial control system.
