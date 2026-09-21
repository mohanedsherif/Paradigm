import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-media-review-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';

const { insertRows, listRows } = await import('../services/dataStore.service.js');
const { MockStorageService } = await import('../services/storage/MockStorageService.js');
const {
  approveAccountManagerPhotographyMedia,
  approveAndOrganizeAccountManagerPhotographyMedia,
  changeAccountManagerPhotographyMediaCategory,
} = await import('../services/accountManagerCommercial.service.js');

after(() => fs.rmSync(databaseFile, { force: true }));

test('human review preserves hidden legacy metadata and only moves approved media during final organization', async () => {
  const actor = { id: 'review-admin', role: 'super_admin', permissions: ['*'] };
  insertRows('clients', { id: 'review-client', name: 'Vodafone' });
  insertRows('events', { id: 'review-event', clientId: 'review-client', name: 'Technology Summit', eventDate: '2026-08-20', location: 'New Cairo Hotel' });
  insertRows('photographer_tasks', { id: 'review-task', clientId: 'review-client', eventId: 'review-event', status: 'under_review', eventDate: '2026-08-20', location: 'New Cairo Hotel' });
  insertRows('photographer_upload_requests', { id: 'review-request', photographer_task_id: 'review-task' });
  insertRows('photographer_submissions', { id: 'review-submission', upload_request_id: 'review-request' });

  const storage = new MockStorageService();
  const inspection = await storage.ensureRootFolder();
  const staging = await storage.ensureFolder(inspection.drive.id, inspection.targetRoot.id, 'Staging');
  const uploaded = await storage.uploadSmallFile(inspection.drive.id, staging.id, 'A13A4938.JPG', Buffer.from('image'));
  insertRows('media_files', {
    id: 'review-media', submission_id: 'review-submission', drive_id: inspection.drive.id, drive_item_id: uploaded.id,
    parent_drive_item_id: staging.id, original_filename: 'A13A4938.JPG', stored_filename: 'A13A4938.JPG', upload_status: 'completed', category_key: 'setup',
    ai_category: 'stage_setup', ai_confidence: 0.63,
  });

  const reviewed = await changeAccountManagerPhotographyMediaCategory(actor, 'review-task', { mediaIds: ['review-media'], categoryKey: 'backdrop' });
  let file = listRows('media_files', { filters: [{ column: 'id', value: 'review-media' }], single: true }).data;
  assert.equal(file.ai_category, 'stage_setup');
  assert.equal(Object.hasOwn(reviewed.media[0], 'aiCategory'), false, 'legacy metadata must not be exposed to the non-AI UI');
  assert.equal(Object.hasOwn(reviewed.media[0], 'aiConfidence'), false, 'legacy metadata must not be exposed to the non-AI UI');
  assert.equal(file.reviewed_category, 'backdrop');
  assert.equal(file.parent_drive_item_id, staging.id, 'category correction must not move the staged file');

  assert.throws(() => approveAccountManagerPhotographyMedia(actor, 'review-task', { mediaIds: ['review-media', 'missing-media'] }), { code: 'MEDIA_NOT_FOUND' });
  approveAccountManagerPhotographyMedia(actor, 'review-task', { mediaIds: ['review-media'] });
  const organized = await approveAndOrganizeAccountManagerPhotographyMedia(actor, 'review-task', {}, { storageService: storage });
  file = listRows('media_files', { filters: [{ column: 'id', value: 'review-media' }], single: true }).data;
  assert.equal(organized.organized, 1);
  assert.equal(file.review_status, 'SEARCHABLE');
  assert.equal(file.final_category, 'backdrop');
  assert.match(file.canonical_filename, /_Setup_Backdrop_0001\.JPG$/);
  assert.match(file.onedrive_path, /02_Post_Event\/Photos\/Setup\/04_Backdrops\//);

  const retried = await approveAndOrganizeAccountManagerPhotographyMedia(actor, 'review-task', {}, { storageService: storage });
  assert.equal(retried.organized, 0);
  assert.equal(retried.skipped, 1, 'a repeated click must not duplicate or rename a finalized file');
});

test('final organization persists staged category choices and approves them in one operation', async () => {
  const actor = { id: 'staged-review-admin', role: 'super_admin', permissions: ['*'] };
  insertRows('clients', { id: 'staged-review-client', name: 'Orange' });
  insertRows('events', { id: 'staged-review-event', clientId: 'staged-review-client', name: 'Launch Event', eventDate: '2026-08-21', location: 'Cairo' });
  insertRows('photographer_tasks', { id: 'staged-review-task', clientId: 'staged-review-client', eventId: 'staged-review-event', status: 'under_review', eventDate: '2026-08-21', location: 'Cairo' });
  insertRows('photographer_upload_requests', { id: 'staged-review-request', photographer_task_id: 'staged-review-task' });
  insertRows('photographer_submissions', { id: 'staged-review-submission', upload_request_id: 'staged-review-request' });

  const storage = new MockStorageService();
  const inspection = await storage.ensureRootFolder();
  const staging = await storage.ensureFolder(inspection.drive.id, inspection.targetRoot.id, 'Staging');
  const uploaded = await storage.uploadSmallFile(inspection.drive.id, staging.id, 'A13A5000.JPG', Buffer.from('image'));
  insertRows('media_files', {
    id: 'staged-review-media', submission_id: 'staged-review-submission', drive_id: inspection.drive.id, drive_item_id: uploaded.id,
    parent_drive_item_id: staging.id, original_filename: 'A13A5000.JPG', stored_filename: 'A13A5000.JPG', upload_status: 'completed', category_key: 'setup',
  });

  const organized = await approveAndOrganizeAccountManagerPhotographyMedia(actor, 'staged-review-task', {
    categoryByMediaId: { 'staged-review-media': 'backdrop' }
  }, { storageService: storage });
  const file = listRows('media_files', { filters: [{ column: 'id', value: 'staged-review-media' }], single: true }).data;

  assert.equal(organized.organized, 1);
  assert.equal(file.review_status, 'SEARCHABLE');
  assert.equal(file.reviewed_category, 'backdrop');
  assert.equal(file.final_category, 'backdrop');
});
