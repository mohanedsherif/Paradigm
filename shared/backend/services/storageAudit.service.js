import { insertRows } from './localDatabase.service.js';

const sensitiveKeys = new Set([
  'accessToken',
  'clientSecret',
  'uploadUrl',
  'downloadUrl',
  'publicToken',
  'token',
  'certificate',
  'privateKey'
]);

function scrub(value) {
  if (Array.isArray(value)) return value.map(scrub);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [
    key,
    sensitiveKeys.has(key) ? '[redacted]' : scrub(entry)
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
