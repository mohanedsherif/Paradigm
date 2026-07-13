import { graphRequest, toDriveItemSummary } from './microsoftGraph.service.js';
import { insertRows, listRows, updateRows, upsertRow } from './localDatabase.service.js';
import { writeStorageAuditLog } from './storageAudit.service.js';
import { decryptSensitiveValue, encryptSensitiveValue } from './secureValue.service.js';

function nowIso() {
  return new Date().toISOString();
}

function syncStateId(driveId, scopeItemId) {
  return `${driveId}:${scopeItemId || 'root'}`;
}

function getSyncState(driveId, scopeItemId) {
  return listRows('storage_sync_state', {
    filters: [{ column: 'id', value: syncStateId(driveId, scopeItemId) }],
    single: true
  }).data;
}

export async function initialDeltaSync(driveId, scopeItemId = 'root', { fetchImpl } = {}) {
  return processDeltaPage(driveId, scopeItemId, `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(scopeItemId)}/delta`, { fetchImpl });
}

export async function continueDeltaSync(driveId, scopeItemId = 'root', { fetchImpl } = {}) {
  const state = getSyncState(driveId, scopeItemId);
  if (!state?.delta_link_encrypted) {
    return initialDeltaSync(driveId, scopeItemId, { fetchImpl });
  }
  return processDeltaPage(driveId, scopeItemId, decryptSensitiveValue(state.delta_link_encrypted), { fetchImpl });
}

export async function processDeltaPage(driveId, scopeItemId, deltaUrl, { fetchImpl } = {}) {
  upsertRow('storage_sync_state', {
    id: syncStateId(driveId, scopeItemId),
    drive_id: driveId,
    scope_item_id: scopeItemId,
    last_sync_started_at: nowIso(),
    status: 'running',
    error: ''
  }, 'id');

  let url = deltaUrl;
  let processed = 0;
  let deltaLink = '';

  while (url) {
    const page = await graphRequest(url, { fetchImpl });
    for (const item of page.value || []) {
      reconcileDriveItem(driveId, item);
      processed += 1;
    }
    url = page['@odata.nextLink'] || '';
    deltaLink = page['@odata.deltaLink'] || deltaLink;
  }

  saveDeltaCursor(driveId, scopeItemId, deltaLink);
  updateRows('storage_sync_state', [{ column: 'id', value: syncStateId(driveId, scopeItemId) }], {
    last_sync_completed_at: nowIso(),
    status: 'completed',
    error: ''
  });
  return { driveId, scopeItemId, processed, status: 'completed' };
}

export function saveDeltaCursor(driveId, scopeItemId, deltaLink) {
  return updateRows('storage_sync_state', [{ column: 'id', value: syncStateId(driveId, scopeItemId) }], {
    delta_link_encrypted: deltaLink ? encryptSensitiveValue(deltaLink) : ''
  }).data[0];
}

export function reconcileDriveItem(driveId, item) {
  if (item.deleted) return handleDeletedDriveItem(driveId, item);
  const summary = toDriveItemSummary(item);
  const file = listRows('media_files', {
    filters: [{ column: 'drive_item_id', value: item.id }],
    single: true
  }).data;

  if (!file) {
    return insertRows('storage_audit_logs', {
      actor_type: 'system',
      action: 'sync.external_item_detected',
      drive_item_id: item.id,
      status: 'needs_classification',
      safe_metadata_json: JSON.stringify({ driveId, name: item.name, parentId: item.parentReference?.id || null }),
      created_at: nowIso()
    }).data[0];
  }

  return updateRows('media_files', [{ column: 'id', value: file.id }], {
    remote_path: item.parentReference?.path || file.remote_path,
    stored_filename: item.name || file.stored_filename,
    e_tag: item.eTag || file.e_tag,
    c_tag: item.cTag || file.c_tag,
    web_url: item.webUrl || file.web_url,
    sync_status: 'synced'
  }).data[0] || summary;
}

export function handleDeletedDriveItem(driveId, item) {
  const file = listRows('media_files', {
    filters: [{ column: 'drive_item_id', value: item.id }],
    single: true
  }).data;
  if (!file) return null;
  const updated = updateRows('media_files', [{ column: 'id', value: file.id }], {
    upload_status: 'deleted_remote',
    sync_status: 'deleted_remote'
  }).data[0];
  writeStorageAuditLog({
    actorType: 'system',
    action: 'sync.remote_deleted',
    eventId: file.event_id,
    submissionId: file.submission_id,
    mediaFileId: file.id,
    driveItemId: item.id,
    metadata: { driveId }
  });
  return updated;
}
