import { getMicrosoftStorageConfig } from '../config/env.js';
import { storageTaxonomy, getPhotographerCategories } from '../config/storageTaxonomy.js';
import { buildClientFolderName, buildEventFolderName, buildSubmissionFolderName, sanitizeCode } from '../utils/storageNaming.js';
import { ensureFolder, ensureFolderTree, inspectStorage } from './graphDrive.service.js';
import { insertRows, listRows, updateRows, upsertRow } from './dataStore.service.js';
import { writeStorageAuditLog } from './storageAudit.service.js';

const eventTopFolders = {
  admin: '00_Event_Admin',
  submissions: '01_Photographer_Submissions',
  studio: '02_Studio_Working',
  approved: '03_Approved',
  deliverables: '04_Final_Deliverables',
  archive: '99_Archive'
};

const eventSubFolders = {
  [eventTopFolders.studio]: ['Selections', 'Work_In_Progress', 'Design_Versions', 'Review'],
  [eventTopFolders.approved]: ['Approved_Photos', 'Approved_Designs', 'Approved_Proposal_Assets'],
  [eventTopFolders.deliverables]: ['Client_Delivery', 'Social_Media', 'Print', 'Web'],
  [eventTopFolders.archive]: ['Rejected', 'Superseded_Versions', 'Cancelled_Submissions']
};

function createError(message, status = 400, code = 'STORAGE_FOLDER_CREATE_FAILED') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function nowIso() {
  return new Date().toISOString();
}

function getEvent(eventId) {
  const event = listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data;
  if (!event) throw createError('Event not found.', 404, 'EVENT_NOT_FOUND');
  return event;
}

function getClient(clientId) {
  return listRows('clients', { filters: [{ column: 'id', value: clientId }], single: true }).data || null;
}

function eventCode(event) {
  return event.eventCode || event.code || String(event.id).toUpperCase();
}

function clientCode(client) {
  return client?.clientCode || client?.code || String(client?.id || 'CLIENT').toUpperCase();
}

export function getEventStorageFolder(eventId) {
  return listRows('event_storage_folders', { filters: [{ column: 'event_id', value: eventId }], single: true }).data;
}

export async function bootstrapStorageRoot({ dryRun = true, fetchImpl } = {}) {
  const inspection = await inspectStorage({ fetchImpl, dryRun });
  if (!dryRun) {
    const config = getMicrosoftStorageConfig();
    upsertRow('storage_connections', {
      id: 'microsoft-graph-primary',
      provider: 'microsoft_graph',
      tenant_id: config.tenantId,
      site_id: inspection.site?.id || null,
      drive_id: inspection.drive.id,
      library_name: config.libraryName || inspection.drive.name,
      root_item_id: inspection.targetRoot.id,
      root_folder_name: config.rootFolderName,
      status: 'active',
      last_validated_at: nowIso()
    }, 'id');
  }
  return inspection;
}

export async function ensureEventStorageFolders(eventId, { dryRun = false, fetchImpl, actor = null } = {}) {
  const event = getEvent(eventId);
  const client = getClient(event.clientId);
  const year = String(event.date || new Date().toISOString()).slice(0, 4);
  const clientFolderName = buildClientFolderName({ clientCode: clientCode(client), clientName: client?.name || 'Client' });
  const eventFolderName = buildEventFolderName({ eventDate: event.date, eventCode: eventCode(event), eventName: event.name });
  const inspection = await bootstrapStorageRoot({ dryRun, fetchImpl });
  const driveId = inspection.drive.id;
  const rootItemId = inspection.targetRoot.id;
  const ensured = {};

  const [yearFolder, clientFolder, eventFolder] = await ensureFolderTree(
    driveId,
    rootItemId,
    [year, clientFolderName, eventFolderName],
    { dryRun, fetchImpl }
  );

  for (const [key, folderName] of Object.entries(eventTopFolders)) {
    ensured[key] = await ensureFolder(driveId, eventFolder.id, folderName, { dryRun, fetchImpl });
    for (const child of eventSubFolders[folderName] || []) {
      await ensureFolder(driveId, ensured[key].id, child, { dryRun, fetchImpl });
    }
  }

  const row = {
    event_id: event.id,
    client_folder_item_id: clientFolder.id,
    event_folder_item_id: eventFolder.id,
    admin_folder_item_id: ensured.admin.id,
    submissions_folder_item_id: ensured.submissions.id,
    studio_folder_item_id: ensured.studio.id,
    approved_folder_item_id: ensured.approved.id,
    deliverables_folder_item_id: ensured.deliverables.id,
    archive_folder_item_id: ensured.archive.id,
    drive_id: driveId,
    provisioning_status: dryRun ? 'dry_run' : 'provisioned',
    provisioning_error: '',
    event_path: `${storageTaxonomy.rootFolderName}/${year}/${clientFolderName}/${eventFolderName}`,
    updated_at: nowIso()
  };

  if (!dryRun) {
    const existing = getEventStorageFolder(event.id);
    if (existing) {
      updateRows('event_storage_folders', [{ column: 'id', value: existing.id }], row);
    } else {
      insertRows('event_storage_folders', row);
    }
    writeStorageAuditLog({
      actorType: actor ? 'user' : 'system',
      actorId: actor?.id || null,
      action: 'event_storage.provisioned',
      eventId: event.id,
      metadata: { driveId, eventFolderItemId: eventFolder.id }
    });
  }

  return {
    event,
    client,
    driveId,
    rootItemId,
    folders: {
      year: yearFolder,
      client: clientFolder,
      event: eventFolder,
      ...ensured
    },
    record: row
  };
}

export async function ensureSubmissionFolders(uploadRequest, { dryRun = false, fetchImpl } = {}) {
  const storage = await ensureEventStorageFolders(uploadRequest.event_id, { dryRun, fetchImpl });
  const submissionFolderName = buildSubmissionFolderName({
    submissionCode: uploadRequest.submission_code,
    photographerName: uploadRequest.photographer_name
  });
  const submissionFolder = await ensureFolder(
    storage.driveId,
    storage.folders.submissions.id,
    submissionFolderName,
    { dryRun, fetchImpl }
  );
  const categories = {};

  for (const category of getPhotographerCategories()) {
    if (Array.isArray(uploadRequest.category_restrictions) && uploadRequest.category_restrictions.length) {
      if (!uploadRequest.category_restrictions.includes(category.key)) continue;
    }
    categories[category.key] = await ensureFolder(storage.driveId, submissionFolder.id, category.folderName, { dryRun, fetchImpl });
  }

  return {
    ...storage,
    submissionFolder,
    categories
  };
}

export function nextSubmissionCode(eventId) {
  const index = listRows('photographer_upload_requests').data
    .filter((request) => String(request.event_id) === String(eventId))
    .length + 1;
  return `SUB-${sanitizeCode(eventId, 'EVT')}-${String(index).padStart(2, '0')}`;
}
