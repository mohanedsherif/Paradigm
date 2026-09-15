import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { writeAuditLog } from './audit.service.js';
import { listEventAreaCategories } from './studioSubmission.service.js';
import { ensureEventWorkspaceFolderStructure } from './folderStructure.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { writeStorageAuditLog } from './storageAudit.service.js';
import { listStudioAdminTasks, listStudioTicketsForEvent } from './studioAdmin.service.js';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function normalizeEvent(payload, current = {}, actor) {
  const eventName = String(payload.eventName ?? payload.name ?? current.eventName ?? current.name ?? '').trim();
  const location = String(payload.location ?? current.location ?? '').trim();
  const eventDate = String(payload.eventDate ?? payload.date ?? current.eventDate ?? current.date ?? '').trim();
  if (!eventName) throw createError('Event name is required.');
  if (!location) throw createError('Event location is required.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) throw createError('Event date must use YYYY-MM-DD.');
  return {
    eventCode: String(payload.eventCode ?? current.eventCode ?? `EVT-${new Date().getFullYear()}-${String(listRows('events').data.length + 1).padStart(4, '0')}`).trim(),
    name: eventName,
    eventName,
    clientId: payload.clientId ?? current.clientId ?? null,
    clientName: String(payload.clientName ?? current.clientName ?? '').trim(),
    location,
    date: eventDate,
    eventDate,
    description: String(payload.description ?? current.description ?? '').trim(),
    accountManagerReference: String(payload.accountManagerReference ?? current.accountManagerReference ?? '').trim(),
    studioAdminId: current.studioAdminId || actor.id,
    status: payload.status ?? current.status ?? 'active',
    updatedAt: new Date().toISOString()
  };
}

export function listStudioAdminEvents() {
  return listRows('events').data
    .filter((event) => !event.department || event.department === 'studio')
    .sort((a, b) => String(b.eventDate || b.date || '').localeCompare(String(a.eventDate || a.date || '')));
}

export function getStudioAdminEvent(eventId) {
  const event = listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data;
  if (!event || (event.department && event.department !== 'studio')) throw createError('Studio event not found.', 404);
  return event;
}

async function provisionEventWorkspace(event, actor, { storageService = new OneDriveStorageService() } = {}) {
  const inspection = await storageService.testConnection({ dryRun: false });
  const workspace = await ensureEventWorkspaceFolderStructure(storageService, {
    driveId: inspection.drive.id,
    rootItemId: inspection.rootItem.id,
    eventName: event.eventName,
    eventDate: event.eventDate,
    categories: listEventAreaCategories()
  });

  writeStorageAuditLog({
    actorType: actor?.role || 'studio_admin',
    actorId: actor?.id,
    action: 'storage.event_workspace_provisioned',
    eventId: event.id,
    driveItemId: workspace.eventFolder.id,
    metadata: { path: workspace.path, categoryCount: Object.keys(workspace.categoryFolders).length }
  });

  return {
    oneDriveFolderPath: workspace.path,
    oneDriveFolderId: workspace.eventFolder.id,
    oneDriveFolderProvisionStatus: 'ready',
    oneDriveFolderProvisionedAt: new Date().toISOString(),
    oneDriveFolderProvisionError: ''
  };
}

export async function createStudioAdminEvent(payload, actor) {
  const timestamp = new Date().toISOString();
  let event = insertRows('events', {
    ...normalizeEvent(payload, {}, actor),
    department: 'studio',
    createdAt: timestamp,
    oneDriveFolderProvisionStatus: 'pending'
  }).data[0];

  try {
    event = updateRows('events', [{ column: 'id', value: event.id }], await provisionEventWorkspace(event, actor)).data[0];
  } catch (error) {
    event = updateRows('events', [{ column: 'id', value: event.id }], {
      oneDriveFolderProvisionStatus: 'failed',
      oneDriveFolderProvisionError: error.message,
      oneDriveFolderProvisionedAt: null
    }).data[0];
    writeStorageAuditLog({
      actorType: actor?.role || 'studio_admin', actorId: actor?.id, action: 'storage.event_workspace_provision_failed',
      eventId: event.id, status: 'failed', metadata: { error: error.message }
    });
  }
  writeAuditLog({ actorUserId: actor.id, action: 'studio.event.create', resource: `events/${event.id}`, status: 'success', detail: `Created Studio event ${event.eventName}.` });
  return event;
}

// Powers the Studio Admin "event detail" view: the event itself, every
// Studio task tied to it (task.eventId matches this event's id), and every
// incoming Account Manager ticket that led to it (via studioAdmin.service's
// studio_requests -> studio_tickets join, since tickets never store eventId).
export function getStudioAdminEventDetail(eventId, actor) {
  const event = getStudioAdminEvent(eventId);
  const tasks = listStudioAdminTasks().filter((task) => String(task.eventId || '') === String(event.id));
  const tickets = listStudioTicketsForEvent(event.id, actor);
  return { event, tasks, tickets };
}

export function updateStudioAdminEvent(eventId, payload, actor) {
  const current = getStudioAdminEvent(eventId);
  const event = updateRows('events', [{ column: 'id', value: current.id }], normalizeEvent(payload, current, actor)).data[0];
  writeAuditLog({ actorUserId: actor.id, action: 'studio.event.update', resource: `events/${event.id}`, status: 'success', detail: `Updated Studio event ${event.eventName}.` });
  return event;
}
