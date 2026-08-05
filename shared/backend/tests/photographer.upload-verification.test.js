import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-photographer-verification-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';

const { insertRows, listRows, updateRows } = await import('../services/localDatabase.service.js');
const {
  completePublicUploadFile,
  extendPhotographerUploadRequest,
  findUploadRequestByPublicToken,
  finalizePublicSubmission,
  initializePublicUploadFile,
  reportPublicUploadProgress,
  retryPhotographerUploadRequest
} = await import('../services/photographerUpload.service.js');

after(() => {
  fs.rmSync(databaseFile, { force: true });
});

test('completion never trusts a client-supplied drive item without a server-verifiable item ID', async () => {
  const publicToken = 'test-photographer-token';
  const request = insertRows('photographer_upload_requests', {
    event_id: 'event-upload-verification',
    token_hash: crypto.createHash('sha256').update(publicToken).digest('hex'),
    submission_code: 'SUB-VERIFY-01',
    status: 'active',
    expires_at: new Date(Date.now() + 60_000).toISOString()
  }).data[0];
  const submission = insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: request.event_id,
    drive_id: 'drive-verified',
    root_folder_item_id: 'submission-folder',
    category_folder_item_ids: '{}',
    upload_status: 'uploading',
    submitted_at: null
  }).data[0];
  const file = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    drive_id: submission.drive_id,
    drive_item_id: '',
    parent_drive_item_id: 'category-folder',
    stored_filename: 'photo__verified.jpg',
    original_filename: 'photo.jpg',
    file_size_bytes: 1024,
    upload_status: 'uploading'
  }).data[0];

  await assert.rejects(
    completePublicUploadFile(publicToken, file.id, {
      driveItem: {
        id: 'untrusted-client-item',
        name: file.stored_filename,
        size: file.file_size_bytes,
        parentReference: { driveId: submission.drive_id, id: file.parent_drive_item_id },
        file: {}
      }
    }),
    (error) => error.code === 'UPLOAD_VERIFICATION_FAILED' && error.status === 409
  );

  const failed = listRows('media_files', { filters: [{ column: 'id', value: file.id }], single: true }).data;
  assert.equal(failed.upload_status, 'verification_failed');
  assert.equal(failed.drive_item_id, '');
});

test('verified completion stores provider IDs while preserving the photographer original name', async () => {
  const publicToken = 'verified-completion-token';
  const request = insertRows('photographer_upload_requests', {
    event_id: 'event-verified-completion',
    token_hash: crypto.createHash('sha256').update(publicToken).digest('hex'),
    submission_code: 'SUB-VERIFIED-01',
    status: 'active',
    expires_at: new Date(Date.now() + 60_000).toISOString()
  }).data[0];
  const submission = insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: request.event_id,
    drive_id: 'drive-provider-bound',
    root_folder_item_id: 'submission-folder',
    upload_status: 'uploading',
    submitted_at: null
  }).data[0];
  const file = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    category_key: 'people',
    drive_id: submission.drive_id,
    drive_item_id: '',
    parent_drive_item_id: 'people-folder',
    stored_filename: 'speaker__immutable-attempt.jpg',
    original_filename: 'Speaker Original 001.jpg',
    extension: '.jpg',
    mime_type: 'image/jpeg',
    file_size_bytes: 4096,
    upload_mode: 'resumable',
    upload_status: 'uploading'
  }).data[0];
  const storageService = {
    async getItem() {
      return {
        id: 'provider-item-verified',
        name: file.stored_filename,
        size: file.file_size_bytes,
        eTag: '"provider-etag-1"',
        parentReference: { driveId: submission.drive_id, id: file.parent_drive_item_id },
        file: { mimeType: 'image/jpeg', hashes: { quickXorHash: 'provider-hash' } }
      };
    }
  };

  const completed = await completePublicUploadFile(
    publicToken,
    file.id,
    { driveItemId: 'provider-item-verified' },
    { storageService }
  );
  assert.equal(completed.status, 'completed');
  const stored = listRows('media_files', { filters: [{ column: 'id', value: file.id }], single: true }).data;
  assert.equal(stored.original_filename, 'Speaker Original 001.jpg');
  assert.equal(stored.stored_filename, 'speaker__immutable-attempt.jpg');
  assert.equal(stored.drive_id, submission.drive_id);
  assert.equal(stored.drive_item_id, 'provider-item-verified');
  assert.equal(stored.parent_drive_item_id, 'people-folder');
  assert.equal(stored.verified_drive_item_id, 'provider-item-verified');
  assert.equal(stored.provider_verification_status, 'verified');
});

test('owner-safe retry rotates the token and supersedes only failed attempts', () => {
  const actor = { id: 701, role: 'account_manager', assignedEventIds: ['event-retry-upload'] };
  insertRows('events', {
    id: 'event-retry-upload',
    clientId: 'client-retry-upload',
    name: 'Retry upload event',
    accountManagerUserId: actor.id
  });
  const request = insertRows('photographer_upload_requests', {
    event_id: 'event-retry-upload',
    created_by: actor.id,
    token_hash: crypto.createHash('sha256').update('old-token').digest('hex'),
    submission_code: 'SUB-RETRY-01',
    status: 'active',
    expires_at: new Date(Date.now() + 60_000).toISOString()
  }).data[0];
  const submission = insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: request.event_id,
    drive_id: 'drive-retry',
    upload_status: 'failed',
    submitted_at: null
  }).data[0];
  const completed = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    drive_id: submission.drive_id,
    drive_item_id: 'completed-original',
    parent_drive_item_id: 'category-folder',
    stored_filename: 'completed.jpg',
    original_filename: 'completed.jpg',
    file_size_bytes: 100,
    upload_status: 'completed'
  }).data[0];
  const failedAttempt = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    drive_id: submission.drive_id,
    drive_item_id: '',
    parent_drive_item_id: 'category-folder',
    stored_filename: 'failed.jpg',
    original_filename: 'failed.jpg',
    file_size_bytes: 200,
    upload_status: 'verification_failed',
    upload_error_code: 'UPLOAD_VERIFICATION_FAILED'
  }).data[0];

  const retried = retryPhotographerUploadRequest(request.id, actor);
  assert.match(retried.uploadUrl, /^\/photographer-upload\//);
  assert.equal(retried.supersededFailedAttempts, 1);
  assert.equal(listRows('media_files', { filters: [{ column: 'id', value: completed.id }], single: true }).data.upload_status, 'completed');
  const superseded = listRows('media_files', { filters: [{ column: 'id', value: failedAttempt.id }], single: true }).data;
  assert.equal(superseded.upload_status, 'superseded_failed_attempt');
  assert.ok(superseded.superseded_at);
  assert.equal(listRows('photographer_submissions', { filters: [{ column: 'id', value: submission.id }], single: true }).data.upload_status, 'retrying');
  assert.throws(
    () => retryPhotographerUploadRequest(request.id, actor),
    (error) => error.code === 'UPLOAD_RETRY_NOT_AVAILABLE' && error.status === 409
  );
});

test('progress cannot forge completion and finalization requires provider verification evidence', () => {
  const publicToken = 'progress-forgery-token';
  const request = insertRows('photographer_upload_requests', {
    event_id: 'event-progress-forgery',
    token_hash: crypto.createHash('sha256').update(publicToken).digest('hex'),
    submission_code: 'SUB-PROGRESS-01',
    status: 'active',
    expires_at: new Date(Date.now() + 60_000).toISOString()
  }).data[0];
  const submission = insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: request.event_id,
    drive_id: 'drive-progress',
    upload_status: 'uploading',
    submitted_at: null
  }).data[0];
  const file = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    drive_id: submission.drive_id,
    drive_item_id: 'claimed-item',
    parent_drive_item_id: 'category-folder',
    stored_filename: 'claimed.jpg',
    original_filename: 'claimed.jpg',
    file_size_bytes: 512,
    upload_status: 'uploading'
  }).data[0];

  assert.throws(
    () => reportPublicUploadProgress(publicToken, file.id, { bytesUploaded: 512, status: 'completed' }),
    (error) => error.code === 'INVALID_UPLOAD_PROGRESS_STATUS' && error.status === 400
  );
  assert.equal(listRows('media_files', { filters: [{ column: 'id', value: file.id }], single: true }).data.upload_status, 'uploading');

  updateRows('media_files', [{ column: 'id', value: file.id }], { upload_status: 'completed' });
  assert.throws(
    () => finalizePublicSubmission(publicToken),
    (error) => error.code === 'UPLOAD_VERIFICATION_FAILED' && error.status === 409
  );
  assert.equal(listRows('photographer_submissions', { filters: [{ column: 'id', value: submission.id }], single: true }).data.submitted_at, null);
});

test('invalid link expiration fails closed without replacing the last valid expiry', () => {
  const publicToken = 'expiration-validation-token';
  const originalExpiry = new Date(Date.now() + 60_000).toISOString();
  const request = insertRows('photographer_upload_requests', {
    event_id: 'event-expiration-validation',
    token_hash: crypto.createHash('sha256').update(publicToken).digest('hex'),
    submission_code: 'SUB-EXPIRY-01',
    status: 'active',
    expires_at: originalExpiry
  }).data[0];
  const actor = { id: 702, role: 'studio_admin' };

  assert.throws(
    () => extendPhotographerUploadRequest(request.id, { expiresAt: 'not-a-date' }, actor),
    (error) => error.code === 'INVALID_UPLOAD_EXPIRATION' && error.status === 400
  );
  assert.throws(
    () => extendPhotographerUploadRequest(request.id, {}, actor),
    (error) => error.code === 'INVALID_UPLOAD_EXPIRATION' && error.status === 400
  );
  assert.equal(
    listRows('photographer_upload_requests', { filters: [{ column: 'id', value: request.id }], single: true }).data.expires_at,
    originalExpiry
  );

  updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], { expires_at: '' });
  assert.throws(
    () => findUploadRequestByPublicToken(publicToken),
    (error) => error.code === 'SUBMISSION_EXPIRED' && error.status === 404
  );
});

test('a cancelled browser attempt can be replaced without overwriting its provider destination', async () => {
  const publicToken = 'replace-failed-attempt-token';
  insertRows('events', {
    id: 'event-replace-failed-attempt',
    clientId: 'client-replace-failed-attempt',
    name: 'Replace failed attempt event'
  });
  const request = insertRows('photographer_upload_requests', {
    event_id: 'event-replace-failed-attempt',
    token_hash: crypto.createHash('sha256').update(publicToken).digest('hex'),
    submission_code: 'SUB-REPLACE-01',
    status: 'active',
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    maximum_files: 20,
    maximum_total_bytes: 10_000_000,
    allowed_extensions: JSON.stringify(['.jpg']),
    category_restrictions: JSON.stringify(['people'])
  }).data[0];
  const submission = insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: request.event_id,
    drive_id: 'drive-replacement',
    category_folder_item_ids: JSON.stringify({ people: 'people-folder' }),
    upload_status: 'failed',
    submitted_at: null
  }).data[0];
  const failedAttempt = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    category_key: 'people',
    client_file_id: 'browser-file-1',
    original_filename: 'speaker.jpg',
    stored_filename: 'speaker__old.jpg',
    relative_source_path: 'day-1/speaker.jpg',
    extension: '.jpg',
    mime_type: 'image/jpeg',
    file_size_bytes: 4096,
    drive_id: submission.drive_id,
    parent_drive_item_id: 'people-folder',
    upload_status: 'uploading',
    bytes_uploaded: 2048
  }).data[0];
  const storageService = {
    async createUploadSession() {
      return {
        uploadUrl: 'https://provider.invalid/upload/new-session',
        expirationDateTime: new Date(Date.now() + 60_000).toISOString(),
        nextExpectedRanges: ['0-']
      };
    }
  };

  const cancelled = reportPublicUploadProgress(publicToken, failedAttempt.id, {
    bytesUploaded: 2048,
    status: 'CANCELLED',
    errorCode: 'CLIENT_UPLOAD_CANCELLED',
    errorMessage: 'The photographer cancelled this attempt.'
  });
  assert.equal(cancelled.status, 'cancelled');

  const replacement = await initializePublicUploadFile(publicToken, {
    categoryKey: 'people',
    filename: 'speaker.jpg',
    relativePath: 'day-1/speaker.jpg',
    size: 4096,
    mimeType: 'image/jpeg',
    clientFileId: 'browser-file-1',
    replacesMediaFileId: failedAttempt.id
  }, { storageService });

  const superseded = listRows('media_files', { filters: [{ column: 'id', value: failedAttempt.id }], single: true }).data;
  const current = listRows('media_files', { filters: [{ column: 'id', value: replacement.mediaFileId }], single: true }).data;
  assert.equal(superseded.upload_status, 'superseded_replaced_attempt');
  assert.equal(superseded.superseded_by_media_file_id, replacement.mediaFileId);
  assert.equal(superseded.parent_drive_item_id, 'people-folder');
  assert.equal(superseded.stored_filename, 'speaker__old.jpg');
  assert.notEqual(current.stored_filename, superseded.stored_filename);
  assert.equal(current.upload_status, 'uploading');
});

test('finalization advances the linked photographer task to submitted', () => {
  const publicToken = 'task-finalization-token';
  const client = insertRows('clients', { id: 'client-task-finalization', name: 'Task Client' }).data[0];
  const event = insertRows('events', {
    id: 'event-task-finalization',
    clientId: client.id,
    name: 'Task Finalization Event'
  }).data[0];
  const task = insertRows('photographer_tasks', {
    id: 'photographer-task-finalization',
    eventId: event.id,
    taskNumber: 'PT-101',
    title: 'Upload originals',
    status: 'accepted',
    assignedBy: 900
  }).data[0];
  const request = insertRows('photographer_upload_requests', {
    event_id: event.id,
    photographer_task_id: task.id,
    token_hash: crypto.createHash('sha256').update(publicToken).digest('hex'),
    submission_code: 'SUB-TASK-01',
    photographer_name: 'Test Photographer',
    status: 'active',
    expires_at: new Date(Date.now() + 60_000).toISOString()
  }).data[0];
  const submission = insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: event.id,
    drive_id: 'drive-task-finalization',
    upload_status: 'uploading',
    submitted_at: null
  }).data[0];
  insertRows('media_files', {
    submission_id: submission.id,
    event_id: event.id,
    category_key: 'people',
    original_filename: 'verified.jpg',
    stored_filename: 'verified__immutable.jpg',
    file_size_bytes: 1024,
    local_sha256: 'abc123',
    drive_id: submission.drive_id,
    drive_item_id: 'verified-item',
    verified_drive_item_id: 'verified-item',
    parent_drive_item_id: 'people-folder',
    upload_status: 'completed',
    provider_verification_status: 'verified',
    mime_verification_status: 'provider_verified',
    malware_verification_status: 'provider_no_malware_detected',
    checksum_verification_status: 'provider_verified',
    strong_provider_verification_status: 'verified'
  });

  const receipt = finalizePublicSubmission(publicToken);
  assert.match(receipt.receiptCode, /^SUB-TASK-01-/);
  assert.equal(
    listRows('photographer_tasks', { filters: [{ column: 'id', value: task.id }], single: true }).data.status,
    'submitted'
  );
});
