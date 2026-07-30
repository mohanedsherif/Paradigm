# Photographer Workflow — Production Status

This report distinguishes implemented/tested application behavior from external
runtime dependencies. “Done” means the code exists and a relevant automated or
live integration test passed. “Blocked” is not presented as complete.

## Account Manager

| Item | Status |
|---|---|
| Photographer Tasks Page | DONE |
| Create Photographer Task | DONE |
| Event Integration | DONE |
| Generate Secure Link | DONE |
| Revoke Link | DONE |
| Extend Link | DONE |

## Photographer

| Item | Status |
|---|---|
| External Upload Page | DONE |
| Setup Upload | DONE |
| General Upload | DONE |
| Large Upload Support | BLOCKED |
| Retry | DONE |
| Submit Photography | DONE |

## OneDrive

| Item | Status |
|---|---|
| Event Folder Integration | DONE |
| Original Setup Folder | DONE |
| Original General Folder | DONE |
| File Upload | DONE |
| Item ID Persistence | DONE |

## Processing

| Item | Status |
|---|---|
| Queue | DONE |
| Validation | DONE |
| Classification | BLOCKED |
| Embeddings | BLOCKED |
| Retry Failed Processing | DONE |
| Processing Progress | DONE |

## Media

| Item | Status |
|---|---|
| Media Records | DONE |
| Classification Metadata | DONE |
| Manual Correction | DONE |
| Thumbnail Gallery | BLOCKED |
| Event Media Integration | DONE |

## Search

| Item | Status |
|---|---|
| Image Embeddings | BLOCKED |
| Text Embeddings | BLOCKED |
| Vector Search | DONE |
| Event Filtering | DONE |
| Category Filtering | DONE |

## Security

| Item | Status |
|---|---|
| Secure Token | PASS |
| Expired Link Protection | PASS |
| Revoked Link Protection | PASS |
| Cross-Task Isolation | PASS |
| Account Manager Authorization | PASS |
| Cross-Event Media Isolation | PASS |

## Database

| Item | Status |
|---|---|
| Migration | PASS |
| Existing Data Preserved | PASS |
| PostgreSQL Persistence | FAIL |
| pgvector Integration | PASS |

## Tests

| Item | Status |
|---|---|
| Frontend Build | PASS |
| Backend Tests | PASS |
| Upload Tests | PASS |
| OneDrive Tests | PASS |
| Processing Tests | FAIL |
| Search Tests | PASS |
| Permission Tests | PASS |

## Blockers and failed checks

### Large Upload Support — BLOCKED

1. Exact problem: resumable Graph upload sessions, per-file retry/pause, checksums,
   and three-file browser concurrency are implemented, but a controlled
   4,000-file browser endurance run was not executed.
2. Affected files: `PublicPhotographerUploadPage.jsx`,
   `publicPhotographerUploadApi.js`, and `photographerUpload.service.js`.
3. Function/component: `uploadReady`, `uploadFile`, and
   `initializePublicUploadFile`.
4. Type: infrastructure/test environment.
5. Requirement to finish: execute the requested multi-thousand-file browser
   test against a non-production OneDrive test event and retain timing,
   throttling, resume, and failure evidence.

### Classification / Processing Tests — BLOCKED / FAIL

1. Exact problem: YOLO classification code and ranking unit tests pass, but the
   configured environment has no verified `YOLO_MODEL_PATH`/runtime and live AI
   integration tests were not enabled.
2. Affected files: `yoloProcessing.service.js`,
   `mediaEmbeddingScheduler.worker.js`, and
   `media-ai.embedding.integration.test.js`.
3. Function/service: `runYoloBackfill` and the media worker classification stage.
4. Type: AI model/configuration.
5. Requirement to finish: install/configure the production YOLO model and Python
   runtime, then run the live processing suite on uploaded OneDrive fixtures.

### Embeddings / Image Embeddings / Text Embeddings — BLOCKED

1. Exact problem: the OpenCLIP endpoint is configured, but the API key is not
   configured in this environment, so live image/text compatibility and
   normalization tests remain skipped.
2. Affected files: `clipEmbedding.service.js`,
   `mediaEmbeddingScheduler.worker.js`, and
   `media-ai.embedding.integration.test.js`.
3. Function/service: OpenCLIP health, `embedImage`, `embedText`, and embedding
   backfill.
4. Type: credential/AI model.
5. Requirement to finish: provide `CLIP_EMBEDDING_API_KEY`, enable
   `RUN_AI_INTEGRATION_TESTS=true`, and pass the live OpenCLIP suite using the
   configured `ViT-L-14:openai` 768-dimensional space.

### Thumbnail Gallery — BLOCKED

1. Exact problem: the existing event gallery uses authorized Microsoft Graph
   thumbnails, but task-detail media rows do not yet resolve those authorized
   thumbnails and currently render filename/status cards.
2. Affected file: `RequestPhotographyPages.jsx`.
3. Component: `AccountManagerPhotographerTasksPage` editable gallery.
4. Type: code.
5. Requirement to finish: resolve each task media item through the existing
   scoped media-preview endpoint and render lazy-loaded thumbnails without
   exposing Graph download URLs outside authorized Paradigm sessions.

### PostgreSQL Persistence — FAIL

1. Exact problem: the additive PostgreSQL schema was applied and verified, but
   photographer task/upload orchestration still calls the synchronous legacy
   `localDatabase.service.js`. Production explicitly disallows that JSON
   persistence path.
2. Affected files: `accountManagerCommercial.service.js`,
   `photographerUpload.service.js`, `accountManagerAdmin.service.js`, and
   `localDatabase.service.js`.
3. Function/service: photographer task CRUD, upload-request CRUD, submission
   progress, task audit, and processing-state synchronization.
4. Type: code/repository layer.
5. Requirement to finish: implement asynchronous PostgreSQL repositories for
   the newly migrated workflow tables, move the service transactions to those
   repositories, and run route-level production-mode persistence and rollback
   tests. The migration alone is not counted as runtime persistence.

## Verification evidence

- Frontend production build: passed.
- Account Manager/authorization suite: 83/83 passed.
- Photographer workflow/upload focused suite: 10/10 passed.
- Storage unit suite: 15 passed, 1 opt-in test skipped.
- Live Microsoft Graph integration: passed.
- PostgreSQL migration: applied successfully.
- PostgreSQL photographer table verification: passed.
- PostgreSQL media/pgvector integration: passed.
- Media AI unit suite: 3 passed; 5 live model tests skipped, reflected above as
  processing/embedding blockers rather than reported as complete.
