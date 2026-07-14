import { deleteRows, insertRows, listRows, updateRows } from './localDatabase.service.js';

function error(code, message, status = 404) { const value = new Error(message); value.code = code; value.status = status; return value; }

export function createNotification(input) {
  const eventKey = input.eventKey || `${input.type}:${input.resourceType || ''}:${input.resourceId || ''}`;
  const existing = listRows('notifications', { filters: [{ column: 'userId', value: input.userId }, { column: 'eventKey', value: eventKey }], single: true }).data;
  if (existing) return existing;
  return insertRows('notifications', { priority: 'NORMAL', readAt: null, dismissedAt: null, expiresAt: null, translationParamsJson: {}, ...input, eventKey, createdAt: new Date().toISOString() }).data[0];
}

export function listNotifications(userId, { page = 1, pageSize = 20 } = {}) {
  const all = listRows('notifications').data.filter((item) => String(item.userId) === String(userId) && !item.dismissedAt).sort((a, b) => String(b.createdAt || b.created_at).localeCompare(String(a.createdAt || a.created_at)));
  const safePage = Math.max(1, Number(page) || 1); const safeSize = Math.min(100, Math.max(1, Number(pageSize) || 20));
  return { items: all.slice((safePage - 1) * safeSize, safePage * safeSize), unreadCount: all.filter((item) => !item.readAt).length, page: safePage, pageSize: safeSize, total: all.length };
}

function owned(id, userId) { const item = listRows('notifications', { filters: [{ column: 'id', value: id }], single: true }).data; if (!item || String(item.userId) !== String(userId)) throw error('NOTIFICATION_NOT_FOUND', 'Notification not found.'); return item; }
export function markRead(id, userId, read = true) { const item = owned(id, userId); return updateRows('notifications', [{ column: 'id', value: item.id }], { readAt: read ? new Date().toISOString() : null }).data[0]; }
export function markAllRead(userId) { const items = listNotifications(userId, { pageSize: 100 }).items.filter((item) => !item.readAt); items.forEach((item) => updateRows('notifications', [{ column: 'id', value: item.id }], { readAt: new Date().toISOString() })); return { updatedCount: items.length }; }
export function dismissNotification(id, userId) { const item = owned(id, userId); return deleteRows('notifications', [{ column: 'id', value: item.id }]).data[0]; }

export function authorizeNotificationOpen(id, actor) {
  const item = owned(id, actor.id);
  if (item.resourceType === 'task') {
    const task = listRows('tasks', { filters: [{ column: 'id', value: item.resourceId }], single: true }).data;
    const allowed = task && (['super_admin', 'manager', 'studio_admin'].includes(actor.role) || Number(task.assignedTo || task.assigneeUserId) === Number(actor.id));
    if (!allowed) throw error('TASK_ACCESS_DENIED', 'You do not have permission to access this task.', 403);
  }
  if (item.resourceType === 'ticket') {
    const ticket = listRows('studio_tickets', { filters: [{ column: 'id', value: item.resourceId }], single: true }).data;
    const allowed = ticket && (['super_admin', 'studio_admin'].includes(actor.role) || [ticket.createdByUserId, ticket.assignedEmployeeId, ...(ticket.participants || [])].some((userId) => Number(userId) === Number(actor.id)));
    if (!allowed) throw error('TASK_ACCESS_DENIED', 'You do not have permission to access this task.', 403);
  }
  return item;
}
