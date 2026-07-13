import { getMicrosoftStorageConfig } from '../config/env.js';
import { listRows, updateRows } from './localDatabase.service.js';
import { getMicrosoftIntegrationSettings } from './integrationSettings.service.js';
import { ensureOneDriveFolderPath, getOneDriveConnection, listOneDriveItems } from './oneDrive.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { writeStorageAuditLog } from './storageAudit.service.js';

function latest(rows, field) {
  return [...rows].sort((a, b) => Date.parse(b[field] || 0) - Date.parse(a[field] || 0))[0] || null;
}

export function getStudioStorageStatus() {
  const submissions = listRows('work_submissions').data;
  const files = listRows('work_submission_files').data;
  const sessions = listRows('graph_upload_sessions').data;
  const syncStates = listRows('storage_sync_state').data;
  const audits = listRows('storage_audit_logs').data;
  const integration = getMicrosoftIntegrationSettings();
  let applicationConfig;
  try {
    const config = getMicrosoftStorageConfig({ requireWriteTarget: true });
    applicationConfig = {
      valid: true, authMode: config.authMode, rootFolderName: config.rootFolderName,
      targetConfigured: Boolean(config.driveId || config.libraryName), dryRun: config.upload.dryRun
    };
  } catch (error) {
    applicationConfig = { valid: false, error: error.message };
  }

  let delegatedConnection;
  try {
    delegatedConnection = getOneDriveConnection();
  } catch (error) {
    delegatedConnection = { connected: false, status: 'credential_unavailable', error: error.message };
  }

  return {
    provider: 'Microsoft OneDrive / SharePoint',
    applicationConfig,
    delegatedConnection,
    secretStorage: integration.secretStorage,
    totals: {
      submissions: submissions.length,
      storedFiles: files.filter((file) => file.uploadStatus === 'completed').length,
      failedFiles: files.filter((file) => file.uploadStatus === 'failed').length,
      activeUploadSessions: sessions.filter((session) => ['uploading', 'failed'].includes(session.status)).length,
      expiredUploadSessions: sessions.filter((session) => session.status === 'expired').length,
      trackedFolders: listRows('storage_folders').data.length,
      trackedItems: listRows('storage_items').data.length
    },
    latestSync: latest(syncStates, 'last_sync_completed_at'),
    latestAudit: latest(audits, 'created_at'),
    generatedAt: new Date().toISOString()
  };
}

export async function testStudioStorageConnection({ storageService = new OneDriveStorageService() } = {}) {
  const startedAt = new Date().toISOString();
  try {
    const inspection = await storageService.testConnection({ dryRun: true });
    return {
      ok: true, mode: 'application', startedAt, completedAt: new Date().toISOString(),
      drive: inspection.drive, rootItem: inspection.rootItem,
      message: 'Application authentication, drive resolution, and root-folder access succeeded.'
    };
  } catch (applicationError) {
    if (!getOneDriveConnection().connected) throw applicationError;
    const listing = await listOneDriveItems({});
    return {
      ok: true, mode: 'delegated', startedAt, completedAt: new Date().toISOString(),
      itemCount: listing.items.length,
      message: 'Connected OneDrive account authentication and root-folder access succeeded.'
    };
  }
}

export async function bootstrapConnectedStudioFolders(actor) {
  const result = await ensureOneDriveFolderPath(['Paradigm-Studio', 'Events']);
  const created = result.folders.filter((folder) => folder.created).map((folder) => folder.name);
  writeStorageAuditLog({
    actorType: actor?.role || 'studio_admin', actorId: actor?.id,
    action: 'storage.connected_drive_bootstrapped',
    metadata: { path: result.path, created, folderIds: result.folders.map((folder) => folder.id) }
  });
  return {
    ok: true, path: result.path, created,
    reused: result.folders.filter((folder) => !folder.created).map((folder) => folder.name),
    message: created.length ? `Created ${created.join(' / ')}.` : 'Folder structure already exists; no duplicates were created.'
  };
}

export async function reconcileStudioStorage({ eventId = '' } = {}, actor, { storageService = new OneDriveStorageService() } = {}) {
  const submissions = listRows('work_submissions').data;
  const allowedSubmissionIds = new Set(submissions.filter((row) => !eventId || String(row.eventId) === String(eventId)).map((row) => String(row.id)));
  const fileById = new Map(listRows('work_submission_files').data.map((file) => [String(file.id), file]));
  const items = listRows('storage_items').data.filter((item) => allowedSubmissionIds.has(String(fileById.get(String(item.submissionFileId))?.submissionId)));
  const result = { checked: 0, synced: 0, missing: 0, moved: 0, renamed: 0, errors: 0 };

  for (const stored of items) {
    result.checked += 1;
    try {
      const verification = await storageService.verifyItemExists(stored.driveId, stored.itemId);
      if (!verification.exists) {
        result.missing += 1;
        updateRows('storage_items', [{ column: 'id', value: stored.id }], { syncStatus: 'missing_remote', lastVerifiedAt: new Date().toISOString() });
        continue;
      }
      const remote = verification.item;
      const moved = Boolean(stored.parentItemId && remote.parentReference?.id && stored.parentItemId !== remote.parentReference.id);
      const renamed = Boolean(stored.generatedFileName && remote.name && stored.generatedFileName !== remote.name);
      if (moved) result.moved += 1;
      if (renamed) result.renamed += 1;
      if (!moved && !renamed) result.synced += 1;
      updateRows('storage_items', [{ column: 'id', value: stored.id }], {
        syncStatus: moved || renamed ? 'remote_changed' : 'synced',
        remoteName: remote.name || stored.generatedFileName,
        remoteParentItemId: remote.parentReference?.id || stored.parentItemId,
        eTag: remote.eTag || stored.eTag,
        lastVerifiedAt: new Date().toISOString(), updatedAt: new Date().toISOString()
      });
    } catch (_error) {
      result.errors += 1;
      updateRows('storage_items', [{ column: 'id', value: stored.id }], { syncStatus: 'verification_failed', lastVerifiedAt: new Date().toISOString() });
    }
  }

  writeStorageAuditLog({ actorType: actor?.role || 'studio_admin', actorId: actor?.id, action: 'storage.reconciliation_completed', eventId: eventId || null, metadata: result });
  return { ...result, eventId: eventId || null, completedAt: new Date().toISOString() };
}
