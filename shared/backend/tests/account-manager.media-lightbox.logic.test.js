import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildLightboxAltText,
  nextLightboxImageState,
  resolveLightboxKeyAction,
  swipeDirection,
} from '../../../departments/account-management/frontend/utils/eventPhotoLightbox.js';

test('alt text is built from customer-safe fields only and never touches fileName/finalPath', () => {
  const alt = buildLightboxAltText({
    fileName: 'A13A4821.JPG',
    finalPath: '/Vodafone/2026-08-11/02_Post_Event/Photos/02_Podium/A13A4821.JPG',
    category: 'Podium',
    eventName: 'Aurora Launch',
    clientName: 'Vodafone',
  });
  assert.equal(alt, 'Podium photo — Aurora Launch, Vodafone');
  assert.doesNotMatch(alt, /A13A4821/i);
  assert.doesNotMatch(alt, /\.jpg/i);
  assert.doesNotMatch(alt, /Post_Event|Photos/);
});

test('alt text degrades gracefully with missing fields instead of throwing or leaking internals', () => {
  assert.equal(buildLightboxAltText({}), 'Event photo');
  assert.equal(buildLightboxAltText({ eventName: 'Aurora Launch' }), 'Event photo — Aurora Launch');
  assert.equal(buildLightboxAltText({ finalCategory: 'Signage' }), 'Signage photo');
});

test('key action mapping covers exactly Escape/ArrowLeft/ArrowRight and ignores everything else', () => {
  assert.equal(resolveLightboxKeyAction('Escape'), 'close');
  assert.equal(resolveLightboxKeyAction('ArrowLeft'), 'prev');
  assert.equal(resolveLightboxKeyAction('ArrowRight'), 'next');
  assert.equal(resolveLightboxKeyAction('Enter'), null);
  assert.equal(resolveLightboxKeyAction('a'), null);
});

test('key action mapping ignores modifier-held presses so it never fights a browser shortcut', () => {
  assert.equal(resolveLightboxKeyAction('ArrowLeft', { metaKey: true }), null);
  assert.equal(resolveLightboxKeyAction('ArrowLeft', { ctrlKey: true }), null);
  assert.equal(resolveLightboxKeyAction('Escape', { altKey: true }), null);
});

test('image load state machine retries exactly once before permanent failure', () => {
  let state = nextLightboxImageState(undefined, { type: 'start' });
  assert.deepEqual(state, { status: 'loading', retried: false });

  state = nextLightboxImageState(state, { type: 'error' });
  assert.deepEqual(state, { status: 'loading', retried: true }, 'first failure triggers one silent retry');

  state = nextLightboxImageState(state, { type: 'error' });
  assert.deepEqual(state, { status: 'error', retried: true }, 'second failure is permanent');

  state = nextLightboxImageState(state, { type: 'retry' });
  assert.deepEqual(state, { status: 'loading', retried: false }, 'a manual retry gets a fresh cycle, not an immediate failure');
});

test('image load state machine resolves to loaded and preserves whether a retry happened', () => {
  const afterRetry = nextLightboxImageState({ status: 'loading', retried: true }, { type: 'loaded' });
  assert.deepEqual(afterRetry, { status: 'loaded', retried: true });
});

test('swipe direction requires a horizontal-dominant gesture past the threshold', () => {
  assert.equal(swipeDirection(-80, 5, 50), 'next');
  assert.equal(swipeDirection(80, -5, 50), 'prev');
  assert.equal(swipeDirection(-30, 5, 50), null, 'below threshold');
  assert.equal(swipeDirection(-80, 120, 50), null, 'vertical-dominant, likely a scroll');
});
