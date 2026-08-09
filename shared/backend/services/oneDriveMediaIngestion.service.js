import crypto from 'crypto';
import { searchOneDriveMedia } from './oneDriveMediaSearch.service.js';
import { upsertOneDriveMediaMetadata } from '../db/repositories/media.repository.js';
import { getItemContentBuffer } from './graphDrive.service.js';

function clean(value = '') {
  return String(value || '').trim();
}

function uuidOrNull(value) {
  const candidate = clean(value);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidate) ? candidate : null;
}

export function normalizePhotographerWorkflowIds(input = {}) {
  const workflowEventId = input.workflowEventId ?? input.eventId ?? null;
  const workflowClientId = input.workflowClientId ?? input.clientId ?? null;
  return {
    eventId: uuidOrNull(input.publicEventId),
    clientId: uuidOrNull(input.publicClientId),
    workflowEventId: workflowEventId === null || workflowEventId === undefined ? null : String(workflowEventId),
    workflowClientId: workflowClientId === null || workflowClientId === undefined ? null : String(workflowClientId),
  };
}

function isImage(item = {}) {
  return item.type === 'image' && String(item.mimeType || '').toLowerCase().startsWith('image/');
}

function toMediaInput(item = {}, driveId) {
  const extension = String(item.name || '').match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || null;
  return {
    oneDriveDriveId: driveId,
    oneDriveItemId: item.id,
    oneDriveParentId: item.folderId || null,
    folderId: item.folderId || null,
    folderPath: item.folderPath || null,
    fileName: item.name,
    extension,
    mimeType: item.mimeType || null,
    fileSize: item.size || null,
    uploadedAt: item.createdAt || null,
    metadata: {
      source: 'onedrive-search',
      webUrl: item.webUrl || '',
      thumbnailUrl: item.thumbnailUrl || '',
      event: item.event || '',
      category: item.category || '',
      location: item.location || '',
      date: item.date || '',
      modifiedAt: item.modifiedAt || '',
    },
  };
}

async function hashOriginalOneDriveContent(driveId, itemId) {
  const startedAt = performance.now();
  const body = await getItemContentBuffer(driveId, itemId);
  const downloadMs = performance.now() - startedAt;
  const hashStartedAt = performance.now();
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  return {
    sha256,
    downloadMs,
    hashMs: performance.now() - hashStartedAt,
    bytes: body.length,
  };
}

export async function ingestOneDriveMediaItem(input = {}) {
  const driveId = clean(input.oneDriveDriveId || input.driveId);
  const itemId = clean(input.oneDriveItemId || input.driveItemId);
  if (!driveId || !itemId) throw new Error('OneDrive drive and item IDs are required for targeted media ingestion.');
  const identity = normalizePhotographerWorkflowIds(input);
  const hashed = await hashOriginalOneDriveContent(driveId, itemId);
  return upsertOneDriveMediaMetadata({
    eventId: identity.eventId,
    clientId: identity.clientId,
    oneDriveDriveId: driveId,
    oneDriveItemId: itemId,
    oneDriveParentId: input.oneDriveParentId || input.parentDriveItemId || null,
    folderId: input.folderId || input.parentDriveItemId || null,
    folderPath: input.folderPath || null,
    fileName: input.fileName || input.originalFileName || itemId,
    extension: input.extension || String(input.fileName || '').match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase() || null,
    mimeType: input.mimeType || null,
    fileSize: input.fileSizeBytes || null,
    uploadedAt: input.uploadedAt || new Date().toISOString(),
    sha256: hashed.sha256,
    requestId: input.requestId || input.uploadRequestId || null,
    taskId: input.taskId || input.photographerTaskId || null,
    mediaPhase: input.mediaPhase || (input.preEvent ? 'pre_event' : 'post_event'),
    mediaGroup: input.mediaGroup || (['setup', 'general'].includes(String(input.categoryKey || '').toLowerCase()) ? String(input.categoryKey).toLowerCase() : null),
    mediaType: input.mediaType || (String(input.mimeType || '').startsWith('video/') ? 'video' : 'photo'),
    metadata: {
      source: 'photographer-upload',
      photographerTaskId: input.photographerTaskId || null,
      submissionId: input.submissionId || null,
      workflowMediaFileId: input.mediaFileId || null,
      workflowEventId: identity.workflowEventId,
      workflowClientId: identity.workflowClientId,
      intakeCategory: input.categoryKey || null,
      originalFileName: input.originalFileName || input.fileName || '',
      contentBytes: hashed.bytes,
    },
  });
}

export async function syncOneDriveMediaToPostgres({
  q = '',
  folderId = '',
  category = '',
  date = '',
  limit = 100,
  maxPages = 1,
  recursive = false,
  maxFolders = 100,
  dryRun = true,
} = {}) {
  const pageLimit = Math.min(100, Math.max(1, Number(limit) || 100));
  const pageCount = Math.min(25, Math.max(1, Number(maxPages) || 1));
  const folderLimit = Math.min(1000, Math.max(1, Number(maxFolders) || 100));
  const imported = [];
  const skipped = [];
  const metrics = {
    downloadedBytes: 0,
    downloadMs: 0,
    sha256Ms: 0,
    databaseWriteMs: 0,
  };
  let duplicatesSkipped = 0;
  const folders = [clean(folderId)];
  const visitedFolders = new Set();

  while (folders.length && visitedFolders.size < folderLimit) {
    const currentFolderId = folders.shift() || '';
    if (visitedFolders.has(currentFolderId)) continue;
    visitedFolders.add(currentFolderId);
    let cursor = '';

    for (let page = 0; page < pageCount; page += 1) {
      const result = await searchOneDriveMedia({
        q: clean(q),
        folderId: currentFolderId,
        category: clean(category),
        date: clean(date),
        limit: pageLimit,
        cursor,
      });

      for (const item of result.items || []) {
        if (item.type === 'folder') {
          if (recursive && item.id) folders.push(item.id);
          skipped.push({ id: item.id, name: item.name, reason: 'folder' });
          continue;
        }
        if (!isImage(item)) {
          skipped.push({ id: item.id, name: item.name, reason: 'not_image' });
          continue;
        }
        const driveId = item.driveId || item.parentReference?.driveId || result.driveId;
        if (!driveId) {
          skipped.push({ id: item.id, name: item.name, reason: 'missing_drive_id' });
          continue;
        }

        const input = toMediaInput(item, driveId);
        if (dryRun) {
          imported.push({ ...input, dryRun: true });
          continue;
        }

        try {
          const hashed = await hashOriginalOneDriveContent(driveId, item.id);
          input.sha256 = hashed.sha256;
          input.metadata = {
            ...input.metadata,
            sha256: hashed.sha256,
            contentBytes: hashed.bytes,
          };
          metrics.downloadedBytes += hashed.bytes;
          metrics.downloadMs += hashed.downloadMs;
          metrics.sha256Ms += hashed.hashMs;
          const writeStartedAt = performance.now();
          const row = await upsertOneDriveMediaMetadata(input);
          metrics.databaseWriteMs += performance.now() - writeStartedAt;
          if (row.duplicate_of_media_id) duplicatesSkipped += 1;
          imported.push(row);
        } catch (error) {
          skipped.push({
            id: item.id,
            name: item.name,
            reason: error.code || 'ingestion_failed',
            message: error.message,
          });
        }
      }

      cursor = result.nextCursor || '';
      if (!cursor) break;
    }
  }

  return {
    dryRun,
    visitedFolderCount: visitedFolders.size,
    importedCount: imported.length,
    skippedCount: skipped.length,
    duplicatesSkipped,
    metrics: Object.fromEntries(
      Object.entries(metrics).map(([key, value]) => [key, Math.round(value * 100) / 100]),
    ),
    imported,
    skipped,
  };
}
