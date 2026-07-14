import assert from 'node:assert/strict';
import test from 'node:test';
import {
  accountManagerNotificationDestination,
  buildEditablePackageRevision,
  buildEditablePackageRevisionItem,
  canAccessAccountManagerPackage,
  canPerformAccountManagerPackageReview,
  packageMediaEligibility,
  verifyDriveItemBinding
} from '../services/workflowSecurity.policy.js';

test('package access is recipient-strict with explicit supervisor bypass', () => {
  const prPackage = { id: 7, accountManagerId: 20, eventId: 'event-1' };
  assert.equal(canAccessAccountManagerPackage({ id: 20, role: 'account_manager' }, prPackage), true);
  assert.equal(canAccessAccountManagerPackage({ id: 21, role: 'account_manager', assignedEventIds: ['event-1'] }, prPackage), false);
  assert.equal(canAccessAccountManagerPackage({ id: 99, role: 'account_manager_admin' }, prPackage), true);
  assert.equal(canAccessAccountManagerPackage({ id: 1, role: 'super_admin' }, prPackage), true);
});

test('Account Manager package decisions are limited to active published review states', () => {
  for (const status of ['published_to_account_manager', 'viewed_by_account_manager', 'republished']) {
    assert.equal(canPerformAccountManagerPackageReview(status), true);
  }
  for (const status of ['draft', 'in_preparation', 'changes_requested_by_account_manager', 'approved_by_account_manager', 'delivered']) {
    assert.equal(canPerformAccountManagerPackageReview(status), false);
  }
});

test('revision builders create a new editable snapshot without mutating V01', () => {
  const original = {
    id: 'version-1',
    packageId: 'package-1',
    versionNumber: 1,
    immutable: true,
    status: 'published_to_account_manager',
    description: 'Published V01',
    studioMessage: 'Ready',
    exportConfiguration: { preset: 'press', watermark: true },
    publishedAt: '2026-07-14T10:00:00.000Z'
  };
  const before = structuredClone(original);
  const revision = buildEditablePackageRevision(original, {
    versionNumber: 2,
    actorId: 20,
    createdById: 3,
    timestamp: '2026-07-14T11:00:00.000Z'
  });
  const item = buildEditablePackageRevisionItem({
    id: 'item-1',
    mediaVersionId: 'media-version-1',
    position: 1,
    selectionType: 'hero',
    caption: 'Caption',
    altText: 'Alt',
    deliveryNote: 'Note',
    approvalStatus: 'approved'
  }, 'version-2');

  assert.deepEqual(original, before);
  assert.equal(revision.versionNumber, 2);
  assert.equal(revision.revisionOfVersionId, 'version-1');
  assert.equal(revision.immutable, false);
  assert.equal(revision.status, 'in_preparation');
  assert.equal(revision.createdBy, 3);
  assert.equal(item.packageVersionId, 'version-2');
  assert.equal(item.sourcePackageItemId, 'item-1');
  assert.equal(item.approvalStatus, 'pending');
});

test('package media must be approved and belong to the package event', () => {
  const prPackage = { eventId: 'event-1' };
  const version = {
    mediaAssetId: 'asset-1',
    approvalStatus: 'approved',
    oneDriveDriveId: 'drive-1',
    oneDriveItemId: 'item-1',
    oneDriveParentItemId: 'parent-1',
    storageVerificationStatus: 'verified'
  };
  const media = { id: 'asset-1', eventId: 'event-1' };
  assert.equal(packageMediaEligibility(prPackage, version, media).eligible, true);
  assert.equal(packageMediaEligibility(prPackage, version, { ...media, eventId: 'event-2' }).reason, 'event_mismatch');
  assert.equal(packageMediaEligibility(prPackage, { ...version, approvalStatus: 'pending' }, media).reason, 'version_not_approved');
});

test('drive item verification binds ID, drive, parent, name, size, and available SHA-256', () => {
  const sha256 = 'a'.repeat(64);
  const expected = {
    itemId: 'item-1',
    driveId: 'drive-1',
    parentItemId: 'folder-1',
    name: 'photo__abc.jpg',
    size: 1024,
    sha256
  };
  const item = {
    id: 'item-1',
    name: 'photo__abc.jpg',
    size: 1024,
    parentReference: { driveId: 'drive-1', id: 'folder-1' },
    file: { hashes: { sha256Hash: sha256.toUpperCase() } }
  };
  assert.deepEqual(verifyDriveItemBinding(item, expected), {
    valid: true,
    failures: [],
    remoteSha256: sha256,
    checksumVerified: true
  });

  const mismatched = verifyDriveItemBinding({ ...item, name: 'other.jpg', parentReference: { driveId: 'drive-1', id: 'other-folder' } }, expected);
  assert.equal(mismatched.valid, false);
  assert.deepEqual(mismatched.failures.sort(), ['name', 'parent_item_id']);
});

test('notification destinations are resource-specific Account Manager deep links', () => {
  assert.equal(accountManagerNotificationDestination('event', 'EVT 1'), '/account-manager/events/EVT%201');
  assert.equal(accountManagerNotificationDestination('package', 42), '/account-manager/packages/42');
  assert.equal(accountManagerNotificationDestination('studio_request', 'REQ 7'), '/account-manager/studio-requests/REQ%207?tab=conversation');
  assert.equal(accountManagerNotificationDestination('package_feedback', 7), '/account-manager/feedback/7');
  assert.equal(accountManagerNotificationDestination('photo_update_request', 8), '/account-manager/photo-updates/8');
  assert.equal(accountManagerNotificationDestination('photographer_task', 9), '/account-manager/photographer-tasks/9?tab=uploads');
  assert.equal(accountManagerNotificationDestination('proposal', 10), '/account-manager/proposals/10');
});
