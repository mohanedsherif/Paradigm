# Paradigm KMS production-readiness audit

Audit date: 2026-07-29  
Environment: local frontend `http://localhost:5173`, backend `http://localhost:3001`, configured PostgreSQL and Microsoft Graph integrations  
Decision: **BLOCKED — NOT READY FOR PRODUCTION**  
Estimated readiness: **48%**

## Executive result

Authentication, database connectivity, RBAC, the production frontend build, the Studio Admin browser shell, and read-only Microsoft Graph access work. The requested Studio Admin announcement and upload pages render and their development APIs respond.

Production cannot be approved because four core role portals still depend on the JSON persistence service, which deliberately fails under `NODE_ENV=production`. The configured CLIP service returns 404, so every tested “semantic” query silently becomes keyword search. Studio task chat and image classification are not implemented as end-to-end production features. Background workers are not deployed as an operational pipeline.

No test data was intentionally uploaded, moved, renamed, or deleted in the shared OneDrive. Those destructive integration scenarios remain blocked pending an isolated test drive/folder.

## Counts

| Measure | Result |
|---|---:|
| Static API endpoints inventoried | 311 |
| PostgreSQL public tables | 35 |
| Applied migrations | 6 |
| PostgreSQL media rows | 6 |
| Distinct media embeddings | 6 |
| Automated test cases | 103 |
| Automated passed | 102 |
| Automated failed | 0 |
| Automated blocked/skipped | 1 |
| Counted live/runtime assertions | 88 |
| Runtime passed | 66 |
| Runtime failed | 22 |
| Total counted assertions | 191 |
| Total passed | 168 |
| Total failed | 22 |
| Total blocked/skipped | 1 |

The 22 runtime failures include four production portal checks, twelve required semantic-search queries, the CLIP embedding request, inactive/incomplete worker checks, storage sync readiness, and gallery download availability. Repeated semantic queries are counted separately because the master test required each phrase.

## Required feature matrix

| Feature | Frontend | Backend | Database | Integration | E2E | Final status |
|---|---|---|---|---|---|---|
| Authentication | Pass | Pass | Pass | Pass | Pass | **PASS** |
| RBAC | Pass | Pass | Pass | Pass | Pass | **PASS** |
| Tasks | Pass in dev | Partial | Partial | Partial | Partial | **PARTIAL** |
| Task Chat | Partial | Partial | Schema only for Studio tasks | Partial | Not run | **NOT IMPLEMENTED for core Studio task chat** |
| Notifications | Pass in dev | Partial | Mixed PostgreSQL/JSON | Partial | Automated pass | **PARTIAL** |
| Completed Tasks | Pass in dev | Partial | Mixed | Partial | Browser pass | **PARTIAL** |
| Clients / Events | Pass in dev | Partial | Partial | Partial | Calendar pass after fix | **PARTIAL** |
| Media | Pass | Partial | Pass for media metadata/embeddings | Partial | Browser pass | **PARTIAL** |
| OneDrive | Pass | Pass for reads | Sync state incomplete | Read connection pass | Write lifecycle blocked | **PARTIAL** |
| Gallery | Pass | Partial | Partial | Read/thumbnail pass | Browser pass | **PARTIAL** |
| Classification | Placeholder state only | No classifier pipeline | No prediction lifecycle | Missing | Missing | **NOT IMPLEMENTED** |
| Embeddings | Status UI/data exists | Worker exists | pgvector/HNSW pass | CLIP broken | Query failed | **PARTIAL / BROKEN LIVE** |
| Semantic Search | UI responds | Falls back to keywords | Vectors exist | CLIP 404 | 12/12 required phrases failed semantic mode | **FAIL** |
| Upload | Pass in dev | Pass in dev | Mixed | Real write test blocked | Browser activity pass | **PARTIAL** |
| Localization | RTL toggle pass | N/A | Preferences pass | Key parity pass | Visible English remains in Arabic | **PARTIAL** |
| Dark Mode | Pass | N/A | Preference persistence pass | Pass | Browser pass | **PASS** |
| Security | Pass | Strong auth/RBAC | Session persistence pass | Partial headers | Probes pass | **PARTIAL** |
| Audit Logs | Pass in dev | Partial | Mixed PostgreSQL/JSON | Partial | Activity visible | **PARTIAL** |

“Partial” is not treated as production-ready.

## Dashboard and requested-page verification

All six development dashboard APIs returned 200:

- Admin
- Studio
- Studio Admin
- Manager
- Account Manager
- Account Manager Admin

In an isolated backend started with `NODE_ENV=production`:

- Admin dashboard: 200
- Manager dashboard: 200
- Studio dashboard: 503 `LEGACY_JSON_DISABLED`
- Studio Admin dashboard: 503 `LEGACY_JSON_DISABLED`
- Account Manager dashboard: 503 `LEGACY_JSON_DISABLED`
- Account Manager Admin dashboard: 503 `LEGACY_JSON_DISABLED`
- Studio Admin tasks, uploads, and announcements: 503

The browser smoke test authenticated through the real React login form and visited all 13 Studio Admin navigation routes:

`dashboard`, `progress`, `calendar`, `events`, `tasks`, `team`, `assign`, `media`, `reviews`, `publications`, `announcements`, `uploads`, and `activity`.

All 13 rendered after the calendar fix. The media page exposes search, gallery/compact views, category filtering, and result cards. The announcements page exposes creation and history. The uploads page exposes queue summaries and upload batches. Logout invalidated the session and returned to login.

The only final browser HTTP-console error was the expected initial `/api/auth/me` 401 on the logged-out login page. No unresolved 500 was observed in the final browser run.

## Architecture and connectivity map

| Connection | Status | Evidence |
|---|---|---|
| Browser → React/Vite | Connected | Production build and headless browser pass |
| React → Express API | Connected | Authenticated dashboard/page traffic passes |
| API → authentication/RBAC | Connected | Session and role tests pass |
| API → PostgreSQL | Partial | Auth, sessions, calendar, admin and media work; core portals retain JSON dependencies |
| API → legacy JSON | Development-only | Production intentionally throws `LEGACY_JSON_DISABLED` |
| API → Microsoft Graph | Connected for reads | Client-credentials connection, drive/root, search and thumbnail pass |
| Graph → upload/move/delete | Unverified | Shared-data mutation was not authorized in an isolated target |
| Graph → classification | Missing | No model or persisted prediction pipeline found |
| Graph → embedding worker | Broken operationally | Worker is not active and CLIP endpoint is unavailable |
| CLIP → pgvector query | Broken | Text embedding request returns 404 |
| pgvector → semantic gallery | Partial | Six vectors and HNSW index exist, but queries use keyword fallback |
| Automation queue → handlers | Incomplete | Worker can boot after fix, but no handlers are registered |

## Database audit

- `/api/health` reports healthy; `/api/ready` reports ready with the database connected.
- Six known migrations are applied.
- PostgreSQL extensions include `vector 0.8.2` and `pgcrypto`.
- All 35 public tables have primary keys; the schema exposes 73 foreign keys, 19 unique constraints, 233 checks, and 96 indexes.
- Foreign-key delete rules include `CASCADE`, `SET NULL`, `RESTRICT`, and `NO ACTION`.
- No database triggers were found.
- Media embeddings have a unique constraint on `(media_id, embedding_space, source)` and an HNSW cosine index.
- Six media records map to six distinct embeddings; no duplicate media embedding keys were found.
- Existing embedding records report completed status, but that does not prove the current external embedding service works.
- `automation_jobs` and sync-state tables were empty at audit start. The automation worker inserted a heartbeat only when manually exercised after its bootstrap fix.
- Several requested business domains are still represented in legacy JSON rather than normalized PostgreSQL tables. This is the principal persistence blocker.

## Authentication, authorization, and session evidence

Passed:

- Valid login and authenticated `/auth/me`
- Invalid password and invalid identifier return the same 401 response
- Missing login fields return 400
- Missing session returns 401
- Two concurrent sessions remain independently valid
- Logout invalidates only the selected session
- Refresh succeeds for the remaining session
- A deliberately expired isolated QA session is rejected
- A session survives an isolated backend restart
- Wrong-role API access returns 403
- Studio employee cannot access Studio Admin task routes
- Account Manager cannot access the restricted media workspace
- SQL-injection-shaped login input is rejected
- Invalid calendar ranges and invalid preview access are rejected

Not fully verified:

- Disabled-account login with a known isolated test password
- Distributed rate limiting and two-factor challenges. These controls are process-memory backed and reset on restart or diverge across multiple backend instances.

Observed headers include `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, a permissions policy, secure cookies, and an origin allowlist. CSP and HSTS were not observed in the local response set.

## OneDrive, upload, media, and semantic evidence

Passed:

- Real client-credentials connection
- Business drive and configured root resolution
- Storage inspect and validation commands
- Read-only People-category search
- Thumbnail URL fetched as `image/jpeg`
- Studio Admin media search and gallery/compact browser rendering
- Upload activity API and role restriction
- Upload queue/activity browser rendering

Failed or incomplete:

- Search results did not expose a usable direct download URL.
- The YAML storage taxonomy contains 15 categories and omits `Footer & Stage Mask`, while application event categories contain 16.
- Real upload, move, rename, delete, and reconciliation tests were not performed against shared production-like data.
- The configured CLIP URL returns 404 for the embedding request and probed service routes.
- All 12 required semantic phrases returned `searchMode: onedrive_keyword_fallback`, `modelName: OneDrive`, and `modelVersion: keyword fallback`; therefore none passed the semantic requirement.
- Semantic latency was approximately 1.4–2.7 seconds despite returning fallback results.
- No implemented image classification model, confidence result, or persisted predicted-category workflow was found.

## Performance observations

These are single-request local observations, not capacity guarantees:

| Operation | Observed latency |
|---|---:|
| Login | 355–664 ms |
| Dashboard | 213 ms |
| Task list | 198 ms |
| Task detail | 206 ms |
| Notifications | 91 ms |
| OneDrive gallery | 1,220 ms |
| Calendar | 328 ms |
| Upload activity | 226 ms |
| “Semantic” fallback search | 1,400–2,700 ms |

The database contains only six media records. Required 100, 1,000, and 4,000-item load behavior was not established, and no production approval should infer scale readiness from these figures.

## Bug register

### PRD-001 — Core portals fail in production

- Severity: **Critical / P0**
- Feature: Studio, Studio Admin, Account Manager, Account Manager Admin
- Steps: start backend with `NODE_ENV=production`; authenticate; call each dashboard or Studio Admin tasks/uploads/announcements endpoint.
- Expected: production database-backed response.
- Actual: 503 with `LEGACY_JSON_DISABLED`.
- Root cause: production route/service graph still imports `localDatabase.service`; that service intentionally blocks JSON persistence in production.
- Files: multiple services and routes under `shared/backend`, `departments/studio`, and `departments/manager`.
- Fix status: **Not fixed**. Requires completing the PostgreSQL repository migration and removing JSON business-state dependencies.
- Retest: **Fail**.

### PRD-002 — Semantic search is silently downgraded

- Severity: **High / P1**
- Feature: Media semantic search
- Steps: submit any required semantic phrase, including “people”, “stage setup”, or “Arabic wedding”.
- Expected: text embedding, pgvector similarity query, semantic model metadata.
- Actual: CLIP request returns 404 and the API reports OneDrive keyword fallback.
- Root cause: configured external CLIP endpoint is unavailable/stale.
- Fix status: **Blocked by external service/configuration**.
- Retest: **12/12 semantic scenarios fail**.

### PRD-003 — Studio task mini-chat is absent

- Severity: **High / P1**
- Feature: Studio task communication
- Steps: inspect Studio task routes/services and attempt the requested Admin ↔ Employee message flow.
- Expected: authenticated task message API, persistence, notifications, and UI thread.
- Actual: PostgreSQL task-message tables exist, but no complete Studio task-chat route/service/UI flow was found. Separate request-ticket messaging exists.
- Root cause: feature has not been wired end to end.
- Fix status: **Not implemented**.
- Retest: **Blocked**.

### PRD-004 — Background automation is not operational

- Severity: **High / P1**
- Feature: Workers and automation
- Steps: inspect heartbeats/queue; run one automation cycle; inspect handler registration and deployment definitions.
- Expected: continuously healthy workers with registered handlers.
- Actual: no initial heartbeat, no registered automation handlers, and no verified deployed worker process. Media worker would also depend on the broken CLIP endpoint.
- Root cause: incomplete worker bootstrap/deployment/handler wiring.
- Fix status: **Partially fixed**; environment bootstrap was added and a one-cycle heartbeat now succeeds. Operational pipeline remains incomplete.
- Retest: **Partial**.

### PRD-005 — Image classification is not implemented

- Severity: **High / P1**
- Feature: Automatic categorization
- Steps: trace uploaded media through classification and inspect services/database writes.
- Expected: predicted category, confidence, review state, and final category persistence.
- Actual: only a `needs_classification` state and demonstration tags were found.
- Root cause: no classifier integration or persisted prediction workflow.
- Fix status: **Not implemented**.
- Retest: **Blocked**.

### PRD-006 — Gallery results lack direct download data

- Severity: **Medium / P2**
- Feature: OneDrive gallery
- Steps: search a populated category and inspect image actions/payload.
- Expected: working preview and download behavior.
- Actual: preview/thumbnail works; `downloadUrl` is absent.
- Fix status: **Not fixed**.
- Retest: **Fail**.

### PRD-007 — Storage category definitions disagree

- Severity: **Medium / P2**
- Feature: OneDrive taxonomy
- Steps: compare `config/storage-taxonomy.yaml` with application `EVENT_CATEGORIES`.
- Expected: one canonical ordered list of 16 categories.
- Actual: YAML has 15 and omits `Footer & Stage Mask`.
- Fix status: **Not changed** because renaming/moving existing OneDrive folders requires a controlled migration.
- Retest: **Fail**.

### PRD-008 — Arabic mode is incomplete

- Severity: **Medium / P2**
- Feature: Localization
- Steps: switch the Studio Admin uploads page to Arabic.
- Expected: RTL layout and Arabic visible content.
- Actual: RTL applies, but visible headings such as “Upload Activity” remain English.
- Fix status: four missing Arabic two-factor keys were fixed; broad hardcoded portal copy remains.
- Retest: **Partial**.

### PRD-009 — Concurrent task updates have no optimistic lock

- Severity: **Medium / P2**
- Feature: Workflow consistency
- Steps: inspect task update payloads and persistence updates.
- Expected: version/updated-at precondition or conflict response.
- Actual: no consistent optimistic concurrency field is enforced; last writer can win.
- Fix status: **Not fixed**.
- Retest: **Not available**.

### PRD-010 — Calendar event query returned 500

- Severity: **High, fixed**
- Feature: Calendar
- Steps: open Studio Admin calendar with an authenticated profile scope.
- Expected: 200 event list.
- Actual before fix: PostgreSQL error `operator does not exist: uuid = timestamp with time zone`.
- Root cause: date parameters occupied `$1/$2` while the generated profile scope also used `$1`.
- Fix: construct profile-scope parameters first, then calculate date parameter positions dynamically.
- Retest: **Pass, 200**; browser calendar also passes.

### PRD-011 — Media API outage displayed fake workspace data

- Severity: **High, fixed**
- Feature: Legacy media workspace
- Steps: make the media workspace API unavailable and load the page.
- Expected: explicit unavailable/error state.
- Actual before fix: bundled demo folders/assets remained visible.
- Root cause: hook initial state and error fallback used `mockWorkspace`.
- Fix: replace with an empty state, surface the API error, and remove the fixture.
- Retest: production build **Pass**.

### PRD-012 — Automation worker did not load environment configuration

- Severity: **Medium, fixed**
- Feature: Automation worker
- Steps: run a single worker cycle from the repository root.
- Expected: connect with configured `DATABASE_URL`.
- Actual before fix: `DATABASE_URL is required`.
- Root cause: worker did not import the shared environment bootstrap.
- Fix: load `config/env.js` before worker services.
- Retest: one cycle **Pass**, `{claimedJob:false}` and heartbeat written.

### PRD-013 — Announcement test targeted an absent seeded user

- Severity: **Low, fixed**
- Feature: Studio Admin notification regression
- Steps: run the focused Studio Admin tests.
- Expected: announcement notification assertion targets an existing manager.
- Actual before fix: hardcoded user ID 5 was absent.
- Root cause: stale test fixture assumption.
- Fix: target the existing seeded manager ID 4.
- Retest: focused suite **7/7 pass**.

## Safe fixes made during this audit

- Corrected calendar query parameter binding.
- Added the automation worker environment bootstrap.
- Added four missing Arabic two-factor error translations.
- Corrected the stale announcement notification test fixture.
- Removed the production-facing media mock fallback and its fixture.
- Added a dependency-free Edge/CDP Studio Admin browser smoke harness.
- Improved the Studio Admin media search/gallery, announcement, and upload views as part of the requested dashboard work.

## Regression evidence

- Account Manager and workflow suite: **80/80 pass**
- Storage suite: **15 pass, 1 skipped** (real Graph mutation integration is opt-in)
- Focused Studio/Studio Admin suite: **7/7 pass**
- Translation parity: **2,455 keys match**
- Production frontend build: **pass**, 1,486 modules transformed
- Diff validation: **pass**, no whitespace errors
- Studio Admin headless browser routes: **13/13 render**
- Final calendar API: **200**

## Release blockers and recommended order

1. Complete the PostgreSQL migration for all four JSON-dependent portals and prove every production-mode route without `localDatabase.service`.
2. Deploy a stable CLIP-compatible embedding service, rotate/configure its endpoint, and make semantic failure explicit rather than silently branding keyword fallback as search success.
3. Implement Studio task chat and image classification end to end.
4. Register automation handlers and deploy both workers with health/heartbeat alerting.
5. Provision an isolated OneDrive integration-test root and run upload → classify → move/rename → gallery → delete/recovery tests.
6. Reconcile the canonical 16-category taxonomy with a controlled OneDrive folder migration.
7. Complete Arabic portal translations and add optimistic concurrency to mutable workflows.
8. Run load tests with representative 100/1,000/4,000-item datasets.

Production approval should be reconsidered only after P0/P1 issues pass in `NODE_ENV=production` with no JSON business-data fallback and no semantic keyword fallback.
