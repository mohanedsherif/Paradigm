import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-media-pagination-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';

const { insertRows } = await import('../services/dataStore.service.js');
const {
  listAccountManagerPhotographyTaskMedia,
  getAccountManagerPhotographyTaskMediaSummary,
} = await import('../services/accountManagerCommercial.service.js');

after(() => fs.rmSync(databaseFile, { force: true }));

const TASK_ID = 'large-event-task';
const TOTAL_MEDIA = 2000;
const actor = { id: 'pagination-admin', role: 'super_admin', permissions: ['*'] };

// Cycles every fixture through the four review states the header cards and
// filters must reflect, so counts/filters below have a known-correct answer
// to check server-side filtering against instead of trusting the code under test.
function stateFor(index) {
  const bucket = index % 4;
  if (bucket === 0) return { reviewStatus: 'NEEDS_REVIEW', reviewedCategory: null, finalCategory: null };
  if (bucket === 1) return { reviewStatus: 'REVIEWED', reviewedCategory: 'backdrop', finalCategory: null };
  if (bucket === 2) return { reviewStatus: 'APPROVED', reviewedCategory: 'backdrop', finalCategory: null };
  return { reviewStatus: 'SEARCHABLE', reviewedCategory: 'signage', finalCategory: 'signage' };
}

before(() => {
  insertRows('clients', { id: `${TASK_ID}-client`, name: 'Large Event Client' });
  insertRows('events', { id: `${TASK_ID}-event`, clientId: `${TASK_ID}-client`, name: 'Large Conference', eventDate: '2026-08-20', location: 'Cairo' });
  insertRows('photographer_tasks', { id: TASK_ID, clientId: `${TASK_ID}-client`, eventId: `${TASK_ID}-event`, status: 'under_review', eventDate: '2026-08-20', location: 'Cairo' });
  insertRows('photographer_upload_requests', { id: `${TASK_ID}-request`, photographer_task_id: TASK_ID });
  insertRows('photographer_submissions', { id: `${TASK_ID}-submission`, upload_request_id: `${TASK_ID}-request` });

  const rows = Array.from({ length: TOTAL_MEDIA }, (_, index) => {
    const state = stateFor(index);
    return {
      id: `${TASK_ID}-media-${index}`,
      submission_id: `${TASK_ID}-submission`,
      original_filename: `A13A${1000 + index}.JPG`,
      stored_filename: `A13A${1000 + index}.JPG`,
      upload_status: 'completed',
      category_key: 'setup',
      ai_category: 'legacy-yolo-category',
      ai_confidence: 0.99,
      review_status: state.reviewStatus,
      reviewed_category: state.reviewedCategory,
      final_category: state.finalCategory,
    };
  });
  insertRows('media_files', rows);
});

test('the default request never returns the whole event', async () => {
  const result = await listAccountManagerPhotographyTaskMedia(actor, TASK_ID, {});
  assert.equal(result.pagination.page, 1);
  assert.equal(result.pagination.limit, 50, 'default page size must be 50');
  assert.equal(result.pagination.total, TOTAL_MEDIA);
  assert.equal(result.pagination.totalPages, Math.ceil(TOTAL_MEDIA / 50));
  assert.equal(result.items.length, 50, 'the initial response must be bounded by the page size, not the full event');
  assert.ok(result.items.every((item) => !Object.hasOwn(item, 'aiCategory') && !Object.hasOwn(item, 'aiConfidence') && !Object.hasOwn(item, 'detections')));
});

test('page 2 returns a different slice than page 1', async () => {
  const page1 = await listAccountManagerPhotographyTaskMedia(actor, TASK_ID, { page: 1, limit: 50 });
  const page2 = await listAccountManagerPhotographyTaskMedia(actor, TASK_ID, { page: 2, limit: 50 });
  const page1Ids = new Set(page1.items.map((item) => item.id));
  const page2Ids = new Set(page2.items.map((item) => item.id));
  assert.equal(page2.items.length, 50);
  assert.equal([...page2Ids].some((id) => page1Ids.has(id)), false, 'pages must not overlap');
});

test('a limit far above the maximum is clamped, never dumping the entire event', async () => {
  const result = await listAccountManagerPhotographyTaskMedia(actor, TASK_ID, { limit: 100000 });
  assert.equal(result.pagination.limit, 100, 'limit must clamp to the safe maximum');
  assert.equal(result.items.length, 100);
  assert.ok(result.items.length < TOTAL_MEDIA);
});

test('status filter is applied server-side', async () => {
  const expectedCount = Array.from({ length: TOTAL_MEDIA }, (_, index) => stateFor(index)).filter((state) => state.reviewStatus === 'NEEDS_REVIEW').length;
  const result = await listAccountManagerPhotographyTaskMedia(actor, TASK_ID, { status: 'NEEDS_REVIEW', limit: 100 });
  assert.equal(result.pagination.total, expectedCount);
  assert.ok(result.items.every((item) => item.reviewStatus === 'NEEDS_REVIEW'), 'only NEEDS_REVIEW rows must be present in a filtered response');
});

test('category filter is applied server-side', async () => {
  const expectedCount = Array.from({ length: TOTAL_MEDIA }, (_, index) => stateFor(index)).filter((state) => state.reviewedCategory === 'backdrop' || state.finalCategory === 'backdrop').length;
  const result = await listAccountManagerPhotographyTaskMedia(actor, TASK_ID, { category: 'backdrop', limit: 100 });
  assert.equal(result.pagination.total, expectedCount);
  assert.ok(result.items.every((item) => (item.finalCategory || item.reviewedCategory) === 'backdrop'));
});

test('media-summary returns aggregate counts without requiring the full list to be fetched', async () => {
  const summary = await getAccountManagerPhotographyTaskMediaSummary(actor, TASK_ID);
  const expected = Array.from({ length: TOTAL_MEDIA }, (_, index) => stateFor(index));
  assert.equal(summary.total, TOTAL_MEDIA);
  assert.equal(summary.needsReview, expected.filter((state) => state.reviewStatus === 'NEEDS_REVIEW').length);
  assert.equal(summary.approved, expected.filter((state) => ['APPROVED', 'SEARCHABLE'].includes(state.reviewStatus)).length);
  assert.equal(summary.organized, expected.filter((state) => state.reviewStatus === 'SEARCHABLE').length);
  assert.equal(summary.missingCategory, expected.filter((state) => !state.reviewedCategory && !state.finalCategory).length);
});
