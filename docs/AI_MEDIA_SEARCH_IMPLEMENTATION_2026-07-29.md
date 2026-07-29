# Paradigm AI Media Search — implementation and verification

Date: 2026-07-29
Release status: **BLOCKED**

This report distinguishes source presence from workflows that were exercised
against the configured PostgreSQL, Microsoft Graph/OneDrive, RTX GPU, and local
HTTP services. A feature is not marked PASS merely because it compiles.

## Phase reports

### PHASE 1 — repository and production-state audit

STATUS: PASS

Implemented:
- Preserved the existing auth, RBAC, Supabase/PostgreSQL, OneDrive, portal,
  repository, migration, and media-access architecture.
- Identified three broken contracts: API-key header mismatch, embedding-space
  mismatch, and unsupported backend buffer uploads.
- Identified an authorization risk in the semantic-to-OneDrive keyword fallback
  and removed that fallback.

Files changed: none during the audit.

Tests run: repository inventory, migration inventory, configured-service health,
database schema/count queries, OneDrive dry-run inventory.

Tests passed: PostgreSQL connected; six existing vector rows found; OneDrive
found six images in 16 folders; RTX 4060 Ti/CUDA was detected.

Tests failed: configured ngrok embedding endpoint returned HTTP 404.

Remaining issue: the production embedding endpoint and server-side API key
still require deployment configuration.

### PHASE 2 — durable AI schema, deduplication, and service contracts

STATUS: PASS

Implemented:
- Forward-only AI migration with canonical SHA-256 identity, linked duplicate
  locations, processing/review states, YOLO detections, model metadata, indexes,
  and RLS-denied browser access.
- Transactional original-byte hashing and idempotent OneDrive upsert.
- Strict OpenCLIP identity/dimension checks and matching Node/Python contracts.
- Authenticated image/text/batch endpoints, base64 ingestion, URL allowlisting,
  DNS/private-address SSRF protection, MIME/size/pixel/decoder checks, CUDA OOM
  isolation, health, and GPU metadata.

Files changed:
- `supabase/migrations/202607290001_media_ai_pipeline.sql`
- `shared/backend/db/repositories/media.repository.js`
- `shared/backend/db/repositories/mediaEmbeddings.repository.js`
- `shared/backend/services/oneDriveMediaIngestion.service.js`
- `shared/backend/services/clipEmbedding.service.js`
- `AI_models/embedding-service/*`

Tests run: rolled-back live migration, real migration, Python compilation,
JavaScript syntax checks, GPU/API integration tests, database constraint test.

Tests passed: migration dry-run and application; 8/8 media AI tests.

Tests failed: none after fixes.

Remaining issue: production endpoint/key configuration is absent.

### PHASE 3 — YOLO, embeddings, and real OneDrive indexing

STATUS: PARTIAL

Implemented:
- Batch YOLO worker using the existing YOLOE model, one model process per batch,
  failure isolation, all-detection persistence, bounding boxes, confidences,
  model version, review state, and scheduled-worker integration.
- Original-image OpenCLIP backfill, retry state, stale-vector deactivation, and
  independent YOLO/embedding branches.
- Importer for existing YOLO JSON artifacts.

Files changed:
- `shared/backend/services/yoloProcessing.service.js`
- `shared/backend/db/repositories/mediaDetections.repository.js`
- `shared/backend/scripts/media-yolo-cli.js`
- `shared/backend/scripts/import-yolo-artifacts.js`
- `shared/backend/scripts/media-embeddings-cli.js`
- `shared/backend/workers/mediaEmbeddingScheduler.worker.js`

Tests run:
- Six real OneDrive originals hashed and indexed.
- Existing YOLOE model executed on the RTX GPU.
- OpenCLIP ViT-L/14 executed on the RTX GPU.
- Repeated full sync plus both queues.
- Current 40-artifact YOLO set linked against durable media.

Tests passed:
- 6/6 original files hashed.
- YOLO: 6 processed, 4 completed, 2 review, 0 failed, 5 detections stored.
- Embeddings: 5 completed with normalized 768-D vectors.
- Repeated processing left counts unchanged: 6 media, 6 embedding rows
  (5 active), and 5 detections.
- Both review images have active embeddings and were returned by search.

Tests failed:
- One corrupt PNG failed strict image decoding and embedding after bounded
  retries; the other five continued successfully.
- The 40 existing YOLO artifacts could not be linked: all 40 original photos
  are absent from both the repository and configured OneDrive.

Remaining issue: obtain/upload the 40 original images with stable OneDrive
identity before their embeddings and search quality can be evaluated.

### PHASE 4 — hybrid search, API, RBAC, and gallery access

STATUS: PARTIAL

Implemented:
- `/api/media/search` and backward-compatible `/api/media/search/semantic`.
- Database-side pgvector cosine retrieval with model-space isolation.
- Configurable vector/detection/metadata ranking, normalized aliases, filters,
  query validation, bounded candidates, and admin-only diagnostics.
- RBAC filtering before result DTO creation.
- Signed preview/download routing fixed and mounted before catch-all auth
  middleware.
- Gallery filter controls and removal of misleading similarity percentages.

Files changed:
- `shared/backend/services/mediaSemanticSearch.service.js`
- `shared/backend/services/mediaSearchRanking.service.js`
- `shared/backend/controllers/mediaSemanticSearch.controller.js`
- `shared/backend/routes/media.routes.js`
- `app/backend/app.js`
- `departments/account-management/frontend/pages/MediaDeliveryPages.jsx`

Tests run: real text embedding/vector searches, authenticated API calls,
unauthenticated/disallowed/scoped role calls, invalid UUID/date filters,
category/detection/file/date filters, signed preview/download, frontend build.

Tests passed:
- Unauthenticated search denied (401).
- Disallowed application role denied.
- Account Manager returned zero unassigned media; Manager returned five.
- Invalid UUID/date filters returned 400.
- Review/category filter returned 2; `logo` detection filter returned 2; JPG
  filter returned 1; future date returned 0.
- Search never returned vectors to the browser.
- Preview and download returned the exact authorized image bytes; OneDrive link
  was present.
- Frontend production build and 2,455-key translation parity passed.

Tests failed: no browser E2E could show these six rows in the Account Manager
gallery because the OneDrive `valeo` folders do not map to an existing database
client/event assignment. Creating that business data automatically was not safe.

Remaining issue: link the real event/client/account manager, then run the
browser acceptance flow with that authorized user.

### PHASE 5 — regression, scale, and quality verification

STATUS: PARTIAL

Implemented:
- AI unit/integration tests and controlled pgvector scale harness.

Files changed:
- `shared/backend/tests/media-ai.*.test.js`
- `shared/backend/scripts/media-ai-performance.js`
- `package.json`

Tests run:
- Media AI: 8/8 passed.
- Existing account-manager/auth: 80/80 passed with database access.
- Storage: 15 passed, 1 opt-in Graph test skipped, 0 failed.
- Frontend build: passed.
- Translation parity: passed.
- Controlled scale: 40, 100, 1,000, and 4,000 rows.

Tests passed: all executed regression and AI tests.

Tests failed: none after rerunning database-dependent tests outside the network
sandbox.

Remaining issue: the required 50+ judged real-media search benchmark and formal
Recall@5/Recall@10 cannot be produced from five valid, mostly non-event images.

## Feature matrix

| Feature | Status |
|---|---|
| OneDrive ingestion | PASS |
| SHA-256 deduplication | PASS |
| YOLO inference | PASS |
| YOLO detections | PASS |
| Review workflow | PARTIAL |
| CLIP image embedding | PASS |
| CLIP text embedding | PASS |
| pgvector storage | PASS |
| Vector search | PASS |
| Metadata filtering | PASS |
| Hybrid ranking | PASS |
| Search API | PASS |
| Gallery | PARTIAL |
| Download | PASS |
| OneDrive preview | PASS |
| Batch processing | PARTIAL |
| GPU support | PASS |
| Background indexing | PASS |
| Retry handling | PASS |
| RBAC | PASS |
| API security | PASS |
| Search quality benchmark | BLOCKED |

`CLIP image embedding` passes as a workflow: every valid image embedded; the
corrupt PNG correctly failed without stopping the batch.

## Final numbers

Live configured OneDrive smoke dataset:

- Total media discovered: 6
- Unique media: 6
- Duplicates skipped/linked: 0
- YOLO completed: 4
- YOLO review: 2
- YOLO failed: 0
- YOLO detections stored: 5
- Embeddings completed: 5
- Embeddings failed: 1 (corrupt PNG)
- Vector records: 5 active (6 historical rows)
- Search queries tested: 15 executions, 5 distinct semantic queries
- Search queries relevant @5: 4/4 judged queries with an available relevant item
- Recall@5: NOT MEASURED — insufficient judged event-media dataset
- Recall@10: NOT MEASURED — insufficient judged event-media dataset
- Average text embedding time: 98.52 ms (10-request warm API sample)
- Average image embedding time: 205.97 ms (5 real valid images)
- Average YOLO time: 1,322.09 ms/image (7,932.54 ms / 6-image batch)
- Average vector search time: 153.96 ms (10-request warm API sample)
- Average final search API latency: 625.91 ms (10 authenticated requests)
- Stored vector norm range: 0.9999999763–1.0000000248

Existing offline YOLO manifest (not linkable/indexable):

- Files discovered: 77
- Unique processed artifacts: 40
- Duplicates skipped by SHA-256: 37
- Artifact rows linked to OneDrive media: 0

Controlled infrastructure scale test (synthetic hashes/vectors, not quality):

| Rows | SHA-256 | DB writes | HNSW build | Vector search | HNSW used |
|---:|---:|---:|---:|---:|---|
| 40 | 2.73 ms | 295.38 ms | 168.72 ms | 85.45 ms | No (planner chose exact scan) |
| 100 | 2.95 ms | 280.82 ms | 170.02 ms | 85.23 ms | No (planner chose exact scan) |
| 1,000 | 31.95 ms | 3,256.86 ms | 330.97 ms | 89.10 ms | Yes |
| 4,000 | 126.18 ms | 21,705.65 ms | 960.07 ms | 204.40 ms | Yes |

## Architecture verification

| Connection | Status |
|---|---|
| OneDrive → ingestion | CONNECTED |
| Ingestion → SHA-256 | CONNECTED |
| SHA-256 → database | CONNECTED |
| Database → YOLO | CONNECTED |
| YOLO → detections | CONNECTED |
| Media → OpenCLIP image encoder | CONNECTED |
| OpenCLIP → pgvector | CONNECTED |
| React → backend search | CONNECTED |
| Backend → OpenCLIP text encoder | CONNECTED |
| Text vector → pgvector | CONNECTED |
| pgvector → hybrid ranking | CONNECTED |
| Hybrid ranking → gallery | PARTIAL |
| Gallery → preview/download | CONNECTED |

The hybrid-to-gallery connection is PARTIAL only because the available live
media has no safe existing client/event assignment for the Account Manager
portal; the authenticated API DTO and signed content actions passed.

## Release blockers

### P0

- None found in the implemented local workflow.

### P1

- Configured production `CLIP_EMBEDDING_ENDPOINT` returns 404 and the backend
  `CLIP_EMBEDDING_API_KEY` is not configured. The tested service used a
  temporary local key and loopback endpoint; no secret was committed.
- The real OneDrive client/event/account-manager linkage is missing, so the
  Account Manager browser acceptance flow cannot return the smoke media.

### P2

- The 40-photo YOLO dataset has artifacts but no original media bytes/OneDrive
  identities.
- Formal 50+ query English/Arabic relevance judgments are unavailable.
- Manual review approval/dashboard UI is not implemented; review state,
  detections, embeddings, and search visibility are implemented.
- Gallery thumbnails still use the authorized preview path rather than a
  dedicated cached thumbnail endpoint.
- CLIP backfill is sequential even though the service batch endpoint passes.

### P3

- Vite reports existing deprecated `esbuild`/optimization option warnings.

## Final status

**BLOCKED**

The complete workflow is proven locally on real OneDrive bytes and the core
code is production-oriented, but unresolved P1 deployment configuration and
authorized business linkage prevent a production declaration. The missing
40-image originals and judged search benchmark also prevent a defensible
search-quality claim.
