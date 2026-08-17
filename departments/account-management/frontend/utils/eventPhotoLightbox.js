// Composes accessible alt text from customer-safe fields only. Deliberately
// never reads item.fileName/item.finalPath — this is the one place that
// guarantees an internal filename or OneDrive path can't leak into the DOM
// via an <img alt> attribute.
export function buildLightboxAltText(item = {}) {
  const category = item.category || item.finalCategory || '';
  const event = item.eventName || '';
  const client = item.clientName || '';
  const subject = category ? `${category} photo` : 'Event photo';
  const context = [event, client].filter(Boolean).join(', ');
  return context ? `${subject} — ${context}` : subject;
}

const LIGHTBOX_KEY_ACTIONS = { Escape: 'close', ArrowLeft: 'prev', ArrowRight: 'next' };

// Ignores modifier-held presses so the lightbox never fights a browser/OS
// shortcut (e.g. Cmd+ArrowLeft for back-navigation).
export function resolveLightboxKeyAction(key, modifiers = {}) {
  if (modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey) return null;
  return LIGHTBOX_KEY_ACTIONS[key] || null;
}

// Loading state machine: idle -> loading -> (loaded | error), with exactly
// one silent auto-retry on failure before surfacing the permanent error (the
// silent retry is what covers "secure URL expired, refresh and retry once" —
// the backend preview endpoint mints a fresh signed URL on every request, so
// a plain re-request already is the refresh). A manual 'retry' after a
// permanent error starts a fresh cycle rather than failing immediately.
export function nextLightboxImageState(state, event) {
  const current = state || { status: 'idle', retried: false };
  switch (event?.type) {
    case 'start':
    case 'retry':
      return { status: 'loading', retried: false };
    case 'loaded':
      return { status: 'loaded', retried: current.retried };
    case 'error':
      return current.retried
        ? { status: 'error', retried: true }
        : { status: 'loading', retried: true };
    default:
      return current;
  }
}

// Horizontal-swipe detection that ignores vertical-dominant gestures (a
// vertical scroll shouldn't be misread as a page-change swipe).
export function swipeDirection(deltaX, deltaY, threshold = 50) {
  if (Math.abs(deltaX) < threshold) return null;
  if (Math.abs(deltaX) <= Math.abs(deltaY)) return null;
  return deltaX < 0 ? 'next' : 'prev';
}
