import {
  ingestOneDriveMediaItem,
  normalizePhotographerWorkflowIds,
} from './oneDriveMediaIngestion.service.js';
import { markOneDriveMediaWorkflowDeleted } from '../db/repositories/media.repository.js';
import { listRows, updateRows } from './dataStore.service.js';

function selectedIdSet(values) {
  return new Set((Array.isArray(values) ? values : []).map(String));
}

function mediaFileUnavailable(file) {
  const status = String(file?.upload_status || '').toLowerCase();
  return !file
    || Boolean(file.deleted_at || file.superseded_at)
    || status !== 'completed';
}

function currentIngestionPayload(event, file) {
  const workflowEvent = listRows('events', {
    filters: [{ column: 'id', value: file.event_id }],
    single: true,
  }).data;
  const identity = normalizePhotographerWorkflowIds({
    eventId: file.event_id,
    clientId: workflowEvent?.clientId || event.payload?.clientId,
    publicEventId: workflowEvent?.publicEventId || event.payload?.publicEventId,
    publicClientId: workflowEvent?.publicClientId || event.payload?.publicClientId,
  });
  return {
    ...identity,
    mediaFileId: file.id,
    photographerTaskId: event.payload?.photographerTaskId || null,
    submissionId: file.submission_id,
    categoryKey: file.category_key,
    driveId: file.drive_id,
    driveItemId: file.drive_item_id,
    parentDriveItemId: file.parent_drive_item_id,
    fileName: file.stored_filename,
    originalFileName: file.original_filename,
    extension: file.extension,
    fileSizeBytes: file.file_size_bytes,
    mimeType: file.mime_type,
    uploadedAt: file.uploaded_at,
  };
}

export function cancelPendingPhotographerMediaIngestion(mediaId, reason = 'Media removed before processing.') {
  const timestamp = new Date().toISOString();
  const events = listRows('storage_events').data.filter((event) => (
    event.type === 'IMAGE_STORAGE_COMPLETED'
    && !event.processed_at
    && !['cancelled', 'completed'].includes(String(event.status || '').toLowerCase())
    && String(event.payload?.mediaFileId || '') === String(mediaId)
  ));
  for (const event of events) {
    updateRows('storage_events', [{ column: 'id', value: event.id }], {
      status: 'cancelled',
      processed_at: timestamp,
      processing_error: reason,
    });
  }
  return events.length;
}

export function updatePendingPhotographerMediaCategory(mediaId, categoryKey) {
  const events = listRows('storage_events').data.filter((event) => (
    event.type === 'IMAGE_STORAGE_COMPLETED'
    && !event.processed_at
    && !['cancelled', 'completed'].includes(String(event.status || '').toLowerCase())
    && String(event.payload?.mediaFileId || '') === String(mediaId)
  ));
  for (const event of events) {
    updateRows('storage_events', [{ column: 'id', value: event.id }], {
      payload: { ...(event.payload || {}), categoryKey },
    });
  }
  return events.length;
}

export async function ingestCompletedPhotographerUploads({
  limit = 100,
  mediaIds = [],
  taskId = '',
  ingest = ingestOneDriveMediaItem,
} = {}) {
  const ids = selectedIdSet(mediaIds);
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 100));
  const events = listRows('storage_events').data
    .filter((event) => (
      event.type === 'IMAGE_STORAGE_COMPLETED'
      && !event.processed_at
      && !['cancelled', 'completed'].includes(String(event.status || '').toLowerCase())
      && (!taskId || String(event.payload?.photographerTaskId || '') === String(taskId))
      && (!ids.size || ids.has(String(event.payload?.mediaFileId || '')))
    ))
    .slice(0, safeLimit);
  let completed = 0;
  let failed = 0;
  let cancelled = 0;
  for (const event of events) {
    const file = listRows('media_files', {
      filters: [{ column: 'id', value: event.payload?.mediaFileId }],
      single: true,
    }).data;
    if (mediaFileUnavailable(file)) {
      cancelPendingPhotographerMediaIngestion(event.payload?.mediaFileId, 'Media was removed before processing.');
      cancelled += 1;
      continue;
    }
    const payload = currentIngestionPayload(event, file);
    try {
      const media = await ingest(payload);
      if (!media?.id) throw new Error('Media ingestion did not return a persisted media record.');
      const latestFile = listRows('media_files', { filters: [{ column: 'id', value: file.id }], single: true }).data;
      const latestEvent = listRows('storage_events', { filters: [{ column: 'id', value: event.id }], single: true }).data;
      if (mediaFileUnavailable(latestFile) || String(latestEvent?.status || '').toLowerCase() === 'cancelled') {
        await markOneDriveMediaWorkflowDeleted({ driveId: payload.driveId, itemId: payload.driveItemId });
        cancelPendingPhotographerMediaIngestion(file.id, 'Media was removed while processing.');
        cancelled += 1;
        continue;
      }
      updateRows('storage_events', [{ column: 'id', value: event.id }], {
        payload,
        status: 'completed',
        processed_at: new Date().toISOString(),
        processing_error: '',
      });
      updateRows('media_files', [{ column: 'id', value: file.id }], {
        sync_status: 'synced',
        processing_status: String(media?.processing_status || 'QUEUED').toUpperCase(),
        classification_status: String(media?.classification_status || 'PENDING').toUpperCase(),
        updated_at: new Date().toISOString(),
      });
      completed += 1;
    } catch (error) {
      updateRows('storage_events', [{ column: 'id', value: event.id }], {
        status: 'failed',
        processing_attempts: Number(event.processing_attempts || 0) + 1,
        processing_error: String(error?.message || error).slice(0, 2000),
      });
      failed += 1;
    }
  }
  return { queued: events.length, completed, failed, cancelled };
}
