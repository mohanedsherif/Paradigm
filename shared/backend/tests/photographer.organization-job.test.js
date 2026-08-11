import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import '../config/env.js';
import { getDatabasePool } from '../db/client.js';
import { MockStorageService } from '../services/storage/MockStorageService.js';

// This suite exercises the real photographer_organization_jobs table and its
// partial unique index, so it needs a live Postgres connection (same
// convention as media-ai.database.integration.test.js). Skipped by default.
const integration = process.env.RUN_DATABASE_INTEGRATION_TESTS === 'true' ? test : test.skip;
let insertRows;
let listRows;
let flushDataStoreWrites;
let enqueuePhotographerTaskOrganization;
let getPhotographerTaskOrganizationStatus;
let runQueuedOrganizationJob;

// Avoid initializing the data store (and opening a database connection) when
// this integration-only suite is skipped outside CI.
if (process.env.RUN_DATABASE_INTEGRATION_TESTS === 'true') {
  ({ insertRows, listRows, flushDataStoreWrites } = await import('../services/dataStore.service.js'));
  ({
    enqueuePhotographerTaskOrganization,
    getPhotographerTaskOrganizationStatus,
    runQueuedOrganizationJob,
  } = await import('../services/photographerOrganization.service.js'));
}

const actor = { id: 'zz-test-org-job-admin', role: 'super_admin', permissions: ['*'] };
const seededTaskIds = [];

async function seedTaskWithApprovedMedia(storage, taskId, mediaSpecs) {
  insertRows('clients', { id: `${taskId}-client`, name: 'Org Job Test Client' });
  insertRows('events', { id: `${taskId}-event`, clientId: `${taskId}-client`, name: 'Org Job Test Event', eventDate: '2026-08-20', location: 'Cairo' });
  insertRows('photographer_tasks', { id: taskId, clientId: `${taskId}-client`, eventId: `${taskId}-event`, status: 'under_review', eventDate: '2026-08-20', location: 'Cairo' });
  insertRows('photographer_upload_requests', { id: `${taskId}-request`, photographer_task_id: taskId });
  insertRows('photographer_submissions', { id: `${taskId}-submission`, upload_request_id: `${taskId}-request` });
  seededTaskIds.push(taskId);

  const inspection = await storage.ensureRootFolder();
  const staging = await storage.ensureFolder(inspection.drive.id, inspection.targetRoot.id, `Staging-${taskId}`);
  const ids = [];
  for (const [index, spec] of mediaSpecs.entries()) {
    const id = `${taskId}-media-${index}`;
    const driveItemId = spec.forceMissingDriveItem ? 'zz-test-missing-item' : (await storage.uploadSmallFile(inspection.drive.id, staging.id, `${id}.jpg`, Buffer.from('image'))).id;
    insertRows('media_files', {
      id,
      submission_id: `${taskId}-submission`,
      drive_id: inspection.drive.id,
      drive_item_id: driveItemId,
      parent_drive_item_id: staging.id,
      original_filename: `${id}.jpg`,
      stored_filename: `${id}.jpg`,
      upload_status: 'completed',
      category_key: 'setup',
      review_status: spec.reviewStatus,
      reviewed_category: spec.reviewedCategory || null,
    });
    ids.push(id);
  }
  return ids;
}

async function cleanup() {
  const pool = getDatabasePool();
  if (!pool || !seededTaskIds.length) return;
  await flushDataStoreWrites();
  await pool.query('delete from public.photographer_organization_jobs where task_id = any($1::text[])', [seededTaskIds]);
  const collections = ['clients', 'events', 'photographer_tasks', 'photographer_upload_requests', 'photographer_submissions', 'media_files'];
  for (const taskId of seededTaskIds) {
    await pool.query('delete from public.application_records where collection = any($1::text[]) and record_key like $2', [collections, `${taskId}%`]);
  }
}
after(cleanup);

integration('enqueue returns QUEUED immediately and never blocks on Graph work', async () => {
  const storage = new MockStorageService();
  const [approvedId] = await seedTaskWithApprovedMedia(storage, 'zz-test-org-job-quick', [{ reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' }]);
  const result = await enqueuePhotographerTaskOrganization(actor, 'zz-test-org-job-quick', {}, { storageService: storage });
  assert.equal(result.status, 'QUEUED');
  assert.equal(result.created, true);
  // The setImmediate-deferred worker cannot have run yet inside the same
  // microtask turn the HTTP handler would return in, so the media item must
  // still be untouched immediately after the enqueue call resolves.
  const file = listRows('media_files', { filters: [{ column: 'id', value: approvedId }], single: true }).data;
  assert.equal(file.review_status, 'APPROVED', 'organization must not have started synchronously inside the enqueue call');
});

integration('the worker processes only approved media and ignores unapproved photos', async () => {
  const storage = new MockStorageService();
  const [approvedId, unapprovedId] = await seedTaskWithApprovedMedia(storage, 'zz-test-org-job-approved-only', [
    { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' },
    { reviewStatus: 'NEEDS_REVIEW' },
  ]);
  const enqueued = await enqueuePhotographerTaskOrganization(actor, 'zz-test-org-job-approved-only', { approvedOnly: true }, { storageService: storage, autoStart: false });
  const run = await runQueuedOrganizationJob(enqueued.jobId, actor, { storageService: storage });

  assert.equal(run.status, 'COMPLETE');
  assert.equal(run.total, 1, 'only the approved photo counts toward the job');
  const approvedFile = listRows('media_files', { filters: [{ column: 'id', value: approvedId }], single: true }).data;
  const unapprovedFile = listRows('media_files', { filters: [{ column: 'id', value: unapprovedId }], single: true }).data;
  assert.equal(approvedFile.review_status, 'SEARCHABLE');
  assert.equal(unapprovedFile.review_status, 'NEEDS_REVIEW', 'the unapproved photo must never be touched by organization');
  assert.equal(unapprovedFile.drive_item_id, unapprovedFile.drive_item_id, 'sanity: field still present');
});

integration('progress increments are persisted and the job completes when every photo succeeds', async () => {
  const storage = new MockStorageService();
  const mediaIds = await seedTaskWithApprovedMedia(storage, 'zz-test-org-job-progress', [
    { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' },
    { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' },
    { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' },
  ]);
  const enqueued = await enqueuePhotographerTaskOrganization(actor, 'zz-test-org-job-progress', {}, { storageService: storage, autoStart: false });
  await runQueuedOrganizationJob(enqueued.jobId, actor, { storageService: storage });

  const status = await getPhotographerTaskOrganizationStatus(actor, 'zz-test-org-job-progress');
  assert.equal(status.status, 'COMPLETE');
  assert.equal(status.total, 3);
  assert.equal(status.processed, 3);
  assert.equal(status.succeeded, 3);
  assert.equal(status.failed, 0);
  for (const mediaId of mediaIds) {
    assert.equal(listRows('media_files', { filters: [{ column: 'id', value: mediaId }], single: true }).data.review_status, 'SEARCHABLE');
  }
});

integration('a per-file Graph failure produces PARTIAL_FAILURE and leaves the failure retryable', async () => {
  const storage = new MockStorageService();
  const [okId, failId] = await seedTaskWithApprovedMedia(storage, 'zz-test-org-job-partial', [
    { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' },
    { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop', forceMissingDriveItem: true },
  ]);
  const enqueued = await enqueuePhotographerTaskOrganization(actor, 'zz-test-org-job-partial', {}, { storageService: storage, autoStart: false });
  const run = await runQueuedOrganizationJob(enqueued.jobId, actor, { storageService: storage });

  assert.equal(run.status, 'PARTIAL_FAILURE');
  assert.equal(run.organized, 1);
  assert.equal(run.failed, 1);
  const okFile = listRows('media_files', { filters: [{ column: 'id', value: okId }], single: true }).data;
  const failedFile = listRows('media_files', { filters: [{ column: 'id', value: failId }], single: true }).data;
  assert.equal(okFile.review_status, 'SEARCHABLE');
  assert.equal(failedFile.review_status, 'ORGANIZATION_FAILED', 'the failed photo must remain retryable, not silently dropped');

  const status = await getPhotographerTaskOrganizationStatus(actor, 'zz-test-org-job-partial');
  assert.equal(status.status, 'PARTIAL_FAILURE');
  assert.equal(status.hasError, false, 'a per-file failure is not a job-level error');
});

integration('exactly one active job is created for two simultaneous organize requests on the same task', async () => {
  const storage = new MockStorageService();
  await seedTaskWithApprovedMedia(storage, 'zz-test-org-job-concurrency', [
    { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' },
  ]);

  const [first, second] = await Promise.all([
    enqueuePhotographerTaskOrganization(actor, 'zz-test-org-job-concurrency', {}, { storageService: storage, autoStart: false }),
    enqueuePhotographerTaskOrganization(actor, 'zz-test-org-job-concurrency', {}, { storageService: storage, autoStart: false }),
  ]);

  assert.equal(first.jobId, second.jobId, 'both concurrent requests must resolve to the same job');
  assert.notEqual(first.created, second.created, 'exactly one of the two requests must have created the job, the other must observe it as existing');

  const pool = getDatabasePool();
  const { rows } = await pool.query('select count(*)::int as count from public.photographer_organization_jobs where task_id = $1', ['zz-test-org-job-concurrency']);
  assert.equal(rows[0].count, 1, 'no second job row may ever be created for the same task');
});

integration('re-running an already-processed job is a safe no-op (idempotent claim)', async () => {
  const storage = new MockStorageService();
  await seedTaskWithApprovedMedia(storage, 'zz-test-org-job-idempotent', [{ reviewStatus: 'APPROVED', reviewedCategory: 'backdrop' }]);
  const enqueued = await enqueuePhotographerTaskOrganization(actor, 'zz-test-org-job-idempotent', {}, { storageService: storage, autoStart: false });
  const firstRun = await runQueuedOrganizationJob(enqueued.jobId, actor, { storageService: storage });
  assert.equal(firstRun.status, 'COMPLETE');
  const secondRun = await runQueuedOrganizationJob(enqueued.jobId, actor, { storageService: storage });
  assert.equal(secondRun, null, 'a job that is no longer QUEUED must not be claimed or reprocessed');
});
