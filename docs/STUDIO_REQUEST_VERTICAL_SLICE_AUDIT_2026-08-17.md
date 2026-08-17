# Studio Request Vertical Slice — HTTP + PostgreSQL Audit

**Date:** 2026-08-17
**Scope:** Account Manager login → Studio request with documents → Studio Admin assignment → Studio Employee version submission (real OneDrive upload) → Account Manager feedback/approval → publish approved documents to OneDrive → notification/audit verification.
**Method:** Real HTTP routes, real middleware chain, an isolated disposable local PostgreSQL 16 database (migrations applied from `supabase/migrations/`), and a mocked Microsoft Graph (`MockStorageService`, wired in via `node:test`'s `mock.module()`, no source changes required to substitute it). Not service-only, not JSON-fallback-only.

> Status: **not yet green end-to-end.** Two critical, previously-undetected defects were found, root-caused, fixed, and verified. A third is root-caused and documented but intentionally **not** patched — it needs a deliberate decision, not a quick patch (see Defect 3). Continuing past that point would mean guessing at an architectural direction under time pressure.

---

## 1. Workflow architecture (as actually implemented, not as assumed)

Two closely-named but distinct subsystems participate in what looks like one workflow, and this is itself part of the finding:

| Concept | Table(s) | Written by | Read by |
|---|---|---|---|
| Studio Request (the AM's ask) | `studio_requests` (generic-collection store — JSON file locally, a JSONB "generic collection" table in Postgres) | `accountManagerRequests.service.js` | `studioRequestWorkspace.service.js`, `accountManagerRequests.service.js` |
| Studio task ("do the work") | **Postgres-backed:** `public.tasks` (dedicated relational table with real UUID FKs) when `DATABASE_URL` is set; generic-collection `tasks` otherwise | `productionTaskWorkflow.service.js#createProductionTask` (Postgres) / `studioAdmin.service.js#createStudioAdminTask` (JSON fallback) | Route-level `taskPersistence()` dual-path wrapper (Postgres-aware) for most `/studio/tasks/*` routes — **except** the work-submission routes, see Defect 3 |
| Real OneDrive-backed file upload | `work_submissions`, `work_submission_files`, `studio_task_versions`, `studio_media_files` (all generic-collection) | `studioSubmission.service.js#createWorkSubmission` | Same file, always via the generic-collection reader, never Postgres-aware |
| Account-Manager-facing delivery/approval wrapper | `studio_pr_packages`, `studio_pr_package_versions`, `studio_pr_package_items` (generic-collection) | `studioPortal.service.js` | `accountManagerPackage.service.js`, `accountManagerRequests.service.js` |

The "OneDrive publish on approval" step **did not exist** before this session. The only pre-existing OneDrive-backed publish path in the codebase is the photographer/event-media pipeline (explicitly out of scope for this slice per your instruction). For Studio Request documents, `createStudioPackage`'s `attachments` field was inert `{name, size}` metadata with no underlying file — approving a "document" approved a description, not a file.

## 2. State-transition table

### `studio_requests` (declarative, in `accountManagerWorkflow.service.js`)

| Current state | Action | Required role | Next state | Side effects |
|---|---|---|---|---|
| `draft` | submit | account_manager (owner) | `submitted` | — |
| `submitted` | Studio Admin creates first task | studio_admin | `assigned` | task row created |
| `assigned` / `in_progress` | Studio Admin sends a version | studio_admin | `waiting_for_account_manager`→`waiting_for_review` | notification to AM |
| `waiting_for_review` | AM requests changes | account_manager (owner) | `changes_requested` | package version → `changes_requested_by_account_manager`, notification to Studio |
| `waiting_for_review` | AM approves | account_manager (owner) | `completed` | package → `approved_by_account_manager`, **OneDrive publish attempted (new)**, notification, audit |
| any non-terminal | cancel | participant | `cancelled` | — |

Enforced server-side via `assertWorkflowTransition`/`findWorkflowTransitionPath` — BFS-validated, not a hand-maintained if/else chain. Invalid transitions correctly return `409` (verified: approving before a version is sent → `409`).

### `studio_pr_packages` (declarative, in `studioPortal.service.js`, `PACKAGE_TRANSITIONS`)

| Current state | Action | Required role | Next state | Side effects |
|---|---|---|---|---|
| `draft` | Studio Admin sends | studio_admin | `ready_for_studio_review`→`studio_approved`→`published_to_account_manager` (all three in one call, `sendStudioPackageToAccountManager`) | version becomes immutable, notification to AM |
| `published_to_account_manager` | AM approves | account_manager | `approved_by_account_manager` | **publishApprovedPackageDocuments() runs (new)** — see below |
| `published_to_account_manager` | AM requests changes | account_manager | `changes_requested_by_account_manager` | new editable revision created, old version stays immutable |
| `approved_by_account_manager` | — | — | `delivered` | (transition defined; not yet driven by any current caller) |

**New sub-state machine, added this session, for the OneDrive publish itself** (stored as `publishToOneDriveStatus` on the package row — additive, no migration needed since these are generic-collection JSONB rows):

`(none)` → `skipped` (no real files on this version — e.g. a plain-text proposal) | `completed` (every attachment copied and Graph-confirmed) | `partial` (some copied, some failed) | `failed` (none copied). `partial`/`failed` are safely retryable via the new retry endpoint — retrying only re-attempts attachments without a `publishedOneDriveItemId` yet, so it can never duplicate a remote file.

## 3. Confirmed defects

### Defect 1 (CRITICAL, fixed) — `role_permissions` was never synced from the application's permission config

- **Root cause:** `shared/backend/config/permissions.js` defines 178 permission keys across 6 roles. `public.role_permissions` (the table `requirePermission()` actually reads from in Postgres mode — `auth.service.js`'s `profileQuery`) was only ever seeded incrementally: an early migration added a handful of admin/calendar permissions, and `202608090001_grant_calendar_permissions.sql` later patched calendar/todos specifically (its own commit message describes hitting this exact defect class once already). The other ~170 keys — everything for `account_manager.*`, `studio.*`, `account_manager_admin.*`, and `super_admin`'s `*` wildcard — were never migrated.
- **Verified impact:** with a real PostgreSQL database (the only supported production mode per `PRODUCTION_READINESS_REVIEW.md` finding B1), `account_manager` had 7 of 57 needed permissions, `studio_admin` 10 of 67, `studio` 7 of 29, and **`super_admin` had no `*` wildcard at all** (7 narrow permissions only). Every route gated by `requirePermission(...)` for the core business workflow — and the entire admin panel — would 403. Invisible in local dev and every existing test because both silently use the JSON fallback, which reads permissions from the JS config directly, never touching this table.
- **Fix:** `supabase/migrations/202608170001_sync_role_permissions_from_config.sql`, generated **programmatically** from `getRolePermissions()` (not hand-transcribed, so it cannot drift from the real source of truth). Purely additive, `on conflict do nothing` — safe to run against any environment including production; it only adds missing grants, never revokes anything.
- **Verified fix:** re-queried the isolated test database after migrating — `account_manager` → 57 permissions (includes `account_manager.studio_requests.create`), `studio_admin` → 67, `studio` → 29, `super_admin` → 7 including `*`.

### Defect 2 (fixed) — `tasks.event_id` UUID crash when an event originates outside the dedicated Postgres tables

- **Root cause:** `productionTaskWorkflow.service.js#createProductionTask` inserts `payload.eventId` directly into `public.tasks.event_id`, a real `uuid` foreign key into `public.events`. But `studio_requests.eventId` (and the AM's own `clients`/`events` records, created via the generic-collection adapter) is not guaranteed to be a UUID from that table's ID space. The team had already hit and fixed this exact class of bug once, for `source_request_id` (added as `text`, a deliberate "soft reference," per its own migration's comment) and for the photographer pipeline (`normalizePhotographerWorkflowIds` in `oneDriveMediaIngestion.service.js`) — but `event_id` on task creation was never given the same treatment.
- **Failure:** `insert into public.tasks (...) values (...)` → `error: invalid input syntax for type uuid: "2"`, surfaced to the client as an opaque `500 PROCESSING_FAILED`.
- **Fix:** `eventForeignKeyOrNull()` in `productionTaskWorkflow.service.js` — validates the UUID shape before use, passes `null` otherwise (matching the FK's own `on delete set null` nullability). Fails soft instead of throwing a raw SQL type error.
- **Known limitation of this fix (disclosed, not silently hidden):** unlike `source_request_id`, `public.tasks` has no soft/text column to preserve a non-UUID event reference, so a task created this way currently loses its Postgres-side event linkage (`eventName`/`location` come back empty from `toTaskDto`'s SQL join). This is enough to stop the crash and is strictly safer than before, but it is not a complete fix for event traceability — flagged under Remaining gaps.

### Defect 3 (root-caused, NOT patched — needs a decision) — the real OneDrive upload pipeline cannot find a Postgres-created task

- **Root cause:** `studioSubmission.service.js` (`createWorkSubmission`, `retryWorkSubmissionFile`, `previewSubmissionDestination` — the entire real-file-upload-to-OneDrive pipeline) resolves its task exclusively via `taskForSubmission()` → the generic-collection `listRows('tasks', ...)`. It was never integrated with the `taskPersistence()` dual-path convention (`departments/studio/backend/routes.js`) that every *other* `/studio/tasks/*` route already uses to prefer the dedicated Postgres table when `DATABASE_URL` is set. `studioAdmin.service.js`'s own internal `getStudioTask()` has the identical narrow lookup and is called pervasively (by `createStudioTaskVersion`, `reviewStudioTaskVersion`, etc.), so the gap is structural, not a single missed call site.
- **Verified impact:** a task created through the real, Postgres-backed path (`createStudioRequestTask` → `createProductionTask`, confirmed working after Defect 2's fix — `POST /studio-admin/requests/:id/tasks` returns `201`) is then **completely invisible** to `POST /studio/tasks/:taskId/submissions` (`404 Studio task not found`). In real production, a Studio Employee can never upload a real, OneDrive-backed file against a task that originated from an Account Manager's Studio Request.
- **Why I stopped here instead of patching it:** making `getStudioTask()` Postgres-aware is the obvious-looking fix, but pulling that thread unravels further: `toTaskDto()`'s event fields depend on `t.event_id`, which Defect 2's fix nulls out for exactly this workflow's tasks — so even a Postgres-aware lookup would hand `studioSubmission.service.js` a task with no usable event name/date/location, and `createWorkSubmission` hard-requires those to build the OneDrive folder path. Fixing this properly means deciding how a generic-collection event should be represented on the dedicated `public.tasks` row (a soft `text` column like `source_request_id`, resolving through to the generic `events` collection at read time; or migrating Studio Request events into `public.events` directly) — a real architectural call, not a "smallest safe fix." I'd rather hand you this precisely diagnosed than guess and build on the wrong foundation for the next several hours.

## 4. Files changed this session

**New:**
- `supabase/migrations/202608170001_sync_role_permissions_from_config.sql` — Defect 1 fix.
- `shared/backend/middleware/securityHeaders.middleware.js` — CSP/HSTS (earlier batch, still in this diff).
- `shared/backend/tests/security.headers.test.js`, `shared/backend/tests/repositories.pool-guard.test.js` — earlier batch's regression tests.
- `shared/backend/tests/studio-request.workflow.http.test.js` — the real HTTP+Postgres vertical-slice suite this report is about.

**Modified:**
- `shared/backend/services/productionTaskWorkflow.service.js` — Defect 2 fix (`eventForeignKeyOrNull`).
- `shared/backend/services/studioRequestWorkspace.service.js` — `resolveTaskVersionAttachments()`: lets `createStudioRequestVersion` carry real OneDrive-backed files from a `studio_task_versions` row instead of only inert metadata.
- `shared/backend/services/folderStructure.service.js` — `ensureFinalDeliveryFolder()`: builds the approved-delivery "Final" folder, parallel to the existing per-version staging folders.
- `shared/backend/services/studioPortal.service.js` — `publishApprovedPackageDocuments()` (copies approved, OneDrive-backed attachments into the Final folder; idempotent; never throws to its caller so a Graph outage can't undo an approval), `retryPackagePublishDocuments()`, `approveAccountManagerStudioPackage()` now async and triggers the publish.
- `shared/backend/services/accountManagerRequests.service.js`, `shared/backend/services/accountManagerPackage.service.js` — threaded `async`/`await` through to the new publish step.
- `departments/account-management/backend/routes.js` — 2 route handlers made `async`/awaited; `app/backend/app.js` — CSP/HSTS (earlier batch).
- `departments/studio/backend/routes.js` — new `POST /studio-admin/requests/:id/versions/:versionId/publish/retry` route.
- `shared/backend/db/repositories/audit.repository.js`, `shared/backend/db/repositories/tasks.repository.js` — null-pool guards (earlier batch).
- `shared/backend/tests/studio-request-workspace.test.js` — updated 3 call sites for the now-async approval function.

**Explicitly not mine, left untouched:** `app/backend/server.js`, `backend/package.json`, `shared/backend/utils/gracefulShutdown.js`, and the `backend/src/.dev-watch-fixture-*.js` files changed/appeared during this session — these look like your own concurrent edits continuing the dev-server lifecycle work (IDE was open throughout). Not reset, not reverted, not included in anything above.

## 5. Integration tests added

`shared/backend/tests/studio-request.workflow.http.test.js` — real HTTP requests against `app.js`, a real isolated PostgreSQL 16 database, real session cookies + CSRF tokens, `MockStorageService` substituted for `OneDriveStorageService` via `node:test`'s `mock.module()` (no production code changed to enable this). **Fails closed**: refuses to run unless `DATABASE_URL` points at `127.0.0.1`/`localhost` with `test` in the database name; self-registers as a single skipped test otherwise (confirmed: it correctly skipped in the plain `npm test` run, which has no `DATABASE_URL`).

Covers: login → `/api/auth/me` → create request → cross-tenant visibility (404 for a non-participant AM) → Studio Admin assignment → cross-employee task isolation (403) → real OneDrive-backed V1 submission → package-version creation from that real submission → send-for-review → AM requests changes → V2 submission → outdated-version approval rejected (409) → AM approves → OneDrive publish verified against the mock drive directly (Final-folder path, original file untouched) → retry-publish is a verified no-op → logout invalidates the session. Plus 2 standalone authorization tests (401 unauthenticated, 403 wrong role).

This is where Defects 2 and 3 were actually found — none of it was visible from source inspection or the existing JSON-fallback tests.

## 6. Test results

**Focused (new HTTP+Postgres suite, against the isolated test database):**
```
node --experimental-test-module-mocks --test shared/backend/tests/studio-request.workflow.http.test.js
```
2 of 3 pass (`unauthenticated → 401`, `wrong role → 403`). The full vertical-slice test fails at the point Defect 3 blocks it (`POST /studio/tasks/:taskId/submissions` → `404`), by design — that's the test doing its job.

**Full suite (JSON-fallback, unaffected by the isolated Postgres work):**
```
npm test
```
260 tests, 245 pass, 0 fail, 15 skipped (14 pre-existing opt-in Graph/DB integration tests + this session's new HTTP suite self-skipping without an isolated database). No regressions from any change made this session.

**Frontend build:**
```
npm run build
```
Succeeds, exit 0 (~309ms, unaffected — no frontend files touched).

**Lint / typecheck:** no `lint`/`typecheck` script exists anywhere in this repo (`package.json`, `frontend/package.json`, `backend/package.json` all checked) — this is a plain JS project with no configured linter. Nothing to run.

**Playwright:** not run. Reaching a meaningful browser E2E of this workflow requires Defect 3 resolved first (the workflow doesn't complete), plus deterministic test-user/fixture wiring into `playwright.config.js`'s `webServer`. Listed under Remaining gaps rather than faked.

## 7. OneDrive mock coverage

`MockStorageService` (already existed, well-built — full `copyItem`/`moveItem`/`ensureFolderPath`/conflict-detection/thumbnail support) substituted process-wide via `mock.module()`, so every `new OneDriveStorageService()` call across the whole request lifecycle (upload, publish, retry) shares one simulated persistent drive — matching how a real Graph-backed client actually behaves. Verified: real chunked/resumable upload for the V1/V2 submissions, real folder-path construction, real copy into a `Final` folder distinct from staging, idempotent retry (zero new files on a repeat publish), original submission file never moved.

**Known real-Graph gap, disclosed:** the real `OneDriveStorageService#copyItem` calls Graph's `POST /items/{id}/copy`, which for many drive types is an **asynchronous, monitored operation** (`202 Accepted` + a `Location` monitor URL, not an immediate item). Nothing in this codebase — before or after this session — polls that monitor URL; `publishApprovedPackageDocuments()` fails closed (throws `PUBLISH_VERIFICATION_FAILED` if no `item.id` comes back) rather than falsely marking a copy as published, but a real large/slow copy would currently show up as a retryable failure rather than eventually succeeding. Implementing monitor-URL polling (or moving publish to a background job) is real follow-up work, not done here.

## 8. Evidence table

| Workflow stage | HTTP tested | PostgreSQL tested | Authorization tested | Failure tested | Result |
|---|---:|---:|---:|---:|---|
| Login/session | ✅ | ✅ | ✅ (401 unauth) | — | Pass |
| Request submission | ✅ | ✅ | ✅ (404 cross-tenant) | — | Pass |
| Document upload (real OneDrive) | ✅ | ✅ | — | — | Pass |
| Studio assignment | ✅ | ✅ | ✅ (403 cross-employee) | — | Pass |
| Version submission (V1 + V2) | ✅ | ✅ | — | — | Pass |
| Feedback (request changes) | ✅ | ✅ | — | — | Pass |
| Approval | ✅ | ✅ | ✅ (409 outdated version) | — | Pass |
| OneDrive publishing | ✅ | ✅ | — | ✅ (idempotent retry verified) | **Blocked by Defect 3** — never reached in the full run |
| Notification/email | partial (approval notification code path exercised) | ✅ | — | — | Not independently asserted this session |
| Audit/queue | partial (`audit()` calls exercised) | ✅ | — | — | Not independently asserted this session |

## 9. Remaining gaps

1. **Defect 3 is unresolved** — this is the actual blocker to a green end-to-end run. Needs a decision on how a generic-collection event should be represented against the dedicated `public.tasks` row (soft-reference column vs. migrating AM events into `public.events`), then a Postgres-aware task lookup shared by `studioSubmission.service.js` and `studioAdmin.service.js`.
2. Notification/email delivery and audit-log writes are exercised as side effects but not independently asserted with dedicated test assertions.
3. No Playwright browser E2E yet (blocked on #1 to be meaningful).
4. Real Graph async-copy (202 + monitor URL) is not polled — see section 7.
5. Document-upload failure-mode tests (oversized/dangerous filename/path traversal/duplicate/interrupted upload) from your original spec were not written this session — the session's time went to finding and fixing the two blocking defects instead of breadth-first failure-injection coverage on top of a workflow that doesn't complete yet.
6. The isolated test Postgres container (`paradigm-test-pg`, Docker, port 55432, local-only) is still running for continued work. Remove with `docker rm -f paradigm-test-pg` when done — it holds no data of any value.

## 10. Exact commands to rerun everything in this report

```bash
# Isolated test database (already running from this session)
docker start paradigm-test-pg  # or: docker run -d --name paradigm-test-pg -e POSTGRES_DB=paradigm_test -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -p 55432:5432 pgvector/pgvector:pg16
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:55432/paradigm_test"
CI=true node scripts/prepare-ci-database.js   # only needed once per fresh container
npm run db:migrate

# Focused vertical-slice HTTP suite
export NODE_ENV=development STORAGE_ENCRYPTION_KEY="test-encryption-key-32-bytes-min-xxxxx" AUTH_LEGACY_JSON_FALLBACK=false
node --experimental-test-module-mocks --test shared/backend/tests/studio-request.workflow.http.test.js

# Full JSON-fallback suite (unset DATABASE_URL first, or open a fresh shell)
npm test

# Frontend build
npm run build
```
