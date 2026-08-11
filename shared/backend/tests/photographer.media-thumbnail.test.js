import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-media-thumbnail-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';

const { insertRows } = await import('../services/dataStore.service.js');
const { MockStorageService } = await import('../services/storage/MockStorageService.js');
const { getAccountManagerPhotographyMediaThumbnail } = await import('../services/accountManagerCommercial.service.js');

after(() => fs.rmSync(databaseFile, { force: true }));

function seedTaskWithMedia({ taskId, mediaId, withDriveReference = true } = {}) {
  insertRows('clients', { id: `${taskId}-client`, name: 'Thumbnail Client' });
  insertRows('events', { id: `${taskId}-event`, clientId: `${taskId}-client`, name: 'Thumbnail Event', eventDate: '2026-08-20', location: 'Cairo' });
  insertRows('photographer_tasks', { id: taskId, clientId: `${taskId}-client`, eventId: `${taskId}-event`, status: 'under_review', eventDate: '2026-08-20', location: 'Cairo' });
  insertRows('photographer_upload_requests', { id: `${taskId}-request`, photographer_task_id: taskId });
  insertRows('photographer_submissions', { id: `${taskId}-submission`, upload_request_id: `${taskId}-request` });
  insertRows('media_files', {
    id: mediaId,
    submission_id: `${taskId}-submission`,
    drive_id: withDriveReference ? 'mock-drive' : '',
    drive_item_id: withDriveReference ? 'mock-item' : '',
    original_filename: 'thumb-test.jpg',
    stored_filename: 'thumb-test.jpg',
    upload_status: 'completed',
    category_key: 'setup',
  });
}

test('authorized user retrieves a thumbnail URL for an owned task', async () => {
  seedTaskWithMedia({ taskId: 'thumb-task-1', mediaId: 'thumb-media-1' });
  const actor = { id: 'thumb-admin', role: 'super_admin', permissions: ['*'] };
  const storage = { getThumbnail: async () => [{ id: 'mock', small: { url: 'https://graph.example/small' }, medium: { url: 'https://graph.example/medium' }, large: { url: 'https://graph.example/large' } }] };
  const result = await getAccountManagerPhotographyMediaThumbnail(actor, 'thumb-task-1', 'thumb-media-1', 'medium', { storageService: storage });
  assert.equal(result.url, 'https://graph.example/medium');
});

test('unauthorized actor is rejected before any thumbnail lookup happens', async () => {
  seedTaskWithMedia({ taskId: 'thumb-task-2', mediaId: 'thumb-media-2' });
  const outsider = { id: 'outsider', role: 'account_manager', permissions: ['account_manager.photographer_tasks.manage'] };
  let called = false;
  const storage = { getThumbnail: async () => { called = true; return []; } };
  await assert.rejects(
    () => getAccountManagerPhotographyMediaThumbnail(outsider, 'thumb-task-2', 'thumb-media-2', 'medium', { storageService: storage }),
  );
  assert.equal(called, false, 'the storage provider must never be queried for an unauthorized actor');
});

test('a Graph thumbnail failure degrades to a controlled THUMBNAIL_UNAVAILABLE response, not an unhandled 500', async () => {
  seedTaskWithMedia({ taskId: 'thumb-task-3', mediaId: 'thumb-media-3' });
  const actor = { id: 'thumb-admin-3', role: 'super_admin', permissions: ['*'] };
  const failingStorage = { getThumbnail: async () => { throw new Error('Graph is unavailable'); } };
  await assert.rejects(
    () => getAccountManagerPhotographyMediaThumbnail(actor, 'thumb-task-3', 'thumb-media-3', 'medium', { storageService: failingStorage }),
    (error) => error.code === 'THUMBNAIL_UNAVAILABLE' && error.status === 404,
  );

  const emptyStorage = { getThumbnail: async () => [] };
  await assert.rejects(
    () => getAccountManagerPhotographyMediaThumbnail(actor, 'thumb-task-3', 'thumb-media-3', 'medium', { storageService: emptyStorage }),
    (error) => error.code === 'THUMBNAIL_UNAVAILABLE',
  );
});

test('a MockStorageService-backed thumbnail request works end to end for a real uploaded item', async () => {
  seedTaskWithMedia({ taskId: 'thumb-task-4', mediaId: 'thumb-media-4', withDriveReference: false });
  const actor = { id: 'thumb-admin-4', role: 'super_admin', permissions: ['*'] };
  const storage = new MockStorageService();
  const inspection = await storage.ensureRootFolder();
  const staging = await storage.ensureFolder(inspection.drive.id, inspection.targetRoot.id, 'Staging');
  const uploaded = await storage.uploadSmallFile(inspection.drive.id, staging.id, 'thumb-real.jpg', Buffer.from('image'));
  insertRows('media_files', {
    id: 'thumb-media-4b', submission_id: 'thumb-task-4-submission', drive_id: inspection.drive.id, drive_item_id: uploaded.id,
    original_filename: 'thumb-real.jpg', stored_filename: 'thumb-real.jpg', upload_status: 'completed', category_key: 'setup',
  });
  const result = await getAccountManagerPhotographyMediaThumbnail(actor, 'thumb-task-4', 'thumb-media-4b', 'medium', { storageService: storage });
  assert.match(result.url, /thumbnail=medium/);
});
