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
const englishSource = fs.readFileSync(new URL('../../../app/frontend/i18n/locales/accountManager.en.js', import.meta.url), 'utf8');

test('the lightbox is a labeled, modal dialog', () => {
  assert.match(componentSource, /role="dialog"/);
  assert.match(componentSource, /aria-modal="true"/);
  assert.match(componentSource, /aria-label=\{t\('accountManager\.lightbox\.previewLabel'\)\}/);
  assert.match(englishSource, /previewLabel: 'Event photo preview'/);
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
  for (const key of ['zoomOut', 'resetZoom', 'zoomIn', 'previousPhoto', 'nextPhoto', 'close']) {
    assert.match(componentSource, new RegExp(`aria-label=\\{t\\('accountManager\\.lightbox\\.${key}'\\)\\}`), `missing translated aria-label for ${key}`);
  }
  assert.match(componentSource, /aria-label=\{isFullscreen \? t\('accountManager\.lightbox\.exitFullscreen'\) : t\('accountManager\.lightbox\.viewFullscreen'\)\}/);
  for (const label of ['Zoom out', 'Reset zoom', 'Zoom in', 'Previous photo', 'Next photo', 'Close', 'Exit fullscreen', 'View fullscreen']) {
    assert.match(englishSource, new RegExp(`'${label}'`));
  }
});

test('the position counter follows the "N of total" shape', () => {
  assert.match(componentSource, /countOfTotal', \{ index: index \+ 1, total: total \|\| items\.length \}/);
  assert.match(englishSource, /countOfTotal: '\{\{index\}\} of \{\{total\}\}'/);
});

test('loading, error, and retry states are present with the required friendly copy', () => {
  assert.match(componentSource, /accountManager\.lightbox\.loadError/);
  assert.match(englishSource, /This photo could not be loaded\. Please try again\./);
  assert.match(componentSource, /onClick=\{retryLoad\}/);
  assert.match(componentSource, /event-lightbox__skeleton/);
});

test('the lightbox title never uses internal/administrative language, and no raw filename, storage path, or AI metadata is ever interpolated into it', () => {
  assert.match(componentSource, /accountManager\.lightbox\.eventPhoto/);
  assert.match(englishSource, /eventPhoto: 'Event Photo'/);
  assert.doesNotMatch(componentSource, /SECURE PREVIEW/);
  for (const forbidden of ['item.fileName', 'item.finalPath', 'item.similarity', 'item.aiConfidence', 'item.aiCategory', 'oneDriveItemId', 'oneDriveDriveId']) {
    assert.ok(!componentSource.includes(forbidden), `lightbox must never render ${forbidden}`);
  }
});

test('the info panel exposes only client, event, date, and category, plus an optional caption', () => {
  assert.match(componentSource, /accountManager\.labels\.client/);
  assert.match(componentSource, /accountManager\.labels\.event/);
  assert.match(componentSource, /accountManager\.lightbox\.date/);
  assert.match(componentSource, /accountManager\.labels\.category/);
  for (const label of ['Client', 'Event', 'Date', 'Category']) assert.match(englishSource, new RegExp(`'${label}'`));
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
