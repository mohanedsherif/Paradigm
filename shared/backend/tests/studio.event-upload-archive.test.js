import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-studio-event-upload-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';
process.env.STORAGE_ENCRYPTION_KEY = 'studio-event-upload-test-encryption-key';

const { insertRows, listRows } = await import('../services/dataStore.service.js');
const { createStudioEventUpload, uploadStudioEventFileChunk } = await import('../services/studioEventUpload.service.js');
const { archiveOneDriveMedia, getStudioMediaPreviewUrl, listStudioArchive, restoreStudioMedia } = await import('../services/studioPortal.service.js');

const employee = listRows('users', { filters: [{ column: 'id', value: 2 }], single: true }).data;
const event = insertRows('events', {
  id: 'studio-upload-event',
  clientId: 'client-001',
  name: 'Upload Test Event',
  eventDate: '2026-08-05',
  location: 'New Cairo',
  status: 'active'
}).data[0];
insertRows('studio_event_assignments', { eventId: event.id, userId: employee.id, assignedAt: new Date().toISOString() });

after(() => {
  if (fs.existsSync(databaseFile)) fs.rmSync(databaseFile, { force: true });
});

function fakeStorage() {
  const folders = [];
  return {
    folders,
    async testConnection() { return { drive: { id: 'drive-1' }, rootItem: { id: 'root-1' } }; },
    async ensureFolderPath(_driveId, _rootId, segments) {
      folders.push(...segments);
      return segments.map((name, index) => ({ id: `base-${index}`, name }));
    },
    async ensureFolder(_driveId, parentId, name) {
      folders.push(name);
      return { id: `folder-${name.replaceAll(' ', '-').toLowerCase()}`, name, parentReference: { id: parentId } };
    },
    async createUploadSession() { return { uploadUrl: 'https://upload.example/session', expirationDateTime: '2026-08-06T00:00:00.000Z' }; },
    async uploadChunk(_url, body, { total }) {
      assert.equal(body.byteLength, total);
      return { completed: true, item: { id: `item-${Math.random()}`, webUrl: 'https://onedrive.example/item', parentReference: { id: 'uploaded-parent' } } };
    },
    async getItem(_driveId, itemId) {
      return { id: itemId, name: 'saved-photo.jpg', size: 12, webUrl: 'https://onedrive.example/saved-photo', file: { mimeType: 'image/jpeg' }, parentReference: { id: 'saved-parent' } };
    },
    async getPreview() { return 'https://download.example/temporary-preview'; }
  };
}

test('Studio employee direct upload files images by category and videos in Event Video', async () => {
  const storageService = fakeStorage();
  const initialized = await createStudioEventUpload({
    eventId: event.id,
    name: 'Mixed event upload',
    idempotencyKey: 'mixed-event-upload-key',
    files: [
      { fileName: 'podium.jpg', fileType: 'image/jpeg', fileSize: 3, categoryId: 'default-podium' },
      { fileName: 'highlights.mp4', fileType: 'video/mp4', fileSize: 3 }
    ]
  }, employee, { storageService });

  assert.deepEqual(initialized.files.map((file) => file.destination), ['Podium', 'Event Video']);
  assert.ok(storageService.folders.includes('Podium'));
  assert.ok(storageService.folders.includes('Event Video'));

  for (const file of initialized.files) {
    const completed = await uploadStudioEventFileChunk(initialized.batch.id, file.id, {
      start: 0,
      total: 3,
      chunkData: 'data:application/octet-stream;base64,YWJj'
    }, employee, { storageService });
    assert.equal(completed.completed, true);
  }

  const assets = listRows('studio_media_assets').data.filter((item) => String(item.uploadBatchId) === String(initialized.batch.id));
  assert.equal(assets.length, 2);
  assert.ok(assets.every((item) => item.uploadStatus === 'completed' && item.oneDriveItemId));
  const batch = listRows('studio_upload_batches', { filters: [{ column: 'id', value: initialized.batch.id }], single: true }).data;
  assert.equal(batch.status, 'completed');
  assert.equal(batch.completedFiles, 2);
});

test('Studio employee can save verified OneDrive media, preview it in Archive, and restore it', async () => {
  const storageService = fakeStorage();
  const archived = await archiveOneDriveMedia({
    driveId: 'drive-1',
    itemId: 'saved-item',
    event: 'Saved Event',
    category: 'Backdrop',
    folderPath: '/Events/Saved Event/Backdrop'
  }, employee, { storageService });

  assert.ok(archived.archivedAt);
  assert.equal(archived.favorite, true);
  assert.equal(archived.previewUrl, `/api/studio/media/${archived.id}/preview`);
  assert.ok(listStudioArchive(employee).some((item) => String(item.id) === String(archived.id)));
  assert.equal(await getStudioMediaPreviewUrl(archived.id, employee, { storageService }), 'https://download.example/temporary-preview');

  const restored = restoreStudioMedia(archived.id, employee);
  assert.equal(restored.archivedAt, null);
  assert.equal(restored.favorite, false);
  assert.equal(listStudioArchive(employee).some((item) => String(item.id) === String(archived.id)), false);
});
