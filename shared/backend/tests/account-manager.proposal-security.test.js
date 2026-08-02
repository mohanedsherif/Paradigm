import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-am-proposal-security-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows, listRows, updateRows } = await import('../services/localDatabase.service.js');
const {
  addAccountManagerProposalMedia,
  createAccountManagerProposal
} = await import('../services/accountManagerCommercial.service.js');

test.after(() => {
  fs.rmSync(databaseFile, { force: true });
});

const actor = {
  id: 9301,
  role: 'account_manager',
  assignedClientIds: ['proposal-client'],
  assignedEventIds: ['proposal-event-a', 'proposal-event-b']
};

insertRows('clients', {
  id: 'proposal-client',
  name: 'Proposal Security Client',
  accountManagerUserId: actor.id,
  status: 'active'
});
insertRows('events', [
  { id: 'proposal-event-a', clientId: 'proposal-client', name: 'Proposal Event A', accountManagerUserId: actor.id, status: 'confirmed' },
  { id: 'proposal-event-b', clientId: 'proposal-client', name: 'Proposal Event B', accountManagerUserId: actor.id, status: 'confirmed' }
]);

function createMedia(id, eventId) {
  const asset = insertRows('studio_media_assets', {
    id: `asset-${id}`,
    eventId,
    clientId: 'proposal-client',
    originalFileName: `${id}.jpg`,
    mediaType: 'image'
  }).data[0];
  return insertRows('studio_media_versions', {
    id: `media-${id}`,
    mediaAssetId: asset.id,
    versionNumber: 1,
    fileName: `${id}.jpg`,
    approvalStatus: 'approved',
    isFinal: true
  }).data[0];
}

function publishCurrentMedia(id, eventId, mediaVersion, status = 'approved_by_account_manager') {
  const prPackage = insertRows('studio_pr_packages', {
    id: `package-${id}`,
    eventId,
    clientId: 'proposal-client',
    name: `Package ${id}`,
    accountManagerId: actor.id,
    currentVersionId: null,
    status,
    publishedAt: '2026-07-14T08:00:00.000Z'
  }).data[0];
  const version = insertRows('studio_pr_package_versions', {
    id: `package-version-${id}`,
    packageId: prPackage.id,
    versionNumber: 1,
    status: 'published_to_account_manager',
    immutable: true,
    publishedAt: '2026-07-14T08:00:00.000Z'
  }).data[0];
  updateRows('studio_pr_packages', [{ column: 'id', value: prPackage.id }], { currentVersionId: version.id });
  insertRows('studio_pr_package_items', {
    id: `package-item-${id}`,
    packageVersionId: version.id,
    mediaVersionId: mediaVersion.id,
    position: 1,
    approvalStatus: 'approved'
  });
  return { package: prPackage, version };
}

const eventAMedia = createMedia('event-a-current', 'proposal-event-a');
publishCurrentMedia('event-a-current', 'proposal-event-a', eventAMedia);

const eventBMedia = createMedia('event-b-current', 'proposal-event-b');
publishCurrentMedia('event-b-current', 'proposal-event-b', eventBMedia);

const historicalMedia = createMedia('historical', 'proposal-event-a');
const replacementMedia = createMedia('replacement', 'proposal-event-a');
const supersededPackage = insertRows('studio_pr_packages', {
  id: 'package-superseded',
  eventId: 'proposal-event-a',
  clientId: 'proposal-client',
  name: 'Superseded Package',
  accountManagerId: actor.id,
  currentVersionId: null,
  status: 'approved_by_account_manager',
  publishedAt: '2026-07-14T08:00:00.000Z'
}).data[0];
const historicalPackageVersion = insertRows('studio_pr_package_versions', {
  id: 'package-version-historical',
  packageId: supersededPackage.id,
  versionNumber: 1,
  status: 'published_to_account_manager',
  immutable: true,
  publishedAt: '2026-07-14T08:00:00.000Z'
}).data[0];
const replacementPackageVersion = insertRows('studio_pr_package_versions', {
  id: 'package-version-replacement',
  packageId: supersededPackage.id,
  versionNumber: 2,
  status: 'republished',
  immutable: true,
  publishedAt: '2026-07-14T09:00:00.000Z'
}).data[0];
updateRows('studio_pr_packages', [{ column: 'id', value: supersededPackage.id }], {
  currentVersionId: replacementPackageVersion.id
});
insertRows('studio_pr_package_items', [
  { packageVersionId: historicalPackageVersion.id, mediaVersionId: historicalMedia.id, position: 1, approvalStatus: 'approved' },
  { packageVersionId: replacementPackageVersion.id, mediaVersionId: replacementMedia.id, position: 1, approvalStatus: 'approved' }
]);

const notApprovedMedia = createMedia('not-approved-package', 'proposal-event-a');
publishCurrentMedia('not-approved-package', 'proposal-event-a', notApprovedMedia, 'viewed_by_account_manager');

test('creation preflights the complete media selection without partial proposal writes', () => {
  const proposalCount = listRows('proposals').data.length;
  const itemCount = listRows('proposal_media_items').data.length;

  assert.throws(
    () => createAccountManagerProposal(actor, {
      clientId: 'proposal-client',
      eventId: 'proposal-event-a',
      name: 'Must remain atomic',
      mediaVersionIds: [eventAMedia.id, eventBMedia.id]
    }),
    (error) => error.code === 'MEDIA_NOT_AUTHORIZED' && error.status === 403
  );

  assert.equal(listRows('proposals').data.length, proposalCount);
  assert.equal(listRows('proposal_media_items').data.length, itemCount);
});

test('creation accepts media from the current immutable approved package version', () => {
  const proposal = createAccountManagerProposal(actor, {
    clientId: 'proposal-client',
    eventId: 'proposal-event-a',
    name: 'Authorized current media',
    mediaVersionIds: [eventAMedia.id]
  });

  assert.deepEqual(proposal.items.map((item) => item.mediaVersionId), [eventAMedia.id]);
});

test('historical immutable package versions are rejected for creation and later additions', () => {
  const proposalCount = listRows('proposals').data.length;
  const itemCount = listRows('proposal_media_items').data.length;
  assert.throws(
    () => createAccountManagerProposal(actor, {
      clientId: 'proposal-client',
      eventId: 'proposal-event-a',
      name: 'Historical media is forbidden',
      mediaVersionIds: [historicalMedia.id]
    }),
    (error) => error.code === 'MEDIA_NOT_FOUND' && error.status === 404
  );
  assert.equal(listRows('proposals').data.length, proposalCount);
  assert.equal(listRows('proposal_media_items').data.length, itemCount);

  const proposal = createAccountManagerProposal(actor, {
    clientId: 'proposal-client',
    eventId: 'proposal-event-a',
    name: 'Current-version-only additions'
  });
  assert.throws(
    () => addAccountManagerProposalMedia(actor, proposal.id, { mediaVersionId: historicalMedia.id }),
    (error) => error.code === 'MEDIA_NOT_FOUND' && error.status === 404
  );
  assert.equal(listRows('proposal_media_items').data.filter((item) => String(item.proposalId) === String(proposal.id)).length, 0);
});

test('a current package must be approved or delivered before its media can enter proposals', () => {
  const proposalCount = listRows('proposals').data.length;
  assert.throws(
    () => createAccountManagerProposal(actor, {
      clientId: 'proposal-client',
      eventId: 'proposal-event-a',
      name: 'Visible is not approved',
      mediaVersionIds: [notApprovedMedia.id]
    }),
    (error) => error.code === 'MEDIA_NOT_FOUND' && error.status === 404
  );
  assert.equal(listRows('proposals').data.length, proposalCount);
});
