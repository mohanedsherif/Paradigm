import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-photo-update-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.PARADIGM_ENABLE_DEMO_SEED = 'false';

const { insertRows, listRows } = await import('../services/localDatabase.service.js');
const { createAccountManagerPhotoUpdate, updateAccountManagerPhotoUpdate } = await import('../services/accountManagerRequests.service.js');
const { fulfillStudioPhotoUpdateItem } = await import('../services/studioPortal.service.js');

after(() => fs.rmSync(databaseFile, { force: true }));

function row(table, id) {
  return listRows(table, { filters: [{ column: 'id', value: id }], single: true }).data;
}

test('Studio fulfillment creates a bound replacement version without overwriting the published source', async () => {
  const accountManager = { id: 906, role: 'account_manager', assignedClientIds: ['client-photo'], assignedEventIds: ['event-photo'] };
  const studioAdmin = { id: 903, role: 'studio_admin' };
  insertRows('clients', { id: 'client-photo', name: 'Photo Client', accountManagerUserId: accountManager.id });
  insertRows('events', { id: 'event-photo', clientId: 'client-photo', name: 'Photo Event', eventDate: '2026-08-10', accountManagerUserId: accountManager.id });
  insertRows('event_storage_folders', {
    id: 'folders-photo',
    event_id: 'event-photo',
    drive_id: 'drive-photo',
    studio_folder_item_id: 'studio-folder-photo',
    approved_folder_item_id: 'approved-folder-photo',
    deliverables_folder_item_id: 'delivery-folder-photo',
    provisioning_status: 'provisioned'
  });
  insertRows('studio_media_assets', {
    id: 'asset-photo',
    eventId: 'event-photo',
    clientId: 'client-photo',
    originalFileName: 'hero.jpg',
    mediaType: 'image',
    currentVersionId: 'media-v1',
    approvalStatus: 'approved'
  });
  insertRows('studio_media_versions', {
    id: 'media-v1',
    mediaAssetId: 'asset-photo',
    versionNumber: 1,
    fileName: 'hero.jpg',
    approvalStatus: 'approved',
    isCurrent: true,
    isFinal: true,
    oneDriveDriveId: 'drive-photo',
    oneDriveItemId: 'source-item',
    oneDriveParentItemId: 'approved-folder-photo',
    storageVerificationStatus: 'verified'
  });
  insertRows('studio_pr_packages', {
    id: 'package-photo',
    clientId: 'client-photo',
    eventId: 'event-photo',
    accountManagerId: accountManager.id,
    publishedBy: studioAdmin.id,
    name: 'Published photos',
    status: 'approved_by_account_manager',
    currentVersionId: 'package-v1',
    allowPreview: true,
    allowDownload: true
  });
  insertRows('studio_pr_package_versions', {
    id: 'package-v1',
    packageId: 'package-photo',
    versionNumber: 1,
    immutable: true,
    publishedAt: '2026-07-14T10:00:00.000Z'
  });
  insertRows('studio_pr_package_items', {
    id: 'package-item-photo',
    packageVersionId: 'package-v1',
    mediaVersionId: 'media-v1',
    position: 1,
    approvalStatus: 'approved'
  });

  const request = createAccountManagerPhotoUpdate(accountManager, {
    publishedPackageId: 'package-photo',
    eventId: 'event-photo',
    mediaVersionId: 'media-v1',
    reason: 'Replace the hero crop',
    instructions: 'Use the approved alternate crop.',
    deadline: '2026-08-01',
    status: 'submitted'
  });
  const requestItem = request.items[0];
  const sourceBefore = structuredClone(row('studio_media_versions', 'media-v1'));
  const providerItem = {
    id: 'replacement-item',
    name: 'hero-replacement.jpg',
    size: 2048,
    eTag: 'etag-replacement',
    parentReference: { driveId: 'drive-photo', id: 'studio-folder-photo' },
    file: { mimeType: 'image/jpeg', hashes: { sha256Hash: 'a'.repeat(64) } }
  };

  const ready = await fulfillStudioPhotoUpdateItem(request.id, requestItem.id, {
    fileName: providerItem.name,
    oneDriveDriveId: 'drive-photo',
    oneDriveItemId: providerItem.id,
    oneDriveParentItemId: 'studio-folder-photo',
    checksum: 'a'.repeat(64)
  }, studioAdmin, { storageService: { getItem: async () => providerItem } });

  const linkedItem = row('photo_update_items', requestItem.id);
  assert.equal(ready.status, 'ready_for_review');
  assert.ok(linkedItem.replacementVersionId);
  assert.notEqual(linkedItem.replacementVersionId, 'media-v1');
  const sourceAfter = row('studio_media_versions', 'media-v1');
  assert.equal(sourceAfter.oneDriveDriveId, sourceBefore.oneDriveDriveId);
  assert.equal(sourceAfter.oneDriveItemId, sourceBefore.oneDriveItemId);
  assert.equal(sourceAfter.oneDriveParentItemId, sourceBefore.oneDriveParentItemId);
  assert.equal(sourceAfter.fileName, sourceBefore.fileName);
  assert.equal(sourceAfter.isFinal, sourceBefore.isFinal);
  const replacement = row('studio_media_versions', linkedItem.replacementVersionId);
  assert.equal(replacement.parentVersionId, 'media-v1');
  assert.equal(replacement.oneDriveDriveId, 'drive-photo');
  assert.equal(replacement.oneDriveItemId, 'replacement-item');
  assert.equal(replacement.oneDriveParentItemId, 'studio-folder-photo');
  assert.equal(replacement.storageVerificationStatus, 'verified');
  assert.equal(replacement.isFinal, false);

  const completed = updateAccountManagerPhotoUpdate(accountManager, request.id, { status: 'completed' });
  assert.equal(completed.status, 'completed');
  assert.equal(row('studio_media_versions', replacement.id).approvalStatus, 'approved');
  assert.equal(row('studio_media_versions', replacement.id).isFinal, false);
});
