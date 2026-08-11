# Paradigm Search Engine Audit — 2026-08-10

Branch: `feature/studio-dashboards-redesign`. This audit is source-code and
test evidence based. Anything requiring a live deployment (production CLIP
reachability, production embedding counts, production OneDrive tenant) is
called out under "Manual Verification Required" rather than assumed.

**Headline finding**: a CLIP + pgvector + metadata-filtering + OneDrive
semantic search stack already exists end-to-end (frontend gallery → API →
CLIP service → pgvector → signed OneDrive proxy). This was not a greenfield
build; the work here is auditing an existing, largely well-engineered system,
fixing the concrete defects found, and flagging the product decisions that
need a human call.

Two real defects were found and fixed, and one confirmed product gap (Issue 1
— Account Manager Admin had no natural-language search at all) was closed for
Account Manager Admin specifically, on explicit confirmation of the intended
scope (search the department's full raw event-photo library, same as Studio,
not just published deliverables). Everything else below is reporting, not a
rewrite — per the task constraints, the existing OpenCLIP/pgvector/RBAC
architecture was not replaced, only extended with a new authorization mode
(event-allowlist scoping) alongside the existing role-based one.

---

## Staging Acceptance

```
Search API: PASS — POST /api/media/search(/semantic), requireAuth + role/permission gated
CLIP text embedding: PASS — server-side only, timeout-bounded, identity-validated
Image embeddings: PASS — server-side worker, SSRF-guarded, L2-normalized
Model compatibility: PASS — embedding_space match enforced in SQL WHERE clause and in clipEmbedding.service.js
pgvector: PASS — `create extension if not exists vector` present
Vector index: PASS — HNSW cosine index on media_embeddings
Semantic search: PASS
Metadata filtering: PASS — category/event/client/location/date/month/year/phase/group/type/approval/version, all parameterized
Category filtering: PASS (see Issue #6 for a taxonomy-drift caveat)
Location/date filtering: PASS
OneDrive result mapping: PASS — driveId/itemId based, not raw paths
Gallery results: PASS — wired in OneDriveMediaLibraryPage (studio/studio_admin/manager)
Authorization filtering: PASS — server-side SQL WHERE clause, not frontend hiding
Photographer search restriction: PASS — public-token routes never populate req.user; structurally cannot reach requireAuth-gated search
Embedding error recovery: PASS — failed/retrying states, bounded retries, one failure doesn't stop a batch
Environment isolation: PARTIAL — Supabase project isolation is code-enforced at startup; CLIP endpoint/key and OneDrive tenant isolation between staging and production are operational conventions only, not code-enforced (Issue #5)
```

## Production Acceptance

```
Production Search API: PASS (code) / MANUAL VERIFICATION REQUIRED (deployed reachability)
Production CLIP: MANUAL VERIFICATION REQUIRED
Production vector database: MANUAL VERIFICATION REQUIRED
Production embeddings: MANUAL VERIFICATION REQUIRED
Embedding model/version consistency: PASS (code) — embedding_space isolates model families; NOTE model identity is TinyCLIP in current deployment docs, not the ViT-L-14/open_clip described in some code defaults/comments (Issue #7)
Vector indexing: PASS — HNSW cosine index
Semantic ranking: PASS — hybrid vector+metadata ranking; no minimum-similarity floor (Issue #4)
Metadata filtering: PASS
Search authorization: PASS
Cross-client data isolation: PASS at the row-filter level; NOTE Account Managers have no semantic-search path at all (Issue #1 — product decision, not a bug)
OneDrive integration: PASS
Thumbnail performance: PARTIAL — semantic search results proxy through a signed preview/download endpoint that serves the original bytes; no dedicated resized-thumbnail path (Issue #8)
Pagination: PARTIAL — keyword/OneDrive-browse mode paginates via cursor; semantic search mode returns a single top-K page (max 100) with no "load more" (Issue #9)
Rate limiting: WAS FAIL, NOW FIXED — no limiter existed on /media/search*; added (see Files Changed)
Secret exposure: PASS — CLIP key, Graph credentials, Supabase service key are all server-only; a dedicated test (`supabase-configuration.test.js`) and a Vite prebuild guard (`validate-public-env.mjs`) both assert this
Staging/production isolation: PARTIAL — see Environment isolation above
```

---

## Issues Found

### Issue 1 — HIGH (fixed for Account Manager Admin; Account Manager itself still open)
**Area**: Authorization / feature completeness
**Files**: `shared/backend/routes/media.routes.js:18-30`, `shared/backend/db/repositories/mediaEmbeddings.repository.js` (`searchAuthorizedMediaByEmbedding`), `shared/backend/tests/media.authorization-boundaries.test.js:12-44`
**Problem**: The natural-language semantic search endpoint (`POST /api/media/search/semantic`) is deliberately restricted to `manager`, `studio`, `studio_admin`, `super_admin`. `account_manager` and `account_manager_admin` — the persona named first in this task's own brief ("allow Account Managers... to find historical event media quickly using natural-language queries") — are explicitly rejected (`403 SEMANTIC_MEDIA_SEARCH_ROLE_DISABLED`), by design, with a dedicated regression test locking this in. Confirmed live: the Account Manager Admin "Event Media Library" page only ran a literal, unranked, depth/folder-capped OneDrive crawl (`searchSemantic={null}`) and returned "No OneDrive media found" for an empty query.
**Risk**: The stated primary use case was not deliverable to its primary named users.
**Decision (confirmed with the user)**: Account Manager Admin should be able to search the same raw, categorized, embedded OneDrive photo library Studio searches — scoped to their department's events — not just already-published deliverables.
**Fix applied**:
- `shared/backend/db/repositories/mediaEmbeddings.repository.js` — refactored the shared SQL into `buildMediaSemanticSearchSql(authorizationClause)` (used by both existing and new callers, so every mode still shares the same completeness/status/review-gate/metadata filters) and added `searchMediaByEmbeddingForEventScope({ eventIds, ... })`, which authorizes by an explicit event allowlist instead of the internal role/own-upload rule. An empty allowlist short-circuits to `[]` without querying the database.
- `shared/backend/services/mediaSemanticSearch.service.js` — exported `toResult`, `clampLimit`, `cleanOptional`, `cleanDate`, `cleanIntegerFilter` so the new caller reuses the exact same safe result-DTO shape (signed preview/download URLs, no OneDrive/Graph credentials) instead of a second hand-maintained copy.
- `shared/backend/services/accountManagerAdmin.service.js` — added `searchAccountManagerAdminMediaSemantically(actor, input)`: requires `account_manager_admin.media.view_department`, scopes to `departmentScope().eventIds` (the same department-membership rule `listAccountManagerAdminMedia` already uses), embeds the query via the existing CLIP client, and hybrid-ranks results.
- `departments/account-management/backend/routes.js` — added `GET /api/account-manager-admin/media/search/semantic`, rate-limited (60/min/IP, matching Issue 3's fix) and permission-gated the same as the existing OneDrive search route.
- `departments/account-management/frontend/services/accountManagerAdminApi.js` — added `searchSemanticMedia`.
- `departments/account-management/frontend/pages/AccountManagerAdminMonitoringPages.jsx` — passes the new function as `searchSemantic` instead of `null`, so the existing shared gallery UI (`OneDriveMediaLibraryPage`) now performs real natural-language search for this portal exactly like it already does for Studio.
- `shared/backend/tests/account-manager-admin.media-search.test.js` (new) — proves non-admin roles are rejected before any lookup, an empty query is rejected, and an empty event allowlist never reaches the database.

**Still open**: plain `account_manager` (not `_admin`) still has no natural-language search — only `/api/account-manager/media` (published packages) and `searchOneDriveMedia` keyword search. Extending this fix to `account_manager` needs the same event-allowlist approach, scoped to `assignedEventIdSet(actor)` instead of `departmentScope()`; not done here since it wasn't the reported page, but it's the same pattern and a small follow-up if wanted.

### Issue 2 — HIGH (fixed)
**Area**: Authorization / review-gate bypass
**File**: `shared/backend/db/repositories/mediaEmbeddings.repository.js:235` (pre-fix)
**Problem**: `and (media.task_id is null or media.review_status = 'SEARCHABLE' or $16::text is not null)` — `$16` is the `approvalStatus` filter parameter, a completely unrelated concept (design/deliverable approval, not photographer-task review state). Passing *any* non-empty `approvalStatus` value in a search request (e.g. `approvalStatus=approved`) bypassed the "photographer task media is private until human review" gate documented immediately above this line, and in the migration `202608090005_photographer_media_review_approval_gate.sql`. This was introduced in the most recent commit (`68432f7`, one day before this audit) in the same diff that added the `approvalStatus` filter — very likely `$16` was intended to reference a different, admin-only "include unreviewed" flag and was wired to the wrong parameter.
**Risk**: An internal user with search access (studio/studio_admin/manager) could see photographer-task media that has not cleared human categorization review, simply by adding an unrelated filter to their query.
**Fix applied**: Removed the `or $16::text is not null` clause. The gate is now unconditionally `media.task_id is null or media.review_status = 'SEARCHABLE'`. Verified against `photographer.media-review-approval.test.js`, `media.authorization-boundaries.test.js`, and `media-ai.ranking.test.js` — all pass.

### Issue 3 — MEDIUM (fixed)
**Area**: Search API resource protection / rate limiting
**File**: `shared/backend/routes/media.routes.js`
**Problem**: `/api/media/search` and `/api/media/search/semantic` had no rate limiter, unlike every other comparably sensitive/expensive endpoint in the codebase (`auth.routes.js` login/2FA, `storage.routes.js` public photographer uploads, `omiMeeting.routes.js`, `publicReview.routes.js`). Each search request triggers a CLIP network round-trip plus a pgvector ANN query; an authenticated-but-misbehaving client (or compromised session) could hammer both.
**Risk**: Resource exhaustion of the CLIP service and/or database from a single account; no protection against a scripted loop.
**Fix applied**: Added `createRateLimiter({ scope: 'media-semantic-search', windowMs: 60_000, max: 60 })` to both routes — 60 requests/minute per client IP, consistent with the existing per-scope in-memory limiter pattern used elsewhere in the codebase.

### Issue 4 — MEDIUM
**Area**: Search relevance / no-result behavior
**File**: `shared/backend/services/mediaSearchRanking.service.js`, `shared/backend/services/mediaSemanticSearch.service.js`
**Problem**: There is no minimum-similarity floor. `searchAuthorizedMediaByEmbedding` returns the top-K nearest vectors regardless of how distant they are, and `hybridRank` only re-sorts the returned set — it never drops low-relevance items. With a small or unevenly-embedded corpus, a nonsensical query can still return a full page of "results" that are not actually related to the query.
**Risk**: Low, mostly a UX/quality issue — no security implication.
**Fix**: Not applied (needs a product-chosen threshold value, and ideally some real query/relevance testing against the actual corpus before picking one — see "Search Accuracy" below). Recommend a configurable `SEARCH_MIN_SIMILARITY` env var (default off, e.g. `0`) that `mediaSemanticSearch.service.js` applies after `hybridRank`.

### Issue 5 — MEDIUM
**Area**: Staging/production environment isolation
**Files**: `shared/backend/config/env.js`, `infrastructure/railway/README.md`
**Problem**: The (in-progress, uncommitted) environment-validation hardening code-enforces Supabase project isolation between staging and production (`PARADIGM_FORBIDDEN_SUPABASE_PROJECT_REFS`, `PARADIGM_PRODUCTION_DATABASE_HOSTS`), but there is no equivalent code-level guard for the CLIP endpoint or the Microsoft OneDrive tenant/folder. Both are single, unvalidated values per deployment (`CLIP_EMBEDDING_ENDPOINT`, `MICROSOFT_ROOT_FOLDER_NAME`, etc.) — nothing prevents a staging deployment from being pointed at the production CLIP service or OneDrive tenant by a copy-paste configuration mistake, the way the Supabase check now does for the database.
**Risk**: A misconfigured staging environment could silently embed/search against production media, or vice versa.
**Fix**: Not applied — this would require deciding what a "production CLIP/OneDrive identifier" allow/deny-list should look like operationally (e.g. a `PARADIGM_PRODUCTION_ONEDRIVE_DRIVE_IDS` guard analogous to the existing database-host guard). Flagging for the same team that built the Supabase guard, since the pattern already exists to extend.

### Issue 6 — MEDIUM
**Area**: Category taxonomy consistency (task section 4: "do not create inconsistent duplicate categories")
**Files**: `config/storage-taxonomy.yaml`, `shared/frontend/portals/StudioAdminPages.jsx:1346`, `shared/backend/services/mediaSearchRanking.service.js:1-14`, `app/frontend/i18n/locales/en/site.js` / `ar/site.js`
**Problem**: There are now three independent category lists instead of one:
1. `config/storage-taxonomy.yaml` — the actual backend source of truth (15 categories + `setup`/`general`, no "Footer & Stage Mask").
2. A hardcoded array in `OneDriveMediaLibraryPage` (`StudioAdminPages.jsx:1346`) used to populate the category filter dropdown — includes `"Footer & Stage Mask"`, which does not exist in (1). Selecting it in the UI will always return zero results.
3. `CONCEPT_ALIASES` in `mediaSearchRanking.service.js` — a separate English/Arabic alias dictionary used only for YOLO-detection-based ranking boosts, with its own category set (`led_screen` isn't a real category at all; several real categories like `signage`, `gates`, `mockups` are missing from it).
`FOOTER_STAGE_MASK` also exists as an orphaned i18n key in `en/site.js`/`ar/site.js` with no backing taxonomy entry anywhere.
**Risk**: Low/functional — a misleading filter option and drift risk as the taxonomy evolves in one place but not the other two.
**Fix**: Not applied in this pass (touches frontend UI copy and a ranking-service constant with no test coverage forcing a specific list — safer to fix with product sign-off on the frontend filter list, plus a decision on whether to delete `FOOTER_STAGE_MASK` or add it as a real category). Recommend deriving the frontend filter list and `CONCEPT_ALIASES` keys from `getMediaTaxonomy()` instead of hand-maintaining three lists.

### Issue 7 — LOW (informational, already being reconciled)
**Area**: Embedding model identity documentation
**Files**: `docs/MEDIA_EMBEDDING_SEARCH.md`, `shared/backend/db/repositories/mediaEmbeddings.repository.js:3-6`, `AI_models/embedding-service/app.py:21-24`
**Problem**: `docs/MEDIA_EMBEDDING_SEARCH.md` and the hardcoded JS defaults (`DEFAULT_EMBEDDING_MODEL_NAME = 'open_clip'`, `DEFAULT_MULTIMODAL_EMBEDDING_SPACE = 'ViT-L-14:openai'`) describe the full OpenCLIP ViT-L-14 model, but the actual deployed embedding service defaults to **TinyCLIP** (`TinyCLIP-ViT-8M-16-Text-3M-YFCC15M:wkcn`), and this is already being reconciled in the uncommitted `.env.example`/README changes on this branch. This is not a runtime bug — `embedding_space` isolation in the SQL WHERE clause prevents the two vector spaces from ever being compared against each other — but the stale doc/defaults should be updated once the model choice is final, so a future reader doesn't assume 768-D ViT-L-14 semantics from a TinyCLIP-produced (and zero-padded to 768) vector.
**Fix**: Not applied — intentionally left to the in-progress branch work already addressing this.

### Issue 8 — LOW
**Area**: Thumbnail strategy (task section 25)
**Files**: `shared/backend/services/mediaAccessToken.service.js`, `shared/backend/routes/mediaPublic.routes.js:12`
**Problem**: Semantic search results only expose a signed `preview`/`download` path that proxies the original OneDrive bytes (via `getItemContentBuffer`) — there is no dedicated, resized/cached thumbnail endpoint for the CLIP-search gallery. (The separate keyword `/api/onedrive/search` endpoint does return Graph's own hosted thumbnail URLs, but the semantic-search result path does not reuse that.)
**Risk**: Low functional/perf risk today (dataset is small per the July 2026 implementation report), but will not scale gracefully to "hundreds of thousands of images" as the task specifies, since every gallery card load fetches full-resolution bytes through the backend.
**Fix**: Not applied — recommend wiring the semantic-search result path to request/cache Graph thumbnails the same way `oneDriveMediaSearch.service.js` already does, before evaluating at production scale.

### Issue 9 — LOW
**Area**: Pagination (task section 22)
**File**: `shared/backend/services/mediaSemanticSearch.service.js:150,184`, `shared/frontend/portals/StudioAdminPages.jsx:1433-1436`
**Problem**: Semantic search always returns a single page (`limit`, default 50, max 100) with `nextCursor` hardcoded to `''` on the frontend — there is no "load more" for semantic queries, only for the plain folder/keyword browse mode. This is reasonable for a ranked top-K search UX (most search products don't paginate semantic results indefinitely either) but is worth confirming is the intended behavior rather than an oversight.
**Fix**: Not applied — flagging for product confirmation; not a defect if intentional.

### Issue 10 — LOW (dead code / latent risk)
**Area**: Repository hygiene
**File**: `shared/backend/db/repositories/mediaEmbeddings.repository.js:91-106`
**Problem**: `searchMediaByEmbedding()` (which calls the SQL function `public.search_media_by_embedding`) has zero RBAC/row-level scoping and is exported but not called from anywhere in the current codebase (verified by repo-wide grep). If a future feature wires it up without realizing it lacks the authorization checks that `searchAuthorizedMediaByEmbedding` has, it would reintroduce an unauthenticated-visibility bug.
**Fix**: Not applied — flagging rather than deleting, since removing an exported function is a larger decision than this audit's scope; recommend either deleting it or renaming it clearly as `searchMediaByEmbeddingUnsafe`/internal-only with a comment.

### Issue 11 — LOW
**Area**: Observability (task section 46)
**File**: `shared/backend/services/mediaSemanticSearch.service.js:190-197`
**Problem**: The structured `semantic_media_search_completed` log line does not include the request-correlation ID that `requestContext.middleware.js` already makes available process-wide (`getRequestContext().requestId`), unlike the convention elsewhere in the codebase of stamping `X-Request-Id`. This makes it harder to correlate a specific slow/failed search log line back to the originating HTTP request in aggregate logs.
**Fix**: Not applied — small, safe follow-up if desired.

### Issue 12 — INFORMATIONAL (no code issue)
**Area**: Data integrity tooling (task sections 63-64)
**Problem**: No automated script exists to detect orphaned embeddings (embedding row with no matching media, or `embedding_status='completed'` with no active vector row), NaN/Infinity vectors, or dimension mismatches at rest. The schema constraints (`vector(768) not null`, dimension validation in `clipEmbedding.service.js`, `toVectorLiteral`'s finite-number check) prevent these from being written in the first place going forward, but there's no periodic sweep for drift or manual data-repair artifacts.
**Fix**: Not applied — this is new tooling, not a bug fix; happy to build a `scripts/media-embeddings-integrity-check.js` if wanted.

---

## Files Changed

```
shared/backend/db/repositories/mediaEmbeddings.repository.js
- Removed an authorization-gate bypass: the photographer-task review gate
  (media.review_status = 'SEARCHABLE') could previously be skipped by
  supplying any non-empty, unrelated `approvalStatus` search filter.
- Refactored the shared SQL into buildMediaSemanticSearchSql(authorizationClause)
  and added searchMediaByEmbeddingForEventScope({ eventIds, ... }) — a second
  authorization mode (explicit event allowlist) alongside the existing
  role/own-upload mode, reusing every completeness/status/review-gate/metadata
  filter so a new caller cannot accidentally skip one.

shared/backend/services/mediaSemanticSearch.service.js
- Exported toResult, clampLimit, cleanOptional, cleanDate, cleanIntegerFilter
  so new callers reuse the exact same safe result-DTO shape and input
  validation instead of a second hand-maintained copy.

shared/backend/services/accountManagerAdmin.service.js
- Added searchAccountManagerAdminMediaSemantically(actor, input): natural-
  language search over the department's OneDrive-ingested media library,
  scoped to departmentScope().eventIds (the same rule listAccountManagerAdminMedia
  already uses for department membership).

departments/account-management/backend/routes.js
- Added GET /account-manager-admin/media/search/semantic, rate-limited
  (60/min/IP) and permission-gated the same as the existing OneDrive
  keyword-search route.

departments/account-management/frontend/services/accountManagerAdminApi.js
- Added searchSemanticMedia.

departments/account-management/frontend/pages/AccountManagerAdminMonitoringPages.jsx
- Wired the Account Manager Admin "Event Media Library" page to the new
  endpoint instead of searchSemantic={null}, so it now performs real
  natural-language search instead of only a literal OneDrive folder crawl.

shared/backend/tests/account-manager-admin.media-search.test.js (new)
- Non-admin roles rejected before any lookup; empty query rejected; empty
  event allowlist never reaches the database.

shared/backend/routes/media.routes.js
- Added a 60-requests/minute-per-IP rate limiter to POST /media/search and
  POST /media/search/semantic, matching the existing rate-limit pattern used
  for auth, public uploads, and other expensive/sensitive endpoints.

infrastructure/railway/README.md
- Documented that `web` (the API service, not media-worker) also requires
  CLIP_EMBEDDING_ENDPOINT and CLIP_EMBEDDING_API_KEY, since
  POST /api/media/search/semantic runs in-process on the API and calls CLIP
  directly. As written before this fix, following the README literally would
  deploy a production API that returns CLIP_EMBEDDING_NOT_CONFIGURED on
  every search request while ingestion/backfill on media-worker works fine.
```

Tests run after the code changes (all passing):
`shared/backend/tests/media.authorization-boundaries.test.js`,
`shared/backend/tests/photographer.media-review-approval.test.js`,
`shared/backend/tests/media-ai.ranking.test.js`,
`shared/backend/tests/account-manager-admin.media-search.test.js` (new),
`npm run test:account-manager` (107 tests, 106 pass / 1 pre-existing skip
requiring live Postgres),
`npm run test:media-ai`,
frontend production build (`npm run build --prefix frontend`).

---

## Manual Verification Required

**Staging**:
- Actual reachability of the deployed staging CLIP service and its API key.
- Confirmation the staging Supabase project and OneDrive tenant/root folder are genuinely distinct from production (code enforces this for Supabase only; see Issue 5).
- Real embedded-media count and a manual relevance pass with the query set in task section 61 against actual Paradigm imagery (the July 2026 implementation report measured this against only 5-6 real images — not enough for a defensible accuracy claim).

**Production**:
- Production CLIP endpoint reachability and API key validity on the `web` service specifically (see Issue/Fix above — this was not previously documented as a `web` requirement).
- Production embedding count, HNSW index presence/health at actual scale (`\d+ media_embeddings` / `explain analyze` on a real search).
- Confirmation no staging data/media exists in the production database.
- Rate-limit tuning (60/min was chosen to match existing conventions, not load-tested against real CLIP service capacity).

---

## What Was Not Done, and Why

Per the task's own constraints ("do not invent policy", "do not redesign unrelated workflows", "trace existing authorization rules"), the following were deliberately left as findings rather than being implemented unprompted, since they are product/scope decisions, not bugs:

- Extending semantic search to the plain `account_manager` role (Issue 1 was closed for `account_manager_admin` on explicit scope confirmation; `account_manager` itself is the same pattern, scoped to `assignedEventIdSet(actor)` instead of `departmentScope()`, but wasn't the reported page).
- Choosing and wiring a similarity threshold (Issue 4).
- Adding a staging/production CLIP-endpoint or OneDrive-tenant isolation guard (Issue 5).
- Consolidating the three category lists (Issue 6).
- Building a thumbnail-caching path for semantic search results (Issue 8).
- Building an orphan-embedding integrity-check script (Issue 12).

Happy to implement any of these on confirmation of the intended scope.
