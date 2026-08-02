#!/usr/bin/env node
import '../config/env.js';
import { ingestOneDriveMediaItem, syncOneDriveMediaToPostgres } from '../services/oneDriveMediaIngestion.service.js';
import { runEmbeddingBackfill } from '../scripts/media-embeddings-cli.js';
import { runYoloBackfill } from '../services/yoloProcessing.service.js';
import { embedText, getEmbeddingHealth } from '../services/clipEmbedding.service.js';
import { listRows, updateRows } from '../services/dataStore.service.js';
import { getDatabasePool } from '../db/client.js';
import { registerGracefulShutdown } from '../utils/gracefulShutdown.js';

function numberEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function booleanEnv(name, fallback = false) {
  const value = String(process.env[name] || '').toLowerCase();
  if (['1', 'true', 'yes'].includes(value)) return true;
  if (['0', 'false', 'no'].includes(value)) return false;
  return fallback;
}

const workerConfig = {
  intervalMs: numberEnv('MEDIA_WORKER_INTERVAL_MS', 60 * 1000),
  sync: {
    dryRun: false,
    recursive: booleanEnv('MEDIA_SYNC_RECURSIVE', true),
    maxFolders: numberEnv('MEDIA_SYNC_MAX_FOLDERS', 100),
    maxPages: numberEnv('MEDIA_SYNC_MAX_PAGES', 1),
    limit: numberEnv('MEDIA_SYNC_LIMIT', 100),
    q: process.env.MEDIA_SYNC_QUERY || '',
    folderId: process.env.MEDIA_SYNC_FOLDER_ID || '',
    category: process.env.MEDIA_SYNC_CATEGORY || '',
    date: process.env.MEDIA_SYNC_DATE || '',
  },
  embeddings: {
    limit: numberEnv('MEDIA_EMBEDDING_BACKFILL_LIMIT', 50),
    maxRetries: numberEnv('MEDIA_EMBEDDING_MAX_RETRIES', 3),
    failedOnly: booleanEnv('MEDIA_EMBEDDING_FAILED_ONLY', false),
  },
  yolo: {
    limit: numberEnv('MEDIA_YOLO_BACKFILL_LIMIT', 16),
    maxRetries: numberEnv('MEDIA_YOLO_MAX_RETRIES', 3),
  },
};

async function ingestCompletedPhotographerUploads(limit = 100) {
  const events = listRows('storage_events').data
    .filter((event) => event.type === 'IMAGE_STORAGE_COMPLETED' && !event.processed_at)
    .slice(0, limit);
  let completed = 0;
  let failed = 0;
  for (const event of events) {
    try {
      await ingestOneDriveMediaItem(event.payload || {});
      updateRows('storage_events', [{ column: 'id', value: event.id }], {
        processed_at: new Date().toISOString(),
        processing_error: ''
      });
      completed += 1;
    } catch (error) {
      updateRows('storage_events', [{ column: 'id', value: event.id }], {
        processing_attempts: Number(event.processing_attempts || 0) + 1,
        processing_error: String(error?.message || error).slice(0, 2000)
      });
      failed += 1;
    }
  }
  return { queued: events.length, completed, failed };
}

async function refreshPhotographerTaskProcessingState() {
  const database = getDatabasePool();
  if (!database) return { updated: 0 };
  const { rows } = await database.query(`
    select
      metadata->>'photographerTaskId' as task_id,
      count(*)::integer as total,
      count(*) filter (where processing_status in ('completed','skipped_duplicate'))::integer as ready,
      count(*) filter (
        where processing_status = 'failed'
           or classification_status = 'failed'
           or embedding_status = 'failed'
      )::integer as failed,
      count(*) filter (where classification_status = 'review')::integer as needs_review
    from public.media
    where metadata ? 'photographerTaskId'
    group by metadata->>'photographerTaskId'
  `);
  let updated = 0;
  for (const row of rows) {
    const task = listRows('photographer_tasks', { filters: [{ column: 'id', value: row.task_id }], single: true }).data;
    if (!task || ['approved', 'completed', 'cancelled', 'archived'].includes(String(task.status))) continue;
    const total = Number(row.total || 0);
    const ready = Number(row.ready || 0);
    const failed = Number(row.failed || 0);
    const needsReview = Number(row.needs_review || 0);
    const status = failed > 0 && ready === 0
      ? 'failed'
      : ready === total && needsReview === 0
        ? 'ready'
        : ready > 0 || needsReview > 0 || failed > 0
          ? 'partially_ready'
          : 'processing';
    updateRows('photographer_tasks', [{ column: 'id', value: task.id }], {
      status,
      updatedAt: new Date().toISOString()
    });
    updated += 1;
  }
  return { updated };
}

async function runCycle() {
  const startedAt = new Date().toISOString();
  console.log(JSON.stringify({ worker: 'media-embedding-scheduler', event: 'cycle_started', startedAt }));

  const photographerIngestion = await ingestCompletedPhotographerUploads(workerConfig.sync.limit);
  console.log(JSON.stringify({
    worker: 'media-embedding-scheduler',
    event: 'photographer_upload_ingestion_completed',
    ...photographerIngestion,
  }));

  const syncResult = await syncOneDriveMediaToPostgres(workerConfig.sync);
  console.log(JSON.stringify({
    worker: 'media-embedding-scheduler',
    event: 'onedrive_sync_completed',
    importedCount: syncResult.importedCount,
    skippedCount: syncResult.skippedCount,
    visitedFolderCount: syncResult.visitedFolderCount,
  }));

  const yoloResult = await runYoloBackfill(workerConfig.yolo);
  console.log(JSON.stringify({
    worker: 'media-embedding-scheduler',
    event: 'yolo_backfill_completed',
    ...yoloResult,
  }));

  const embeddingResult = await runEmbeddingBackfill({ ...workerConfig.embeddings, quiet: true });
  console.log(JSON.stringify({
    worker: 'media-embedding-scheduler',
    event: 'embedding_backfill_completed',
    ...embeddingResult,
  }));

  const taskStates = await refreshPhotographerTaskProcessingState();
  console.log(JSON.stringify({
    worker: 'media-embedding-scheduler',
    event: 'photographer_task_states_refreshed',
    ...taskStates,
  }));
}

async function main() {
  try {
    const health = await getEmbeddingHealth();
    const probe = await embedText('production readiness probe');
    console.log(JSON.stringify({
      worker: 'media-embedding-scheduler',
      event: 'clip_readiness_succeeded',
      modelName: health.modelName,
      modelVersion: health.modelVersion,
      dimensions: health.dimensions,
      embeddingLength: probe.embedding.length,
    }));
  } catch (error) {
    console.error(JSON.stringify({
      worker: 'media-embedding-scheduler',
      event: 'clip_readiness_failed',
      error: error.message,
      code: error.code,
      cause: error.cause?.message,
      causeCode: error.cause?.code,
      attempts: Array.isArray(error.cause?.errors)
        ? error.cause.errors.map((cause) => ({ code: cause.code, address: cause.address, port: cause.port }))
        : undefined,
    }));
  }
  await runCycle();
  if (booleanEnv('MEDIA_WORKER_RUN_ONCE', false)) return;

  let currentCycle = Promise.resolve();
  const intervalId = setInterval(() => {
    currentCycle = runCycle().catch((error) => {
      console.error(JSON.stringify({
        worker: 'media-embedding-scheduler',
        event: 'cycle_failed',
        error: error.message,
        code: error.code,
      }));
    });
  }, workerConfig.intervalMs);

  registerGracefulShutdown({
    name: 'media-embedding-scheduler',
    onShutdown: async () => {
      clearInterval(intervalId);
      await currentCycle;
    }
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
