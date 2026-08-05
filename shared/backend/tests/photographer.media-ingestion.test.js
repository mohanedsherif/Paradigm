import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-photographer-ingestion-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';

const { insertRows, listRows, updateRows } = await import('../services/dataStore.service.js');
const {
  cancelPendingPhotographerMediaIngestion,
  ingestCompletedPhotographerUploads,
  updatePendingPhotographerMediaCategory,
} = await import('../services/photographerMediaIngestion.service.js');
const { normalizePhotographerWorkflowIds } = await import('../services/oneDriveMediaIngestion.service.js');
const {
  getAccountManagerPhotographerTask,
  redetectAccountManagerPhotographyMedia,
  removeAccountManagerPhotographyMedia,
} = await import('../services/accountManagerCommercial.service.js');
const { actorCanAccessMedia } = await import('../services/mediaAccess.service.js');
const { getAccountManagerMediaAccess } = await import('../services/accountManagerCore.service.js');

after(() => {
  fs.rmSync(databaseFile, { force: true });
});

test('workflow identifiers never become public UUID foreign keys without an explicit mapping', () => {
  const workflowUuid = '11111111-1111-4111-8111-111111111111';
  assert.deepEqual(normalizePhotographerWorkflowIds({ eventId: workflowUuid, clientId: 'client-workflow' }), {
    eventId: null,
    clientId: null,
    workflowEventId: workflowUuid,
    workflowClientId: 'client-workflow',
  });
  assert.equal(normalizePhotographerWorkflowIds({ publicEventId: workflowUuid }).eventId, workflowUuid);
});

test('tombstoned media stays inaccessible even if a stale ingest marks its status active', () => {
  assert.equal(actorCanAccessMedia({ status: 'ACTIVE', source_status: 'deleted' }, { role: 'super_admin', permissions: ['*'] }), false);
});

function mediaFile(overrides = {}) {
  return insertRows('media_files', {
    submission_id: 'submission-ingestion',
    event_id: 'event-ingestion',
    category_key: 'general',
    drive_id: 'drive-ingestion',
    drive_item_id: 'item-ingestion',
    parent_drive_item_id: 'folder-general',
    stored_filename: 'stored-photo.jpg',
    original_filename: 'Original Photo.jpg',
    extension: 'jpg',
    mime_type: 'image/jpeg',
    file_size_bytes: 4096,
    upload_status: 'completed',
    uploaded_at: new Date().toISOString(),
    ...overrides,
  }).data[0];
}

function storageEvent(file, overrides = {}) {
  return insertRows('storage_events', {
    type: 'IMAGE_STORAGE_COMPLETED',
    status: 'pending',
    processed_at: null,
    payload: {
      mediaFileId: file.id,
      photographerTaskId: 'task-ingestion',
      clientId: 'client-ingestion',
      categoryKey: 'setup',
      driveId: file.drive_id,
      driveItemId: file.drive_item_id,
    },
    ...overrides,
  }).data[0];
}

test('selected photographer uploads ingest with current media metadata and mark the queue complete', async () => {
  const file = mediaFile();
  const event = storageEvent(file);
  let received;

  const result = await ingestCompletedPhotographerUploads({
    taskId: 'task-ingestion',
    mediaIds: [file.id],
    ingest: async (payload) => {
      received = payload;
      return { id: 'media-ingested', processing_status: 'queued', classification_status: 'pending' };
    },
  });

  assert.deepEqual(result, { queued: 1, completed: 1, failed: 0, cancelled: 0 });
  assert.equal(received.categoryKey, 'general');
  assert.equal(received.originalFileName, file.original_filename);
  assert.equal(received.eventId, null);
  assert.equal(received.clientId, null);
  assert.equal(received.workflowEventId, 'event-ingestion');
  assert.equal(received.workflowClientId, 'client-ingestion');
  const storedEvent = listRows('storage_events', { filters: [{ column: 'id', value: event.id }], single: true }).data;
  const storedFile = listRows('media_files', { filters: [{ column: 'id', value: file.id }], single: true }).data;
  assert.equal(storedEvent.status, 'completed');
  assert.ok(storedEvent.processed_at);
  assert.equal(storedEvent.payload.categoryKey, 'general');
  assert.equal(storedFile.sync_status, 'synced');
});

test('removed photographer media is cancelled instead of being ingested later', async () => {
  const file = mediaFile({ drive_item_id: 'item-deleted', upload_status: 'deleted' });
  const event = storageEvent(file);
  let called = false;

  const result = await ingestCompletedPhotographerUploads({
    taskId: 'task-ingestion',
    mediaIds: [file.id],
    ingest: async () => { called = true; },
  });

  assert.equal(called, false);
  assert.deepEqual(result, { queued: 1, completed: 0, failed: 0, cancelled: 1 });
  const stored = listRows('storage_events', { filters: [{ column: 'id', value: event.id }], single: true }).data;
  assert.equal(stored.status, 'cancelled');
  assert.ok(stored.processed_at);
});

test('media removed during ingestion is not marked synced afterward', async () => {
  const file = mediaFile({ drive_item_id: 'item-removed-during-ingestion' });
  const event = storageEvent(file);
  const result = await ingestCompletedPhotographerUploads({
    taskId: 'task-ingestion',
    mediaIds: [file.id],
    ingest: async () => {
      updateRows('media_files', [{ column: 'id', value: file.id }], { upload_status: 'deleted', deleted_at: new Date().toISOString() });
      cancelPendingPhotographerMediaIngestion(file.id);
      return { id: 'media-removed-during-ingestion' };
    },
  });

  assert.deepEqual(result, { queued: 1, completed: 0, failed: 0, cancelled: 1 });
  const storedEvent = listRows('storage_events', { filters: [{ column: 'id', value: event.id }], single: true }).data;
  const storedFile = listRows('media_files', { filters: [{ column: 'id', value: file.id }], single: true }).data;
  assert.equal(storedEvent.status, 'cancelled');
  assert.notEqual(storedFile.sync_status, 'synced');
});

test('pending queue metadata follows category edits and explicit cancellation', () => {
  const file = mediaFile({ drive_item_id: 'item-category-update' });
  const event = storageEvent(file);
  assert.equal(updatePendingPhotographerMediaCategory(file.id, 'details'), 1);
  let stored = listRows('storage_events', { filters: [{ column: 'id', value: event.id }], single: true }).data;
  assert.equal(stored.payload.categoryKey, 'details');
  assert.equal(cancelPendingPhotographerMediaIngestion(file.id), 1);
  stored = listRows('storage_events', { filters: [{ column: 'id', value: event.id }], single: true }).data;
  assert.equal(stored.status, 'cancelled');
});

function editableTaskFixture(suffix, status = 'am_editing') {
  const event = insertRows('events', { id: `event-${suffix}`, clientId: `client-${suffix}`, name: `Event ${suffix}` }).data[0];
  const task = insertRows('photographer_tasks', { id: `task-${suffix}`, eventId: event.id, clientId: event.clientId, assignedBy: 1, status, taskNumber: `PHT-${suffix}` }).data[0];
  const request = insertRows('photographer_upload_requests', { photographer_task_id: task.id, event_id: event.id }).data[0];
  const submission = insertRows('photographer_submissions', { upload_request_id: request.id, event_id: event.id, upload_status: 'completed' }).data[0];
  const file = mediaFile({
    submission_id: submission.id,
    event_id: event.id,
    drive_item_id: `item-${suffix}`,
    original_filename: `${suffix}.jpg`,
  });
  return { actor: { id: 1, role: 'super_admin' }, event, task, file };
}

test('gallery redetection ingests selected media and rejects partial AI failures', async () => {
  const { actor, task, file } = editableTaskFixture('redetect');
  const options = {
    ingestCompletedPhotographerUploads: async ({ taskId, mediaIds }) => {
      assert.equal(taskId, task.id);
      assert.deepEqual(mediaIds, [file.id]);
      return { queued: 1, completed: 1, failed: 0, cancelled: 0 };
    },
    findActiveMediaByOneDriveLocation: async (driveId, itemId) => {
      assert.equal(driveId, file.drive_id);
      assert.equal(itemId, file.drive_item_id);
      return { id: 'media-redetect' };
    },
    runYoloForMedia: async () => ({ scanned: 1, completed: 1, review: 0, failed: 0, detectionsStored: 1, yoloMs: 1 }),
    getAccountManagerPhotographerTaskWithAi: async () => ({ taskNumber: task.taskNumber, media: [] }),
  };

  const result = await redetectAccountManagerPhotographyMedia(actor, task.id, { mediaIds: [file.id] }, options);
  assert.equal(result.redetect.scanned, 1);
  assert.equal(result.redetect.ingestion.completed, 1);

  await assert.rejects(
    redetectAccountManagerPhotographyMedia(actor, task.id, { mediaIds: [file.id] }, {
      ...options,
      runYoloForMedia: async () => ({ scanned: 1, completed: 0, review: 0, failed: 1 }),
    }),
    (error) => error.code === 'AI_DETECTION_FAILED' && error.status === 502,
  );
});

test('photography gallery preview URLs resolve through the raw media access route', async () => {
  const { actor, task, file } = editableTaskFixture('preview');
  const dto = getAccountManagerPhotographerTask(actor, task.id);
  const media = dto.media.find((item) => String(item.id) === String(file.id));
  assert.ok(media.previewUrl);
  const encodedRawId = media.previewUrl.match(/\/media\/([^/]+)\/preview$/)[1];
  assert.equal(decodeURIComponent(encodedRawId), `raw:${file.id}`);
  const reference = await getAccountManagerMediaAccess(actor, decodeURIComponent(encodedRawId), 'preview', {
    storageService: { getPreview: async (driveId, itemId) => { assert.equal(driveId, file.drive_id); assert.equal(itemId, file.drive_item_id); return 'https://onedrive.example/preview'; } },
  });
  assert.equal(reference.url, 'https://onedrive.example/preview');
});

test('photography gallery preview URLs are not generated for media that has not finished uploading', () => {
  const { actor, task, file } = editableTaskFixture('preview-incomplete');
  const pendingFile = mediaFile({
    submission_id: file.submission_id,
    event_id: file.event_id,
    drive_item_id: 'item-preview-incomplete',
    original_filename: 'preview-incomplete.jpg',
    upload_status: 'uploading',
  });
  const dto = getAccountManagerPhotographerTask(actor, task.id);
  const media = dto.media.find((item) => String(item.id) === String(pendingFile.id));
  assert.ok(media, 'in-progress upload should still be visible in the gallery');
  assert.equal(media.previewUrl, null);
});

test('gallery mutations reject locked or already-removed media', async () => {
  const locked = editableTaskFixture('locked', 'ready');
  await assert.rejects(
    redetectAccountManagerPhotographyMedia(locked.actor, locked.task.id, { mediaIds: [locked.file.id] }, {}),
    (error) => error.code === 'PHOTOGRAPHY_GALLERY_LOCKED' && error.status === 409,
  );

  const editable = editableTaskFixture('remove-once');
  const removed = await removeAccountManagerPhotographyMedia(editable.actor, editable.task.id, { mediaIds: [editable.file.id] });
  assert.equal(removed.media.length, 1);
  await assert.rejects(
    removeAccountManagerPhotographyMedia(editable.actor, editable.task.id, { mediaIds: [editable.file.id] }),
    (error) => error.code === 'MEDIA_NOT_FOUND' && error.status === 404,
  );
});
