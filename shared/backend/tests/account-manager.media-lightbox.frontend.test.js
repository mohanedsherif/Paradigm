import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const componentSource = fs.readFileSync(
  new URL('../../../departments/account-management/frontend/components/EventPhotoLightbox.jsx', import.meta.url),
  'utf8',
);
const pageSource = fs.readFileSync(
  new URL('../../../departments/account-management/frontend/pages/MediaDeliveryPages.jsx', import.meta.url),
  'utf8',
);
const stylesSource = fs.readFileSync(new URL('../../../app/frontend/styles.css', import.meta.url), 'utf8');

test('the lightbox is a labeled, modal dialog', () => {
  assert.match(componentSource, /role="dialog"/);
  assert.match(componentSource, /aria-modal="true"/);
  assert.match(componentSource, /aria-label="Event photo preview"/);
});

test('Escape, ArrowLeft, and ArrowRight are wired through the shared key-action resolver', () => {
  assert.match(componentSource, /resolveLightboxKeyAction\(event\.key, event\)/);
  assert.match(componentSource, /action === 'close'/);
  assert.match(componentSource, /action === 'prev'/);
  assert.match(componentSource, /action === 'next'/);
});

test('focus is trapped, background scroll is locked, and focus returns to the trigger on close', () => {
  assert.match(componentSource, /document\.body\.style\.overflow = 'hidden'/);
  assert.match(componentSource, /document\.body\.style\.overflow = ''/);
  assert.match(componentSource, /returnFocusRef\.current = document\.activeElement/);
  assert.match(componentSource, /returnFocusRef\.current instanceof HTMLElement.*\.focus\(\)/);
  assert.match(componentSource, /event\.key === 'Tab'/);
});

test('every icon-only control has an accessible label', () => {
  for (const label of ['Zoom out', 'Reset zoom', 'Zoom in', 'Previous photo', 'Next photo', 'Close']) {
    assert.match(componentSource, new RegExp(`aria-label="${label}"`), `missing aria-label="${label}"`);
  }
  assert.match(componentSource, /aria-label=\{isFullscreen \? 'Exit fullscreen' : 'View fullscreen'\}/);
});

test('the position counter follows the "N of total" shape', () => {
  assert.match(componentSource, /\{index \+ 1\} of \{total \|\| items\.length\}/);
});

test('loading, error, and retry states are present with the required friendly copy', () => {
  assert.match(componentSource, /This photo could not be loaded\. Please try again\./);
  assert.match(componentSource, /onClick=\{retryLoad\}/);
  assert.match(componentSource, /event-lightbox__skeleton/);
});

test('the lightbox title never uses internal/administrative language, and no raw filename, storage path, or AI metadata is ever interpolated into it', () => {
  assert.match(componentSource, />Event Photo</);
  assert.doesNotMatch(componentSource, /SECURE PREVIEW/);
  for (const forbidden of ['item.fileName', 'item.finalPath', 'item.similarity', 'item.aiConfidence', 'item.aiCategory', 'oneDriveItemId', 'oneDriveDriveId']) {
    assert.ok(!componentSource.includes(forbidden), `lightbox must never render ${forbidden}`);
  }
});

test('the info panel exposes only client, event, date, and category, plus an optional caption', () => {
  assert.match(componentSource, />Client</);
  assert.match(componentSource, />Event</);
  assert.match(componentSource, />Date</);
  assert.match(componentSource, />Category</);
  assert.match(componentSource, /item\.caption/);
});

test('only the currently displayed photo issues a network request — no separate probe image duplicates the fetch', () => {
  assert.doesNotMatch(componentSource, /new window\.Image\(\)/);
  assert.match(componentSource, /onLoad=\{handleImageLoad\}/);
  assert.match(componentSource, /onError=\{handleImageError\}/);
});

test('only the immediately adjacent (previous/next) photos are preloaded, never the whole list', () => {
  const preloadCalls = componentSource.match(/useImagePreload\(items\[/g) || [];
  assert.equal(preloadCalls.length, 2, 'expected exactly two preload call sites (previous and next)');
  assert.match(componentSource, /items\[index - 1\]/);
  assert.match(componentSource, /items\[index \+ 1\]/);
});

test('lightbox images fit inside the available frame at 100 percent zoom', () => {
  assert.match(stylesSource, /\.event-lightbox__frame\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*overflow:\s*hidden;/s);
  assert.match(stylesSource, /\.event-lightbox__image\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*object-fit:\s*contain;[^}]*transform-origin:\s*center;/s);
});

test('the media page opens the lightbox by list position and wires load-more into its next-navigation boundary', () => {
  assert.match(pageSource, /setLightbox\(\{ source: 'folder', index: itemIndex \}\)/);
  assert.match(pageSource, /setLightbox\(\{ source: 'search', index: itemIndex \}\)/);
  assert.match(pageSource, /onLoadMore=\{activeList\.loadMore\}/);
});
