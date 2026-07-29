#!/usr/bin/env node
import '../config/env.js';
import { syncOneDriveMediaToPostgres } from '../services/oneDriveMediaIngestion.service.js';
import { runEmbeddingBackfill } from '../scripts/media-embeddings-cli.js';
import { runYoloBackfill } from '../services/yoloProcessing.service.js';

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
  intervalMs: numberEnv('MEDIA_WORKER_INTERVAL_MS', 60 * 60 * 1000),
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

async function runCycle() {
  const startedAt = new Date().toISOString();
  console.log(JSON.stringify({ worker: 'media-embedding-scheduler', event: 'cycle_started', startedAt }));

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
}

async function main() {
  await runCycle();
  if (booleanEnv('MEDIA_WORKER_RUN_ONCE', false)) return;

  setInterval(() => {
    runCycle().catch((error) => {
      console.error(JSON.stringify({
        worker: 'media-embedding-scheduler',
        event: 'cycle_failed',
        error: error.message,
        code: error.code,
      }));
    });
  }, workerConfig.intervalMs);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
