import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-am-media-listing-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';

const { insertRows } = await import('../services/localDatabase.service.js');
const { listAccountManagerDepartmentEvents, listAccountManagerDepartmentMedia, listAccountManagerEvents, listAccountManagerMedia } = await import('../services/accountManagerCore.service.js');

test.after(() => {
  fs.rmSync(databaseFile, { force: true });
});

const actor = {
  id: 611,
  role: 'account_manager',
  assignedClientIds: ['client-listing'],
  assignedEventIds: ['event-listing'],
};

insertRows('users', { id: actor.id, name: 'Listing Account Manager', role: 'account_manager', department: 'account_management', disabled: false });
insertRows('users', { id: 612, name: 'Peer Account Manager', role: 'account_manager', department: 'account_management', disabled: false });
insertRows('clients', { id: 'client-listing', name: 'Listing Client', accountManagerUserId: actor.id });
insertRows('events', { id: 'event-listing', clientId: 'client-listing', name: 'Listing Event', accountManagerUserId: actor.id });
insertRows('clients', { id: 'client-peer', name: 'Peer Client', department: 'account_management', accountManagerUserId: 612 });
insertRows('events', { id: 'event-peer', clientId: 'client-peer', name: 'Peer Event', department: 'account_management', accountManagerUserId: 612 });

// A published package item — approvalStatus lives on studio_media_versions,
// not a field called approvalState. listAccountManagerMedia previously read
// item.approvalState (a typo/mismatch with the real field name), so this row
// always fell through to the 'NEEDS_REVIEW' default and silently vanished
// from any reviewStatus-filtered listing regardless of being genuinely
// published and approved.
insertRows('studio_media_assets', {
  id: 'asset-listing',
  eventId: 'event-listing',
  clientId: 'client-listing',
  originalFileName: 'published.jpg',
  mediaType: 'image',
});
insertRows('studio_media_versions', {
  id: 'version-listing',
  mediaAssetId: 'asset-listing',
  versionNumber: 1,
  approvalStatus: 'approved',
  immutable: true,
  oneDriveDriveId: 'drive-listing',
  oneDriveItemId: 'item-listing',
});
insertRows('studio_pr_packages', {
  id: 'package-listing',
  eventId: 'event-listing',
  clientId: 'client-listing',
  accountManagerId: actor.id,
  currentVersionId: 'package-version-listing',
  status: 'published_to_account_manager',
  allowPreview: true,
  allowDownload: false,
});
insertRows('studio_pr_package_versions', {
  id: 'package-version-listing',
  packageId: 'package-listing',
  versionNumber: 1,
  immutable: true,
  status: 'published_to_account_manager',
});
insertRows('studio_pr_package_items', {
  id: 'package-item-listing',
  packageVersionId: 'package-version-listing',
  mediaVersionId: 'version-listing',
  position: 1,
});

// A photographer-organized raw upload, moved into its final folder.
const submission = insertRows('photographer_submissions', {
  event_id: 'event-listing',
  upload_status: 'submitted',
}).data[0];
insertRows('media_files', {
  id: 'file-searchable',
  submission_id: submission.id,
  event_id: 'event-listing',
  original_filename: 'organized.jpg',
  stored_filename: 'organized__checksum.jpg',
  mime_type: 'image/jpeg',
  upload_status: 'completed',
  review_status: 'SEARCHABLE',
  final_category: '02_Podium',
});

// A raw upload still awaiting review — must never count as "ready".
insertRows('media_files', {
  id: 'file-pending',
  submission_id: submission.id,
  event_id: 'event-listing',
  original_filename: 'pending.jpg',
  stored_filename: 'pending__checksum.jpg',
  mime_type: 'image/jpeg',
  upload_status: 'completed',
});
const peerSubmission = insertRows('photographer_submissions', {
  event_id: 'event-peer',
  upload_status: 'submitted',
}).data[0];
insertRows('media_files', {
  id: 'file-peer-searchable',
  submission_id: peerSubmission.id,
  event_id: 'event-peer',
  original_filename: 'peer-organized.jpg',
  stored_filename: 'peer-organized__checksum.jpg',
  mime_type: 'image/jpeg',
  upload_status: 'completed',
  review_status: 'SEARCHABLE',
  final_category: '02_Podium',
});

test('the reviewStatus listing filter recognizes a published package item as ready (approvalStatus, not approvalState)', () => {
  const result = listAccountManagerMedia(actor, { reviewStatus: 'approved' });
  const ids = result.items.map((item) => item.id);
  assert.ok(ids.includes('published:version-listing'), 'published item should be included when filtering by reviewStatus=approved');
});

test('the reviewStatus filter accepts a comma-separated allow-list spanning both source vocabularies', () => {
  const result = listAccountManagerMedia(actor, { reviewStatus: 'approved,searchable' });
  const ids = result.items.map((item) => item.id);
  assert.ok(ids.includes('published:version-listing'), 'published (approvalStatus=approved) item should match');
  assert.ok(ids.includes('raw:file-searchable'), 'organized (review_status=SEARCHABLE) item should match');
  assert.ok(!ids.includes('raw:file-pending'), 'a not-yet-reviewed upload must not match either allow-listed status');
});

test('the mediaType filter matches the lowercase image/video values the listing actually stores', () => {
  const result = listAccountManagerMedia(actor, { reviewStatus: 'approved,searchable', mediaType: 'image' });
  const ids = result.items.map((item) => item.id);
  assert.ok(ids.includes('published:version-listing'));
  assert.ok(ids.includes('raw:file-searchable'));
});

test('department Event Media includes approved photographer media from peer Account Manager events', () => {
  const assignedOnly = listAccountManagerMedia(actor, { reviewStatus: 'approved,searchable', mediaType: 'image' });
  assert.equal(assignedOnly.items.some((item) => item.id === 'raw:file-peer-searchable'), false);

  const departmentWide = listAccountManagerDepartmentMedia(actor, { reviewStatus: 'approved,searchable', mediaType: 'image', source: 'photographer_original' });
  assert.ok(departmentWide.items.some((item) => item.id === 'raw:file-searchable'));
  assert.ok(departmentWide.items.some((item) => item.id === 'raw:file-peer-searchable'));
});

test('department Event Media folder source includes all department events, including empty peer folders', () => {
  const assignedEvents = listAccountManagerEvents(actor, { pageSize: 100 }).items;
  assert.ok(assignedEvents.some((item) => item.id === 'event-listing'));
  assert.equal(assignedEvents.some((item) => item.id === 'event-peer'), false);

  const departmentEvents = listAccountManagerDepartmentEvents(actor, { pageSize: 100 }).items;
  assert.ok(departmentEvents.some((item) => item.id === 'event-listing'));
  assert.ok(departmentEvents.some((item) => item.id === 'event-peer'));
});
