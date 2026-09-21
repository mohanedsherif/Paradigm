import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import {
  getPhotographyGalleryAccess,
  getPhotographyGalleryActionState,
} from '../../../departments/account-management/frontend/utils/photographyGalleryState.js';

test('photography gallery exposes a review transition before edit actions', () => {
  assert.deepEqual(getPhotographyGalleryAccess('ready'), {
    status: 'ready',
    canReview: true,
    editable: false,
    canStartReview: true,
  });
  assert.deepEqual(getPhotographyGalleryAccess('under_review'), {
    status: 'under_review',
    canReview: true,
    editable: true,
    canStartReview: false,
  });
  assert.equal(getPhotographyGalleryAccess('waiting_for_upload').canReview, false);
});

test('photography gallery actions require selection, category, edit access, and an idle request', () => {
  assert.deepEqual(getPhotographyGalleryActionState({
    editable: true,
    pending: false,
    selectedCount: 1,
    targetCategory: 'general',
  }), {
    moveDisabled: false,
    removeDisabled: false,
  });

  assert.equal(getPhotographyGalleryActionState({ editable: true, pending: false, selectedCount: 0, targetCategory: 'general' }).removeDisabled, true);
  assert.equal(getPhotographyGalleryActionState({ editable: true, pending: false, selectedCount: 1, targetCategory: '' }).moveDisabled, true);
  assert.equal(getPhotographyGalleryActionState({ editable: true, pending: true, selectedCount: 1, targetCategory: 'general' }).removeDisabled, true);
});

test('photography gallery keeps selection and action feedback discoverable', () => {
  const source = fs.readFileSync(new URL('../../../departments/account-management/frontend/pages/RequestPhotographyPages.jsx', import.meta.url), 'utf8');
  assert.match(source, /startPhotographyReview\(taskId\)/);
  assert.match(source, /aria-pressed=\{selected\}/);
  assert.match(source, />Select All</);
  assert.match(source, /\{selectedMedia\.length\} of \{media\.length\} selected/);
  assert.match(source, /error=\{galleryAction\.error \|\| galleryWarning\}/);
});

test('photography gallery thumbnails fall back gracefully when a preview fails to load', () => {
  const source = fs.readFileSync(new URL('../../../departments/account-management/frontend/pages/RequestPhotographyPages.jsx', import.meta.url), 'utf8');
  assert.match(source, /resolveApiAssetUrl\(item\.thumbnailUrl \|\| item\.previewUrl\)/);
  assert.match(source, /onError=\{\(\) => setBrokenPreviews/);
  assert.match(source, /brokenPreviews\.has\(item\.id\)/);
  assert.match(source, /Preview unavailable/);
});

test('photography review pages do not expose legacy AI detection controls or labels', () => {
  const requestPage = fs.readFileSync(new URL('../../../departments/account-management/frontend/pages/RequestPhotographyPages.jsx', import.meta.url), 'utf8');
  const reviewPage = fs.readFileSync(new URL('../../../departments/account-management/frontend/pages/PhotographerTaskReviewPage.jsx', import.meta.url), 'utf8');
  for (const source of [requestPage, reviewPage]) {
    assert.doesNotMatch(source, /aiSuggestedCategory|aiConfidence|detections|Use AI suggestion|Low Confidence/i);
  }
});

test('the shared API client defaults to the same origin used by the Vite proxy', () => {
  const source = fs.readFileSync(new URL('../../frontend/services/api.js', import.meta.url), 'utf8');
  assert.match(source, /VITE_API_BASE_URL/);
  assert.doesNotMatch(source, /localhost:3001|\$\{hostname\}:3001/);
});

test('photographer-upload media previews use the raw media access route keyed by media_files.id, not the published-package route or an AI detection row id', () => {
  const source = fs.readFileSync(new URL('../../../shared/backend/services/accountManagerCommercial.service.js', import.meta.url), 'utf8');
  assert.match(source, /`\/api\/account-manager\/media\/\$\{encodeURIComponent\(`raw:\$\{String\(file\.id\)\}`\)\}\/preview`/);
  assert.doesNotMatch(source, /raw:\$\{String\(match\.id\)\}/);
});
