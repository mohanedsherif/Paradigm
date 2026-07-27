import crypto from 'crypto';
import { env } from '../config/env.js';

const DEFAULT_TTL_MS = 5 * 60 * 1000;

function signingSecret() {
  const secret = env.secureStorageKey || '';
  if (!secret && process.env.NODE_ENV === 'production') {
    const error = new Error('Media access signing key is not configured.');
    error.status = 503;
    error.code = 'MEDIA_ACCESS_SIGNING_KEY_MISSING';
    throw error;
  }
  return secret || 'development-media-access-signing-key';
}

function hmac(payload) {
  return crypto.createHmac('sha256', signingSecret()).update(payload).digest('base64url');
}

function subjectForActor(actor) {
  return String(actor?.profileId || actor?.id || '').trim();
}

function signaturePayload({ mediaId, mode, subject, expires }) {
  return [mediaId, mode, subject, expires].map((value) => String(value || '')).join('.');
}

export function createSignedMediaAccessPath(mediaId, mode, actor, { ttlMs = DEFAULT_TTL_MS } = {}) {
  const normalizedMode = mode === 'download' ? 'download' : 'preview';
  const subject = subjectForActor(actor);
  if (!subject) {
    const error = new Error('Authenticated user is required to sign media access.');
    error.status = 401;
    error.code = 'MEDIA_ACCESS_AUTH_REQUIRED';
    throw error;
  }
  const expires = Date.now() + ttlMs;
  const signature = hmac(signaturePayload({ mediaId, mode: normalizedMode, subject, expires }));
  const params = new URLSearchParams({ expires: String(expires), subject, signature });
  return `/api/media/${encodeURIComponent(mediaId)}/${normalizedMode}?${params.toString()}`;
}

export function verifySignedMediaAccess({ mediaId, mode, expires, subject, signature }) {
  const normalizedMode = mode === 'download' ? 'download' : 'preview';
  const numericExpires = Number(expires);
  if (!mediaId || !subject || !signature || !Number.isFinite(numericExpires)) {
    const error = new Error('A valid signed media access URL is required.');
    error.status = 403;
    error.code = 'MEDIA_ACCESS_SIGNATURE_REQUIRED';
    throw error;
  }
  if (numericExpires < Date.now()) {
    const error = new Error('This signed media access URL has expired.');
    error.status = 410;
    error.code = 'MEDIA_ACCESS_SIGNATURE_EXPIRED';
    throw error;
  }
  const expected = hmac(signaturePayload({ mediaId, mode: normalizedMode, subject, expires: numericExpires }));
  if (
    expected.length !== String(signature).length ||
    !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(String(signature)))
  ) {
    const error = new Error('The signed media access URL is invalid.');
    error.status = 403;
    error.code = 'MEDIA_ACCESS_SIGNATURE_INVALID';
    throw error;
  }
  return { mediaId, mode: normalizedMode, subject, expires: numericExpires };
}
