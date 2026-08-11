import { insertRows } from './dataStore.service.js';

// Exact names kept for clarity/readability; the pattern below is what actually
// guarantees coverage, since secrets show up under inconsistent casing/spelling
// across the two Graph client implementations (e.g. refreshToken, refresh_token,
// client_secret, Authorization).
const sensitiveKeys = new Set([
  'accessToken',
  'clientSecret',
  'refreshToken',
  'uploadUrl',
  'downloadUrl',
  'publicToken',
  'token',
  'certificate',
  'privateKey'
]);

const sensitiveKeyPattern = /token|secret|password|passwd|credential|privatekey|certificate|authorization|apikey|api_key/i;

function isSensitiveKey(key) {
  return sensitiveKeys.has(key) || sensitiveKeyPattern.test(key);
}

function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key,
    isSensitiveKey(key) ? '[redacted]' : scrub(entry)
  ]));
}

export function writeStorageAuditLog({
  actorType = 'system',
  actorId = null,
  action,
  eventId = null,
  submissionId = null,
  mediaFileId = null,
  driveItemId = null,
  requestId = null,
  status = 'success',
  metadata = {}
}) {
  return insertRows('storage_audit_logs', {
    actorType,
    actorId,
    action,
    eventId,
    submissionId,
    mediaFileId,
    driveItemId,
    requestId,
    status,
    safe_metadata_json: JSON.stringify(scrub(metadata)),
    created_at: new Date().toISOString()
  }).data[0];
}

export function createStorageEvent(type, payload) {
  return insertRows('storage_events', {
    type,
    payload: scrub(payload),
    status: 'pending',
    created_at: new Date().toISOString()
  }).data[0];
}
