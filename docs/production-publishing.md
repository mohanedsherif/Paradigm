# Paradigm KMS staged publishing guide

Paradigm is published as one web service: Express serves both `/api/*` and the
compiled React application in `frontend/dist`. Production business data is
PostgreSQL-only. Microsoft Graph stores media binaries; PostgreSQL stores media
metadata and workflow state. Automation, media, and CLIP processes are separate
private services.

This is a gated release procedure. A staging deployment is not permission to
open the production domain. Do not enable the public production domain until
every gate in section 10 is recorded as passing.

## 1. Deployment topology

```text
Browser -> HTTPS web service -> Express + frontend/dist
                             -> PostgreSQL/pgvector
                             -> Microsoft Graph/OneDrive

Private automation worker -> PostgreSQL + mail provider
Private media worker      -> PostgreSQL + Graph + private CLIP API
Private CLIP API          -> OpenCLIP model
```

The web service uses the root `railway.json`. Worker configurations live under
`infrastructure/railway/`; the CLIP configuration lives under
`AI_models/embedding-service/`. Never assign public domains to workers. Do not
configure `PARADIGM_DATABASE_FILE` or a JSON database volume in production.

**Do not enable horizontal scaling / multiple replicas on the web service (or
either worker) yet.** `shared/backend/services/postgresRows.service.js` loads
its "generic collection" tables (notifications, tickets, tasks, storage
events, etc.) into an in-memory cache once at process boot and never re-syncs
across processes — a second replica (or the overlap window during a normal
rolling deploy) can silently diverge from or clobber the first instance's
writes. Keep Railway's replica count at 1 for the web service and each worker
until that cache is re-architected to read/write through Postgres directly.
See `PRODUCTION_READINESS_REVIEW.md`, finding B2, for the full writeup.

## 2. Required isolation

Create a persistent Railway `staging` environment isolated from `production`.
Staging must have its own PostgreSQL database, Supabase keys when applicable,
Microsoft test drive/root, encryption and session secrets, CLIP API key, test
accounts, non-production data, and monitoring notification destination.

Do not copy production credentials or connect staging to the production
database. Keep production autodeploy disabled until release approval. Protect
the staging URL with platform access controls and never point public production
DNS at staging.

## 3. Required web-service variables

Store values in Railway variables, never in Git.

```dotenv
NODE_ENV=production
HOST=0.0.0.0
# Railway supplies PORT.
DATABASE_URL=postgresql://...
FRONTEND_URL=https://staging-host.example
PUBLIC_API_URL=https://staging-host.example

SUPABASE_URL=https://...
SUPABASE_PUBLISHABLE_KEY=...
SUPABASE_SECRET_KEY=...
SUPABASE_JWKS_URL=...

STORAGE_ENCRYPTION_KEY=...
AUTH_COOKIE_SECURE=true
AUTH_COOKIE_SAME_SITE=lax
AUTH_SESSION_TTL_MS=28800000
AUTH_REMEMBER_SESSION_TTL_MS=2592000000
AUTH_LOGIN_MAX_ATTEMPTS=5
AUTH_LOGIN_WINDOW_MS=900000
AUTH_LOGIN_BLOCK_MS=900000
JSON_BODY_LIMIT=20mb
```

Use one same-origin URL for the web application and API. Microsoft Graph
variables are documented in `docs/onedrive/ENTRA_SETUP.md`. Staging write tests
must target only the isolated staging drive/root.

## 4. Pre-release validation

From a clean checkout of the candidate commit:

```bash
npm ci
npm audit --audit-level=high
npm run test:i18n
npm run build
npm test
npm run db:migrate
RUN_DATABASE_INTEGRATION_TESTS=true npm test
```

Run live integrations only with staging credentials:

```bash
RUN_AI_INTEGRATION_TESTS=true \
  node --test shared/backend/tests/media-ai.embedding.integration.test.js
RUN_MICROSOFT_GRAPH_INTEGRATION_TESTS=true \
  npm run test:storage:integration
```

No required suite may be skipped or failing in the release record.

## 5. Backup before deployment

Record the candidate commit and current staging deployment ID. Create and
validate a custom PostgreSQL dump before migrations:

```bash
PARADIGM_BACKUP_DIR=/secure/backups/staging npm run db:backup
pg_restore --list /secure/backups/staging/paradigm_<timestamp>.dump >/dev/null
```

Store backups encrypted outside the application service and apply retention.
Enable Railway scheduled backups as a second recovery layer and enable
point-in-time recovery for production when available.

A backup is not verified merely because `pg_dump` succeeds. Restore it into a
disposable PostgreSQL instance, compare migration versions and critical table
counts, run `/api/ready`, then remove only the disposable restore target.

## 6. Deploy only to staging

The root Railway configuration builds the frontend, runs migrations as a
pre-deploy command, starts the web service, and gates activation on `/api/ready`.
Deploy the exact reviewed candidate commit:

```bash
railway up --environment staging --service web --ci
railway deployment list --environment staging --service web --json
railway logs --environment staging --service web
```

Deploy private workers from their service configurations and confirm none has a
public domain. Never deploy an uncommitted worktree or an archive containing
`.env`, local data, test output, or backup files.

```bash
curl --fail https://staging-host.example/api/health
curl --fail https://staging-host.example/api/ready
```

`/api/health` proves the process is running; `/api/ready` proves PostgreSQL is
reachable. Railway deployment health checks do not provide continuous
monitoring after activation.

## 7. Role-based staging acceptance

Run production-mode automation, then use dedicated staging accounts:

```bash
NODE_ENV=production npm run test:production-workflows
npm run test:browser:production
```

| Role | Required acceptance evidence |
|---|---|
| Studio Employee | Assigned events/tasks only; conversation and submission; no approval/admin access. |
| Studio Admin | Intake, assignment, internal messages, review/approval, announcements, and upload monitoring. |
| Manager | Department/task/report scope only; no storage or system administration. |
| Account Manager | Assigned clients/events only; requests, packages, proposals, feedback; no Studio-private content. |
| Account Manager Admin | Team assignment, monitoring, reports, and scoped supervision; no system storage configuration. |
| Super Admin | Users, roles, permissions, security, integrations, logs, and protected destructive actions. |

For every role verify login/logout, invalid and expired sessions, direct URL
denials, English/Arabic RTL, themes, notification deep links, and another user's
inaccessible record. Record actor, time, commit, workflow, expected result,
actual result, and evidence.

Exercise one isolated media workflow from event creation through photographer
upload, processing, review, immutable package publishing, and change request.
Confirm the photographer original remains preserved, then remove the fixture
through the supported staging workflow.

## 8. Rollback rehearsal

Before production release, rehearse both rollback types in staging:

1. Record the healthy deployment ID and database migration version.
2. Deploy the candidate and run readiness plus role checks.
3. Redeploy the recorded previous application deployment.
4. Confirm readiness, login, and one workflow per role.
5. Restore the pre-deploy dump into a new disposable database.
6. Point a temporary staging web instance at the restored database.
7. Repeat readiness and representative role checks.
8. Switch staging back only after verification.

Never restore over the only database during a rehearsal. Code rollback does not
reverse migrations or writes. Prefer forward fixes for additive migrations; use
data restore only for verified corruption or a rehearsed incompatibility.

## 9. Monitoring gate

Configure continuous external checks for:

- `/api/health` and `/api/ready`;
- HTTP 5xx rate, latency, crashes, restarts, and deployment failures;
- PostgreSQL connections, capacity, and query failures;
- authentication failures and rate limiting;
- Graph throttling, authentication, and upload failures;
- automation/media-worker heartbeat, queue depth, retries, and dead jobs;
- CLIP health, inference failures, and stale embeddings;
- backup age and the last successful restore rehearsal.

Alerts must reach an owned on-call destination. Observe staging through a full
scheduled-worker interval and trigger a synthetic alert to prove both failure
and recovery notification delivery.

## 10. Public production-domain gate

Open the public production domain only when the release record contains:

- reviewed candidate commit and green CI;
- clean build, translations, audit, and all required tests;
- successful isolated staging deployment;
- six-role acceptance sign-off;
- verified current backup and disposable restore;
- successful application and data rollback rehearsal;
- continuous monitors and a received synthetic alert;
- two-person production-variable review;
- production migration plan and previous deployment ID;
- an incident owner and rollback decision maker for the release window.

Deploy the same commit to production, take a fresh backup, wait for
`/api/ready`, and repeat critical checks on the private Railway domain. Only
then attach/enable the custom domain or change DNS. Use a short DNS TTL, monitor
continuously, and keep the previous deployment and backup available. If any gate
fails, keep the public domain closed.

## 11. Production rollback

On readiness failure, elevated errors, authorization leakage, corrupt writes,
or worker backlog:

1. disable public traffic or enter maintenance mode;
2. stop workers when they could continue incompatible writes;
3. redeploy the recorded previous application deployment;
4. restore data only through the rehearsed restore/cutover procedure;
5. verify readiness and representative role access before reopening;
6. preserve logs and deployment evidence for incident review.

Never delete PostgreSQL, its volume, backups, Graph content, or the previous
deployment as part of rollback.
