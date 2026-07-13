import { insertRows, listRows, updateRows } from './localDatabase.service.js';
import { writeAuditLog } from './audit.service.js';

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

export function createStudioAdminEvent(payload, actor) {
  const timestamp = new Date().toISOString();
  const event = insertRows('events', { ...normalizeEvent(payload, {}, actor), department: 'studio', createdAt: timestamp }).data[0];
  writeAuditLog({ actorUserId: actor.id, action: 'studio.event.create', resource: `events/${event.id}`, status: 'success', detail: `Created Studio event ${event.eventName}.` });
  return event;
}

export function updateStudioAdminEvent(eventId, payload, actor) {
  const current = getStudioAdminEvent(eventId);
  const event = updateRows('events', [{ column: 'id', value: current.id }], normalizeEvent(payload, current, actor)).data[0];
  writeAuditLog({ actorUserId: actor.id, action: 'studio.event.update', resource: `events/${event.id}`, status: 'success', detail: `Updated Studio event ${event.eventName}.` });
  return event;
}
