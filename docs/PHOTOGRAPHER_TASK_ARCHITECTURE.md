# Photographer Task Workflow Architecture

## Current implementation

- React routes already exist for Account Manager, Account Manager Admin, and the anonymous photographer upload page.
- `accountManagerCommercial.service.js` owns photographer-task creation, task authorization, secure-link creation, review, and media corrections.
- `photographerUpload.service.js` owns hashed public tokens, expiry/revocation checks, per-file validation, resumable Microsoft Graph uploads, duplicate checks, finalization, audit events, and upload progress.
- OneDrive remains the authoritative binary store. `media_files` records preserve the original photographer filename and provider item IDs.
- `mediaEmbeddingScheduler.worker.js` reuses the existing OneDrive ingestion, YOLO classification, and OpenCLIP embedding pipeline.
- PostgreSQL already contains `media`, `media_detections`, and pgvector-backed `media_embeddings`.

## Current data flow

```text
Authorized Paradigm event
  -> photographer_tasks
  -> hashed photographer_upload_requests token
  -> anonymous per-file Setup/General upload
  -> OneDrive original folder
  -> IMAGE_STORAGE_COMPLETED storage event
  -> media sync/upsert
  -> YOLO classification + review state
  -> OpenCLIP image embedding
  -> PostgreSQL/pgvector
  -> scoped event media search/gallery
```

## Reusable services

- Existing events/clients and assignment policy: `accountManagerPolicy.service.js`
- Secure upload and Graph upload sessions: `photographerUpload.service.js`
- OneDrive folder provisioning: `storageProvisioning.service.js`
- Classification: `yoloProcessing.service.js`
- Compatible image/text embeddings: `clipEmbedding.service.js` and `mediaSemanticSearch.service.js`
- Notifications/audit: `accountManagerActivity.service.js`, `notification.service.js`, and `audit.service.js`
- Event gallery/search: Account Manager media routes and PostgreSQL media repositories

## Missing components addressed by this implementation

- An event-backed creation form instead of raw client/event IDs
- Exactly two photographer-facing intake buckets: Setup and General
- Readable `PHT-YYYY-NNNNN` task numbers and agency/contact metadata
- Task-list filters, workflow summaries, processing visibility, and task activity
- Admin task actions for link rotation/revocation, reassignment, and failed-upload retry
- Durable PostgreSQL workflow schema with indexes, token isolation, processing jobs, classifications, and audit history

## Database changes required

Migration `202607300004_photographer_task_workflow.sql` adds the photographer workflow tables as references to the existing `events`, `clients`, `profiles`, and `media` tables. It does not create another event system. Raw public tokens are never stored; only SHA-256 token hashes are persisted. Full-resolution files remain in OneDrive.

Production execution still requires applying the migration, valid Microsoft Graph application credentials, and a running media worker with the configured OpenCLIP/YOLO services.
