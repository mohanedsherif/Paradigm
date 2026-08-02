import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-am-media-access-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';

const { insertRows } = await import('../services/localDatabase.service.js');
const { getAccountManagerMediaAccess } = await import('../services/accountManagerCore.service.js');

test.after(() => {
  fs.rmSync(databaseFile, { force: true });
});

const actor = {
  id: 601,
  role: 'account_manager',
  assignedClientIds: ['client-media'],
  assignedEventIds: ['event-media']
};

const otherActor = {
  id: 602,
  role: 'account_manager',
  assignedClientIds: ['client-media'],
  assignedEventIds: ['event-media']
};

insertRows('clients', { id: 'client-media', name: 'Media Client', accountManagerUserId: actor.id });
insertRows('events', { id: 'event-media', clientId: 'client-media', name: 'Media Event', accountManagerUserId: actor.id });
insertRows('studio_media_assets', {
  id: 'asset-media',
  eventId: 'event-media',
  clientId: 'client-media',
  originalFileName: 'published.jpg',
  mediaType: 'image'
});
insertRows('studio_media_versions', {
  id: 'version-media',
  mediaAssetId: 'asset-media',
  versionNumber: 1,
  approvalStatus: 'approved',
  immutable: true,
  oneDriveDriveId: 'drive-published',
  oneDriveItemId: 'item-published'
});
insertRows('studio_pr_packages', {
  id: 'package-media',
  eventId: 'event-media',
  clientId: 'client-media',
  accountManagerId: actor.id,
  currentVersionId: 'package-version-media',
  status: 'published_to_account_manager',
  allowPreview: true,
  allowDownload: false
});
insertRows('studio_pr_package_versions', {
  id: 'package-version-media',
  packageId: 'package-media',
  versionNumber: 1,
  immutable: true,
  status: 'published_to_account_manager'
});
insertRows('studio_pr_package_items', {
  id: 'package-item-media',
  packageVersionId: 'package-version-media',
  mediaVersionId: 'version-media',
  position: 1
});

test('published preview resolves only after recipient and package policy checks', async () => {
  const calls = [];
  const storageService = {
    async getPreview(driveId, itemId) {
      calls.push({ driveId, itemId });
      return 'https://temporary.example.test/published';
    }
  };

  const result = await getAccountManagerMediaAccess(actor, 'published:version-media', 'preview', { storageService });
  assert.equal(result.url, 'https://temporary.example.test/published');
  assert.deepEqual(calls, [{ driveId: 'drive-published', itemId: 'item-published' }]);

  await assert.rejects(
    getAccountManagerMediaAccess(actor, 'published:version-media', 'download', { storageService }),
    (error) => error.code === 'MEDIA_DOWNLOAD_DISABLED' && error.status === 403
  );
  await assert.rejects(
    getAccountManagerMediaAccess(otherActor, 'published:version-media', 'preview', { storageService }),
    (error) => error.code === 'MEDIA_NOT_FOUND' && error.status === 404
  );
});

test('submitted photographer originals resolve by provider IDs without exposing them in the URL', async () => {
  const request = insertRows('photographer_upload_requests', {
    event_id: 'event-media',
    created_by: actor.id,
    status: 'submitted'
  }).data[0];
  const submission = insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: 'event-media',
    upload_status: 'submitted'
  }).data[0];
  const file = insertRows('media_files', {
    submission_id: submission.id,
    event_id: 'event-media',
    original_filename: 'original.jpg',
    stored_filename: 'original__checksum.jpg',
    mime_type: 'image/jpeg',
    upload_status: 'completed',
    drive_id: 'drive-raw',
    drive_item_id: 'item-raw',
    parent_drive_item_id: 'folder-raw'
  }).data[0];

  const result = await getAccountManagerMediaAccess(actor, `raw:${file.id}`, 'preview', {
    storageService: { getPreview: async (driveId, itemId) => `https://temporary.example.test/${driveId}/${itemId}` }
  });
  assert.equal(result.url, 'https://temporary.example.test/drive-raw/item-raw');
});

