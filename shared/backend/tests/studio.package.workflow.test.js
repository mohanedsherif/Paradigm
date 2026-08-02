import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-studio-package-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.PARADIGM_ENABLE_DEMO_SEED = 'false';

const { insertRows, listRows, updateRows } = await import('../services/localDatabase.service.js');
const {
  getAccountManagerStudioPackage,
  recordAccountManagerPackageView,
  requestAccountManagerStudioChanges,
  transitionStudioPackage
} = await import('../services/studioPortal.service.js');
const { authorizeNotificationOpen, createNotification } = await import('../services/notification.service.js');

after(() => {
  fs.rmSync(databaseFile, { force: true });
});

function row(table, id) {
  return listRows(table, { filters: [{ column: 'id', value: id }], single: true }).data;
}

function seedPackage({
  suffix,
  accountManagerId,
  packageStatus = 'published_to_account_manager',
  immutable = true,
  mediaApprovalStatus = 'approved',
  packageEventId = null,
  mediaEventId = null
}) {
  const client = insertRows('clients', { id: `client-${suffix}`, name: `Client ${suffix}` }).data[0];
  const event = insertRows('events', {
    id: packageEventId || `event-${suffix}`,
    clientId: client.id,
    name: `Event ${suffix}`,
    accountManagerUserId: accountManagerId
  }).data[0];
  const media = insertRows('studio_media_assets', {
    id: `media-${suffix}`,
    eventId: mediaEventId || event.id,
    clientId: client.id,
    originalFileName: `${suffix}.jpg`,
    mediaType: 'image',
    approvalStatus: mediaApprovalStatus,
    status: 'active'
  }).data[0];
  const mediaVersion = insertRows('studio_media_versions', {
    id: `media-version-${suffix}`,
    mediaAssetId: media.id,
    versionNumber: 1,
    versionType: 'edited',
    approvalStatus: mediaApprovalStatus,
    isFinal: mediaApprovalStatus === 'approved',
    immutable: true,
    oneDriveDriveId: `drive-${suffix}`,
    oneDriveItemId: `item-${suffix}`,
    oneDriveParentItemId: `parent-${suffix}`,
    storageVerificationStatus: 'verified'
  }).data[0];
  const prPackage = insertRows('studio_pr_packages', {
    id: `package-${suffix}`,
    eventId: event.id,
    clientId: client.id,
    name: `Package ${suffix}`,
    accountManagerId,
    studioOwnerId: 3,
    status: packageStatus,
    currentVersionId: null,
    firstViewedAt: null,
    lastViewedAt: null
  }).data[0];
  const packageVersion = insertRows('studio_pr_package_versions', {
    id: `package-version-${suffix}`,
    packageId: prPackage.id,
    versionNumber: 1,
    status: packageStatus,
    description: 'Published snapshot',
    exportConfiguration: { preset: 'press_release', watermark: false },
    immutable,
    approvedAt: '2026-07-14T09:00:00.000Z',
    publishedAt: immutable ? '2026-07-14T10:00:00.000Z' : null
  }).data[0];
  insertRows('studio_pr_package_items', {
    packageVersionId: packageVersion.id,
    mediaVersionId: mediaVersion.id,
    position: 1,
    selectionType: 'hero',
    caption: 'Hero image',
    altText: 'Hero',
    approvalStatus: 'approved'
  });
  const updatedPackage = updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], {
    currentVersionId: packageVersion.id
  }).data[0];
  return { client, event, media, mediaVersion, prPackage: updatedPackage, packageVersion };
}

test('GET is read-only, explicit view is idempotent, and revision cloning preserves V01', async () => {
  const actor = { id: 601, role: 'account_manager', assignedEventIds: ['event-revision'] };
  const seeded = seedPackage({ suffix: 'revision', accountManagerId: actor.id });

  const beforeGet = row('studio_pr_packages', seeded.prPackage.id);
  getAccountManagerStudioPackage(seeded.prPackage.id, actor);
  assert.deepEqual(row('studio_pr_packages', seeded.prPackage.id), beforeGet);

  const firstView = recordAccountManagerPackageView(seeded.prPackage.id, actor);
  const recordedFirstViewedAt = firstView.status === 'viewed_by_account_manager'
    ? row('studio_pr_packages', seeded.prPackage.id).firstViewedAt
    : null;
  assert.ok(recordedFirstViewedAt);
  const recordedLastViewedAt = row('studio_pr_packages', seeded.prPackage.id).lastViewedAt;
  const secondView = recordAccountManagerPackageView(seeded.prPackage.id, actor);
  const packageAfterSecondView = row('studio_pr_packages', seeded.prPackage.id);
  assert.equal(packageAfterSecondView.firstViewedAt, recordedFirstViewedAt);
  assert.ok(packageAfterSecondView.lastViewedAt);
  assert.ok(recordedLastViewedAt);
  assert.equal(secondView.status, 'viewed_by_account_manager');
  assert.equal(listRows('audit_log').data.filter((entry) => entry.action === 'account_manager.package.view').length, 2);

  const response = requestAccountManagerStudioChanges(seeded.prPackage.id, { comment: 'Replace the hero image.' }, actor);
  const packageAfterRequest = row('studio_pr_packages', seeded.prPackage.id);
  const originalVersion = row('studio_pr_package_versions', seeded.packageVersion.id);
  const revision = row('studio_pr_package_versions', packageAfterRequest.currentVersionId);
  const revisionItems = listRows('studio_pr_package_items').data.filter((item) => String(item.packageVersionId) === String(revision.id));

  assert.equal(response.status, 'changes_requested_by_account_manager');
  assert.equal(originalVersion.immutable, true);
  assert.equal(originalVersion.status, 'published_to_account_manager');
  assert.equal(revision.versionNumber, 2);
  assert.equal(revision.immutable, false);
  assert.equal(revision.revisionOfVersionId, originalVersion.id);
  assert.equal(revisionItems.length, 1);
  assert.equal(revisionItems[0].sourcePackageItemId != null, true);
  assert.throws(
    () => getAccountManagerStudioPackage(seeded.prPackage.id, { id: 602, role: 'account_manager', assignedEventIds: [seeded.event.id] }),
    /Package not found/
  );
});

test('publish accepts only approved same-event media and notifies the recipient', async () => {
  const valid = seedPackage({
    suffix: 'publish-valid',
    accountManagerId: 603,
    packageStatus: 'studio_approved',
    immutable: false
  });
  const published = transitionStudioPackage(valid.prPackage.id, 'published_to_account_manager', { id: 3, role: 'studio_admin' }, {
    studioMessage: 'Ready for review.'
  });
  assert.equal(published.status, 'published_to_account_manager');
  assert.equal(row('studio_pr_package_versions', valid.packageVersion.id).immutable, true);
  assert.equal(listRows('notifications').data.some((notification) => (
    notification.userId === 603
    && notification.resourceType === 'package'
    && String(notification.resourceId) === String(valid.prPackage.id)
  )), true);
  const packageNotification = listRows('notifications').data.find((notification) => (
    notification.userId === 603 && String(notification.resourceId) === String(valid.prPackage.id)
  ));
  assert.equal(
    authorizeNotificationOpen(packageNotification.id, { id: 603, role: 'account_manager' }).destination,
    `/account-manager/packages/${encodeURIComponent(valid.prPackage.id)}`
  );

  const invalid = seedPackage({
    suffix: 'publish-invalid',
    accountManagerId: 604,
    packageStatus: 'studio_approved',
    immutable: false,
    mediaEventId: 'unrelated-event'
  });
  assert.throws(
    () => transitionStudioPackage(invalid.prPackage.id, 'published_to_account_manager', { id: 3, role: 'studio_admin' }),
    /does not reference approved media for this event/
  );
  assert.equal(row('studio_pr_package_versions', invalid.packageVersion.id).immutable, false);
});

test('notification open revalidates Account Manager workflow resources and returns deep links', () => {
  const actor = { id: 605, role: 'account_manager', assignedEventIds: ['event-deep-link'] };
  const resources = [
    {
      table: 'events',
      record: { id: 'event-deep-link', accountManagerUserId: 999, name: 'Assigned Event' },
      resourceType: 'event',
      destination: '/account-manager/events/event-deep-link'
    },
    {
      table: 'requests',
      record: { id: 'request-deep-link', participantUserIds: [actor.id], type: 'studio_request' },
      resourceType: 'studio_request',
      destination: '/account-manager/studio-requests/request-deep-link?tab=conversation'
    },
    {
      table: 'photo_update_requests',
      record: { id: 'photo-update-deep-link', explicitParticipantUserIds: [{ userId: actor.id }] },
      resourceType: 'photo_update_request',
      destination: '/account-manager/photo-updates/photo-update-deep-link'
    },
    {
      table: 'tasks',
      record: { id: 'photographer-task-deep-link', createdByUserId: actor.id },
      resourceType: 'photographer_task',
      destination: '/account-manager/photographer-tasks/photographer-task-deep-link?tab=uploads'
    },
    {
      table: 'studies',
      record: { id: 'proposal-deep-link', ownerUserId: actor.id },
      resourceType: 'proposal',
      destination: '/account-manager/proposals/proposal-deep-link'
    }
  ];

  for (const resource of resources) {
    insertRows(resource.table, resource.record);
    const notification = createNotification({
      userId: actor.id,
      type: 'RESOURCE_UPDATED',
      resourceType: resource.resourceType,
      resourceId: resource.record.id,
      eventKey: `deep-link:${resource.resourceType}`
    });
    assert.equal(authorizeNotificationOpen(notification.id, actor).destination, resource.destination);
  }

  const request = row('requests', 'request-deep-link');
  updateRows('requests', [{ column: 'id', value: request.id }], { participantUserIds: [999] });
  const requestNotification = listRows('notifications').data.find((item) => item.resourceType === 'studio_request');
  assert.throws(
    () => authorizeNotificationOpen(requestNotification.id, actor),
    /permission to access this notification resource/
  );

  insertRows('events', { id: 'event-unassigned', accountManagerUserId: 999, name: 'Unassigned Event' });
  const unassignedEventNotification = createNotification({
    userId: actor.id,
    type: 'EVENT_UPDATED',
    resourceType: 'event',
    resourceId: 'event-unassigned',
    eventKey: 'deep-link:event-unassigned'
  });
  assert.throws(
    () => authorizeNotificationOpen(unassignedEventNotification.id, actor),
    /permission to access this notification resource/
  );
});
