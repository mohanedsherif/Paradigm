import { hasPermission } from '../config/permissions.js';
import { insertRows, listRows, updateRows } from './localDatabase.service.js';
import { writeAuditLog } from './audit.service.js';
import { createNotification } from './notification.service.js';
import {
  getAccountManagerClient,
  getAccountManagerEventWorkspace,
  listAccountManagerClients,
  listAccountManagerEvents,
  listAccountManagerMedia,
} from './accountManagerCore.service.js';
import { getAccountManagerPackage, listAccountManagerPackages } from './accountManagerPackage.service.js';
import {
  getAccountManagerFeedback,
  getAccountManagerPhotoUpdate,
  getAccountManagerStudioRequest,
  listAccountManagerFeedback,
  listAccountManagerPhotoUpdates,
  listAccountManagerStudioRequests,
} from './accountManagerRequests.service.js';
import {
  getAccountManagerPhotographerTask,
  getAccountManagerProposal,
  listAccountManagerPhotographerTasks,
  listAccountManagerProposals,
} from './accountManagerCommercial.service.js';
import { retryPhotographerUploadRequest } from './photographerUpload.service.js';

const DEPARTMENT = 'account_management';
const ACTIVE_TASK_STATUSES = new Set(['draft', 'open', 'assigned', 'in_progress', 'waiting_for_client', 'waiting_for_photographer', 'waiting_for_studio', 'waiting_for_review', 'changes_requested', 'blocked', 'overdue']);
const COMPLETED_TASK_STATUSES = new Set(['completed', 'approved', 'delivered']);
const CLOSED_TASK_STATUSES = new Set([...COMPLETED_TASK_STATUSES, 'cancelled', 'archived']);
const TASK_STATUSES = new Set([...ACTIVE_TASK_STATUSES, ...CLOSED_TASK_STATUSES]);
const PRIORITIES = new Set(['low', 'normal', 'medium', 'high', 'urgent']);

function adminError(code, message, status = 400, details) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  if (details) error.details = details;
  return error;
}

function assertAdmin(actor, permission) {
  if (!actor || actor.disabled || (actor.role !== 'account_manager_admin' && actor.role !== 'super_admin')) {
    throw adminError('ACCOUNT_MANAGER_ADMIN_REQUIRED', 'Account Manager Admin access is required.', 403);
  }
  if (permission && actor.role !== 'super_admin' && !hasPermission(actor.role, permission)) {
    throw adminError('ACCOUNT_MANAGER_ADMIN_PERMISSION_REQUIRED', 'You do not have permission to perform this action.', 403);
  }
}

const code = (value) => String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
const text = (value, max = 500) => String(value || '').trim().slice(0, max);
const list = (value) => Array.isArray(value) ? value : [];
const same = (left, right) => String(left) === String(right);
const nowIso = () => new Date().toISOString();
const isOverdue = (row, field = 'dueDate') => {
  const value = row?.[field] || row?.deadline || row?.reviewDeadline || row?.uploadDeadline;
  const timestamp = Date.parse(value || '');
  return Number.isFinite(timestamp) && timestamp < Date.now() && !CLOSED_TASK_STATUSES.has(code(row?.status));
};

function page(items, query = {}) {
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize || query.limit || 25)));
  const pageNumber = Math.max(1, Number(query.page || 1));
  const search = text(query.search, 120).toLowerCase();
  let filtered = [...items];
  if (search) filtered = filtered.filter((item) => JSON.stringify(item).toLowerCase().includes(search));
  if (query.status) filtered = filtered.filter((item) => code(item.status) === code(query.status));
  if (query.priority) filtered = filtered.filter((item) => code(item.priority) === code(query.priority));
  const total = filtered.length;
  const start = (pageNumber - 1) * pageSize;
  return { items: filtered.slice(start, start + pageSize), total, page: pageNumber, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

function users() {
  return listRows('users').data.filter((user) => user.department === DEPARTMENT && !user.disabled);
}

function accountManagers() {
  return users().filter((user) => user.role === 'account_manager');
}

function departmentScope() {
  const userIds = new Set(users().map((user) => String(user.id)));
  const clients = listRows('clients').data.filter((client) => (
    (!client.department || client.department === DEPARTMENT)
    && (!client.accountManagerUserId || userIds.has(String(client.accountManagerUserId)))
  ));
  const clientIds = new Set(clients.map((client) => String(client.id)));
  const events = listRows('events').data.filter((event) => (
    (!event.department || event.department === DEPARTMENT)
    && clientIds.has(String(event.clientId))
    && (!event.accountManagerUserId || userIds.has(String(event.accountManagerUserId)))
  ));
  return { userIds, clientIds, eventIds: new Set(events.map((event) => String(event.id))) };
}

function scopePaged(payload, predicate) {
  const items = Array.isArray(payload) ? payload : list(payload?.items);
  const scoped = items.filter(predicate);
  return Array.isArray(payload) ? scoped : { ...payload, items: scoped, total: scoped.length, pages: Math.max(1, Math.ceil(scoped.length / Math.max(1, Number(payload?.pageSize || 25)))) };
}

function safeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    initials: user.initials,
    role: user.role,
    status: user.disabled ? 'disabled' : 'active',
    availability: user.availability || 'available',
    capacity: Number(user.capacity || 100),
    assignmentEligible: user.assignmentEligible !== false,
    lastActivityAt: user.lastActivityAt || user.updated_at || user.created_at || null,
  };
}

function findAccountManager(userId) {
  const user = accountManagers().find((entry) => same(entry.id, userId));
  if (!user) throw adminError('ACCOUNT_MANAGER_NOT_FOUND', 'The selected Account Manager was not found.', 404);
  if (user.assignmentEligible === false) throw adminError('ACCOUNT_MANAGER_UNAVAILABLE', 'The selected Account Manager is not accepting assignments.', 409);
  return user;
}

function departmentTasks() {
  return listRows('tasks').data.filter((task) => task.department === DEPARTMENT || accountManagers().some((user) => same(user.id, task.assigneeUserId ?? task.assignedTo)));
}

function safeTask(task) {
  const assignee = users().find((user) => same(user.id, task.assigneeUserId ?? task.assignedTo));
  return {
    id: task.id,
    taskNumber: task.taskNumber || `AMT-${task.id}`,
    title: task.title,
    instructions: task.instructions || task.description || '',
    taskType: task.taskType || task.type || 'other',
    clientId: task.clientId || null,
    eventId: task.eventId || null,
    assigneeUserId: task.assigneeUserId ?? task.assignedTo ?? null,
    assigneeName: assignee?.name || null,
    priority: code(task.priority || 'normal'),
    status: code(task.status || 'draft'),
    progress: Number(task.progress || 0),
    dueDate: task.dueDate || null,
    estimatedEffort: Number(task.estimatedEffort || 0),
    checklist: list(task.checklist),
    relatedStudioRequestId: task.relatedStudioRequestId || null,
    relatedPackageId: task.relatedPackageId || null,
    relatedPhotographerTaskId: task.relatedPhotographerTaskId || null,
    unreadActivityCount: Number(task.unreadActivityCount || 0),
    completedAt: task.completedAt || null,
    completedBy: task.completedBy || null,
    archivedAt: task.archivedAt || null,
    createdAt: task.createdAt || task.created_at || null,
    updatedAt: task.updatedAt || task.updated_at || task.created_at || null,
    overdue: isOverdue(task),
  };
}

function taskHistory(taskId, previousStatus, newStatus, actor, reason = '') {
  return insertRows('account_manager_task_status_history', {
    taskId,
    previousStatus,
    newStatus,
    changedBy: actor.id,
    reason: text(reason, 1000),
    createdAt: nowIso(),
  }).data[0];
}

function audit(actor, action, resource, detail, metadata = {}) {
  return writeAuditLog({ actorUserId: actor.id, action, resource, status: 'success', detail, metadata: { department: DEPARTMENT, ...metadata } });
}

function notify(userId, type, resourceType, resourceId, priority = 'NORMAL', params = {}) {
  if (!userId) return null;
  return createNotification({ userId, type, translationKey: `accountManagerAdmin.notifications.${type}`, translationParamsJson: params, resourceType, resourceId, priority, eventKey: `${type}:${resourceType}:${resourceId}:${userId}` });
}

export function calculateAccountManagerWorkload(userId) {
  const member = findAccountManager(userId);
  const tasks = departmentTasks().filter((task) => same(task.assigneeUserId ?? task.assignedTo, userId) && ACTIVE_TASK_STATUSES.has(code(task.status)));
  const assignments = listRows('account_manager_assignments').data.filter((assignment) => !assignment.removedAt && same(assignment.accountManagerId, userId));
  const priorityWeight = { low: 1, normal: 2, medium: 2, high: 4, urgent: 7 };
  const taskScore = tasks.reduce((sum, task) => sum + (priorityWeight[code(task.priority)] || 2) + Math.min(5, Number(task.estimatedEffort || 0) / 4) + (isOverdue(task) ? 5 : 0) + (code(task.status) === 'blocked' ? 3 : 0), 0);
  const clientIds = new Set([...list(member.assignedClientIds).map(String), ...assignments.filter((item) => item.clientId).map((item) => String(item.clientId))]);
  const eventIds = new Set([...list(member.assignedEventIds).map(String), ...assignments.filter((item) => item.eventId).map((item) => String(item.eventId))]);
  const packages = listRows('studio_pr_packages').data.filter((item) => same(item.accountManagerId ?? item.recipientUserId, userId) && ['published', 'published_to_account_manager', 'waiting_for_review'].includes(code(item.status))).length;
  const requests = listRows('studio_requests').data.filter((item) => same(item.createdBy ?? item.accountManagerId, userId) && !['completed', 'cancelled', 'archived'].includes(code(item.status))).length;
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => same(item.assignedBy ?? item.accountManagerId, userId) && !['completed', 'cancelled', 'archived'].includes(code(item.status))).length;
  const proposals = listRows('proposals').data.filter((item) => same(item.createdBy ?? item.ownerUserId, userId) && !['approved', 'rejected', 'archived'].includes(code(item.status))).length;
  const rawScore = Math.round(taskScore + clientIds.size * 2 + eventIds.size * 3 + packages * 3 + requests * 2 + photographerTasks * 2 + proposals * 2);
  const capacity = Math.max(20, Number(member.capacity || 100));
  const percent = Math.round((rawScore / capacity) * 100);
  const state = percent >= 100 ? 'at_capacity' : percent >= 75 ? 'high' : percent >= 35 ? 'normal' : 'available';
  return {
    userId: member.id,
    score: rawScore,
    capacity,
    percent,
    state,
    overloaded: percent >= 100,
    activeTasks: tasks.length,
    overdueTasks: tasks.filter((task) => isOverdue(task)).length,
    blockedTasks: tasks.filter((task) => code(task.status) === 'blocked').length,
    activeClients: clientIds.size,
    activeEvents: eventIds.size,
    packageReviews: packages,
    studioRequests: requests,
    photographerTasks,
    proposals,
    explanation: `Tasks ${Math.round(taskScore)} + clients ${clientIds.size * 2} + events ${eventIds.size * 3} + reviews/requests ${packages * 3 + requests * 2} + photography/proposals ${photographerTasks * 2 + proposals * 2}.`,
  };
}

export function getAccountManagerAdminTeam(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.team.view');
  const completedMonth = new Date().toISOString().slice(0, 7);
  const items = accountManagers().map((member) => {
    const workload = calculateAccountManagerWorkload(member.id);
    const completedThisMonth = departmentTasks().filter((task) => same(task.assigneeUserId ?? task.assignedTo, member.id) && COMPLETED_TASK_STATUSES.has(code(task.status)) && String(task.completedAt || '').startsWith(completedMonth)).length;
    return { ...safeUser(member), ...workload, completedThisMonth };
  });
  return page(items, query);
}

export function getAccountManagerAdminTeamMember(actor, userId) {
  assertAdmin(actor, 'account_manager_admin.team.view');
  const member = findAccountManager(userId);
  return { ...safeUser(member), ...calculateAccountManagerWorkload(userId), tasks: departmentTasks().filter((task) => same(task.assigneeUserId ?? task.assignedTo, userId)).map(safeTask) };
}

export function updateAccountManagerAdminTeamMember(actor, userId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.team.manage');
  const member = findAccountManager(userId);
  const allowedAvailability = new Set(['available', 'normal', 'high', 'at_capacity', 'unavailable', 'on_leave']);
  const availability = payload.availability === undefined ? member.availability || 'available' : code(payload.availability);
  if (!allowedAvailability.has(availability)) throw adminError('VALIDATION_FAILED', 'Invalid availability state.');
  const capacity = payload.capacity === undefined ? Number(member.capacity || 100) : Number(payload.capacity);
  if (!Number.isFinite(capacity) || capacity < 20 || capacity > 250) throw adminError('VALIDATION_FAILED', 'Capacity must be between 20 and 250.');
  const patch = { availability, capacity, assignmentEligible: payload.assignmentEligible === undefined ? member.assignmentEligible !== false : Boolean(payload.assignmentEligible), availabilityUpdatedAt: nowIso(), availabilityUpdatedBy: actor.id };
  const updated = updateRows('users', [{ column: 'id', value: member.id }], patch).data[0];
  audit(actor, 'account_manager_admin.team.update', `users/${member.id}`, `Updated workload availability for ${member.name}.`, { previous: safeUser(member), next: patch });
  return { ...safeUser(updated), ...calculateAccountManagerWorkload(updated.id) };
}

export function listAccountManagerAdminTasks(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.view_all');
  let tasks = departmentTasks().map(safeTask);
  const view = code(query.view || 'active');
  if (view === 'active') tasks = tasks.filter((task) => ACTIVE_TASK_STATUSES.has(task.status));
  else if (view === 'completed') tasks = tasks.filter((task) => COMPLETED_TASK_STATUSES.has(task.status));
  else if (view === 'cancelled') tasks = tasks.filter((task) => task.status === 'cancelled');
  else if (view === 'archived') tasks = tasks.filter((task) => task.status === 'archived');
  if (query.assigneeUserId) tasks = tasks.filter((task) => same(task.assigneeUserId, query.assigneeUserId));
  return page(tasks.sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.dueDate || '').localeCompare(String(b.dueDate || ''))), query);
}

export function getAccountManagerAdminTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.tasks.view_all');
  const task = departmentTasks().find((entry) => same(entry.id, taskId));
  if (!task) throw adminError('TASK_NOT_FOUND', 'Task not found.', 404);
  return { ...safeTask(task), history: listRows('account_manager_task_status_history').data.filter((item) => same(item.taskId, task.id)) };
}

function validateTaskPayload(payload, { partial = false } = {}) {
  const output = {};
  if (!partial || payload.title !== undefined) {
    output.title = text(payload.title, 180);
    if (!output.title) throw adminError('VALIDATION_FAILED', 'Task title is required.');
  }
  if (!partial || payload.assigneeUserId !== undefined || payload.assignedTo !== undefined) {
    const member = findAccountManager(payload.assigneeUserId ?? payload.assignedTo);
    output.assigneeUserId = member.id;
    output.assigneeRole = member.role;
  }
  if (payload.status !== undefined) {
    output.status = code(payload.status);
    if (!TASK_STATUSES.has(output.status)) throw adminError('VALIDATION_FAILED', 'Invalid task status.');
  }
  if (payload.priority !== undefined || !partial) {
    output.priority = code(payload.priority || 'normal');
    if (!PRIORITIES.has(output.priority)) throw adminError('VALIDATION_FAILED', 'Invalid task priority.');
  }
  for (const field of ['clientId', 'eventId', 'dueDate', 'relatedStudioRequestId', 'relatedPackageId', 'relatedPhotographerTaskId', 'reviewerUserId']) if (payload[field] !== undefined) output[field] = payload[field] || null;
  for (const field of ['taskType', 'instructions', 'internalAdminNote']) if (payload[field] !== undefined || (!partial && field !== 'internalAdminNote')) output[field] = text(payload[field], field === 'instructions' ? 4000 : 1000);
  if (!partial) {
    if (!output.taskType) throw adminError('VALIDATION_FAILED', 'Task type is required.');
    if (!output.clientId) throw adminError('VALIDATION_FAILED', 'Client is required.');
    if (!departmentScope().clientIds.has(String(output.clientId))) throw adminError('CLIENT_NOT_FOUND', 'Client not found.', 404);
    if (!output.dueDate || !Number.isFinite(Date.parse(output.dueDate))) throw adminError('VALIDATION_FAILED', 'A valid deadline is required.');
    if (!output.instructions) throw adminError('VALIDATION_FAILED', 'Task instructions are required.');
    if (output.eventId) {
      const event = listRows('events').data.find((item) => same(item.id, output.eventId));
      if (!event || !same(event.clientId, output.clientId) || !departmentScope().eventIds.has(String(event.id))) throw adminError('EVENT_NOT_FOUND', 'The selected event does not belong to this client.', 404);
    }
  }
  if (payload.estimatedEffort !== undefined) output.estimatedEffort = Math.max(0, Math.min(1000, Number(payload.estimatedEffort) || 0));
  if (payload.progress !== undefined) output.progress = Math.max(0, Math.min(100, Number(payload.progress) || 0));
  if (payload.checklist !== undefined) output.checklist = list(payload.checklist).slice(0, 100).map((entry) => ({ text: text(entry?.text ?? entry, 300), completed: Boolean(entry?.completed) })).filter((entry) => entry.text);
  return output;
}

export function createAccountManagerAdminTask(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.create');
  const values = validateTaskPayload(payload);
  const timestamp = nowIso();
  const task = insertRows('tasks', { ...values, taskNumber: `AMT-${Date.now().toString(36).toUpperCase()}`, department: DEPARTMENT, status: values.status || (payload.saveDraft ? 'draft' : 'assigned'), assignedBy: actor.id, createdByUserId: actor.id, createdAt: timestamp, updatedAt: timestamp }).data[0];
  taskHistory(task.id, null, task.status, actor, 'Task created.');
  notify(task.assigneeUserId, 'taskAssigned', 'task', task.id, task.priority === 'urgent' ? 'URGENT' : 'NORMAL', { taskNumber: task.taskNumber });
  audit(actor, 'account_manager_admin.task.create', `tasks/${task.id}`, `Created ${task.taskNumber}.`, { assigneeUserId: task.assigneeUserId });
  return { task: safeTask(task), workload: calculateAccountManagerWorkload(task.assigneeUserId) };
}

export function updateAccountManagerAdminTask(actor, taskId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.reassign');
  const current = departmentTasks().find((entry) => same(entry.id, taskId));
  if (!current) throw adminError('TASK_NOT_FOUND', 'Task not found.', 404);
  const patch = { ...validateTaskPayload(payload, { partial: true }), updatedAt: nowIso(), updatedBy: actor.id };
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], patch).data[0];
  if (patch.status && code(current.status) !== patch.status) taskHistory(current.id, code(current.status), patch.status, actor, payload.reason || 'Task updated.');
  if (patch.assigneeUserId && !same(patch.assigneeUserId, current.assigneeUserId ?? current.assignedTo)) notify(patch.assigneeUserId, 'taskAssigned', 'task', current.id, 'NORMAL', { taskNumber: current.taskNumber || `AMT-${current.id}` });
  audit(actor, 'account_manager_admin.task.update', `tasks/${current.id}`, `Updated ${current.taskNumber || current.id}.`, { previousAssignee: current.assigneeUserId, nextAssignee: patch.assigneeUserId });
  return { task: safeTask(updated), workload: patch.assigneeUserId ? calculateAccountManagerWorkload(patch.assigneeUserId) : null };
}

export function completeAccountManagerAdminTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.tasks.complete');
  const current = getAccountManagerAdminTask(actor, taskId);
  if (COMPLETED_TASK_STATUSES.has(current.status)) return current;
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status: 'completed', progress: 100, completedAt: timestamp, completedBy: actor.id, updatedAt: timestamp }).data[0];
  taskHistory(current.id, current.status, 'completed', actor, 'Task completed.');
  notify(updated.assigneeUserId, 'taskCompleted', 'task', updated.id, 'NORMAL', { taskNumber: updated.taskNumber || `AMT-${updated.id}` });
  audit(actor, 'account_manager_admin.task.complete', `tasks/${updated.id}`, `Completed ${updated.taskNumber || updated.id}.`);
  return safeTask(updated);
}

export function reopenAccountManagerAdminTask(actor, taskId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.reopen');
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('REOPEN_REASON_REQUIRED', 'A reopening reason is required.');
  const current = getAccountManagerAdminTask(actor, taskId);
  if (!COMPLETED_TASK_STATUSES.has(current.status)) throw adminError('INVALID_TASK_TRANSITION', 'Only completed tasks can be reopened.', 409);
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status: 'assigned', completedAt: null, completedBy: null, reopenedAt: timestamp, reopenedBy: actor.id, reopenReason: reason, updatedAt: timestamp }).data[0];
  taskHistory(current.id, current.status, 'assigned', actor, reason);
  notify(updated.assigneeUserId, 'taskReopened', 'task', updated.id, 'HIGH', { taskNumber: updated.taskNumber || `AMT-${updated.id}` });
  audit(actor, 'account_manager_admin.task.reopen', `tasks/${updated.id}`, `Reopened ${updated.taskNumber || updated.id}.`, { reason });
  return safeTask(updated);
}

export function archiveAccountManagerAdminTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.tasks.archive');
  const current = getAccountManagerAdminTask(actor, taskId);
  if (!COMPLETED_TASK_STATUSES.has(current.status) && current.status !== 'cancelled') throw adminError('INVALID_TASK_TRANSITION', 'Only completed or cancelled tasks can be archived.', 409);
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status: 'archived', archivedAt: timestamp, archivedBy: actor.id, updatedAt: timestamp }).data[0];
  taskHistory(current.id, current.status, 'archived', actor, 'Task archived.');
  audit(actor, 'account_manager_admin.task.archive', `tasks/${updated.id}`, `Archived ${updated.taskNumber || updated.id}.`);
  return safeTask(updated);
}

function assignResource(actor, resourceType, resourceId, payload, mode) {
  const table = resourceType === 'client' ? 'clients' : 'events';
  const permission = `account_manager_admin.${resourceType}s.${mode}`;
  assertAdmin(actor, permission);
  const resource = listRows(table).data.find((item) => same(item.id, resourceId));
  if (!resource) throw adminError(`${resourceType.toUpperCase()}_NOT_FOUND`, `${resourceType === 'client' ? 'Client' : 'Event'} not found.`, 404);
  const member = findAccountManager(payload.accountManagerId ?? payload.primaryAccountManagerId);
  const currentOwnerId = resource.accountManagerUserId ?? resource.primaryAccountManagerId;
  const reason = text(payload.reason, 1000);
  if (currentOwnerId && !same(currentOwnerId, member.id) && !reason) throw adminError('REASSIGN_REASON_REQUIRED', 'A reassignment reason is required.');
  const timestamp = nowIso();
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => !item.removedAt && (resourceType === 'client' ? !item.eventId && same(item.clientId, resource.id) : same(item.eventId, resource.id)))) {
    updateRows('account_manager_assignments', [{ column: 'id', value: assignment.id }], { removedAt: timestamp, removalReason: reason || 'Reassigned' });
  }
  insertRows('account_manager_assignments', { accountManagerId: member.id, clientId: resourceType === 'client' ? resource.id : resource.clientId, eventId: resourceType === 'event' ? resource.id : null, role: 'primary', assignedBy: actor.id, assignedAt: timestamp, reason: reason || null });
  const updated = updateRows(table, [{ column: 'id', value: resource.id }], { accountManagerUserId: member.id, primaryAccountManagerId: member.id, updatedAt: timestamp }).data[0];
  const field = resourceType === 'client' ? 'assignedClientIds' : 'assignedEventIds';
  for (const user of accountManagers()) {
    const values = new Set(list(user[field]).map(String));
    if (same(user.id, member.id)) values.add(String(resource.id)); else values.delete(String(resource.id));
    updateRows('users', [{ column: 'id', value: user.id }], { [field]: [...values] });
  }
  notify(member.id, `${resourceType}Assigned`, resourceType, resource.id, 'NORMAL', { name: resource.name });
  audit(actor, `account_manager_admin.${resourceType}.${mode}`, `${table}/${resource.id}`, `${mode === 'assign' ? 'Assigned' : 'Reassigned'} ${resource.name || resource.id} to ${member.name}.`, { previousOwnerId: currentOwnerId || null, nextOwnerId: member.id, reason });
  return updated;
}

export function assignAccountManagerAdminClient(actor, clientId, payload) { return assignResource(actor, 'client', clientId, payload, 'assign'); }
export function reassignAccountManagerAdminClient(actor, clientId, payload) { return assignResource(actor, 'client', clientId, payload, 'reassign'); }
export function assignAccountManagerAdminEvent(actor, eventId, payload) { return assignResource(actor, 'event', eventId, payload, 'assign'); }
export function reassignAccountManagerAdminEvent(actor, eventId, payload) { return assignResource(actor, 'event', eventId, payload, 'reassign'); }

export function listAccountManagerAdminAssignments(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const managerById = new Map(users().map((user) => [String(user.id), user.name]));
  const items = listRows('account_manager_assignments').data.map((item) => ({ id: item.id, clientId: item.clientId || null, eventId: item.eventId || null, accountManagerId: item.accountManagerId, accountManagerName: managerById.get(String(item.accountManagerId)) || null, role: item.role || 'primary', assignedBy: item.assignedBy, assignedAt: item.assignedAt || item.created_at, removedAt: item.removedAt || null, reason: item.reason || item.removalReason || null, status: item.removedAt ? 'ended' : 'active' }));
  return page(items, query);
}

export function listAccountManagerAdminClients(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const { clientIds } = departmentScope();
  return scopePaged(listAccountManagerClients(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => clientIds.has(String(item.id)));
}

export function getAccountManagerAdminClient(actor, clientId) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const { clientIds } = departmentScope();
  if (!clientIds.has(String(clientId))) throw adminError('CLIENT_NOT_FOUND', 'Client not found.', 404);
  return getAccountManagerClient(actor, clientId);
}

export function listAccountManagerAdminEvents(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.events.view_all');
  const { eventIds } = departmentScope();
  return scopePaged(listAccountManagerEvents(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => eventIds.has(String(item.id)));
}

export function getAccountManagerAdminEventWorkspace(actor, eventId) {
  assertAdmin(actor, 'account_manager_admin.events.view_all');
  const { eventIds } = departmentScope();
  if (!eventIds.has(String(eventId))) throw adminError('EVENT_NOT_FOUND', 'Event not found.', 404);
  return getAccountManagerEventWorkspace(actor, eventId);
}

export function listAccountManagerAdminMedia(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.media.view_department');
  const { eventIds } = departmentScope();
  return scopePaged(listAccountManagerMedia(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => eventIds.has(String(item.eventId)));
}

export function listAccountManagerAdminStudioRequests(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.studio_requests.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerStudioRequests(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.createdBy ?? item.accountManagerId)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminStudioRequest(actor, requestId) {
  assertAdmin(actor, 'account_manager_admin.studio_requests.view_all');
  const allowed = listAccountManagerAdminStudioRequests(actor, { pageSize: 100 }).items.some((item) => same(item.id, requestId));
  if (!allowed) throw adminError('STUDIO_REQUEST_NOT_FOUND', 'Studio request not found.', 404);
  return getAccountManagerStudioRequest(actor, requestId);
}

export function listAccountManagerAdminPackages(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.packages.view_all');
  const { userIds, eventIds } = departmentScope();
  return page(listAccountManagerPackages(actor).filter((item) => userIds.has(String(item.accountManagerId ?? item.recipientUserId)) || eventIds.has(String(item.eventId))), query);
}

export function getAccountManagerAdminPackage(actor, packageId) {
  assertAdmin(actor, 'account_manager_admin.packages.view_all');
  const allowed = listAccountManagerAdminPackages(actor, { pageSize: 100 }).items.some((item) => same(item.id, packageId));
  if (!allowed) throw adminError('PACKAGE_NOT_FOUND', 'Published package not found.', 404);
  return getAccountManagerPackage(actor, packageId);
}

export function remindAccountManagerPackageReviewer(actor, packageId) {
  assertAdmin(actor, 'account_manager_admin.packages.monitor');
  const packageRecord = listRows('studio_pr_packages').data.find((item) => same(item.id, packageId));
  if (!packageRecord || !listAccountManagerAdminPackages(actor, { pageSize: 100 }).items.some((item) => same(item.id, packageId))) throw adminError('PACKAGE_NOT_FOUND', 'Published package not found.', 404);
  const recipientId = packageRecord.accountManagerId ?? packageRecord.recipientUserId;
  notify(recipientId, 'packageReviewReminder', 'package', packageRecord.id, 'HIGH', { packageName: packageRecord.name });
  audit(actor, 'account_manager_admin.package.remind_reviewer', `studio_pr_packages/${packageRecord.id}`, `Sent a package review reminder for ${packageRecord.name || packageRecord.id}.`);
  return { reminded: true, recipientUserId: recipientId };
}

export function reassignAccountManagerPackageReviewer(actor, packageId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.packages.reassign_review');
  const member = findAccountManager(payload.accountManagerId);
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('REASSIGN_REASON_REQUIRED', 'A reassignment reason is required.');
  getAccountManagerAdminPackage(actor, packageId);
  const current = listRows('studio_pr_packages').data.find((item) => same(item.id, packageId));
  const updated = updateRows('studio_pr_packages', [{ column: 'id', value: current.id }], { accountManagerId: member.id, recipientUserId: member.id, reviewerReassignedAt: nowIso(), reviewerReassignedBy: actor.id, reviewerReassignmentReason: reason }).data[0];
  notify(member.id, 'packageReviewAssigned', 'package', updated.id, 'HIGH', { packageName: updated.name });
  audit(actor, 'account_manager_admin.package.reassign_reviewer', `studio_pr_packages/${updated.id}`, `Reassigned package review to ${member.name}.`, { previousReviewerId: current.accountManagerId, nextReviewerId: member.id, reason });
  return getAccountManagerAdminPackage(actor, packageId);
}

export function listAccountManagerAdminPhotoUpdates(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.photo_updates.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerPhotoUpdates(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.createdBy ?? item.requestedByUserId)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminPhotoUpdate(actor, requestId) {
  assertAdmin(actor, 'account_manager_admin.photo_updates.view_all');
  if (!listAccountManagerAdminPhotoUpdates(actor, { pageSize: 100 }).items.some((item) => same(item.id, requestId))) throw adminError('PHOTO_UPDATE_NOT_FOUND', 'Photo update request not found.', 404);
  return getAccountManagerPhotoUpdate(actor, requestId);
}

export function listAccountManagerAdminFeedback(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.feedback.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerFeedback(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.authorId ?? item.accountManagerId)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminFeedback(actor, feedbackId) {
  assertAdmin(actor, 'account_manager_admin.feedback.view_all');
  if (!listAccountManagerAdminFeedback(actor, { pageSize: 100 }).items.some((item) => same(item.id, feedbackId))) throw adminError('FEEDBACK_NOT_FOUND', 'Feedback not found.', 404);
  return getAccountManagerFeedback(actor, feedbackId);
}

export function updateAccountManagerAdminFeedback(actor, feedbackId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.feedback.manage');
  getAccountManagerAdminFeedback(actor, feedbackId);
  const current = listRows('package_feedback').data.find((item) => same(item.id, feedbackId));
  const patch = { updatedAt: nowIso(), updatedBy: actor.id };
  if (payload.status !== undefined) patch.status = code(payload.status);
  if (payload.priority !== undefined) patch.priority = code(payload.priority);
  if (payload.accountManagerId !== undefined) patch.accountManagerId = findAccountManager(payload.accountManagerId).id;
  const updated = updateRows('package_feedback', [{ column: 'id', value: current.id }], patch).data[0];
  audit(actor, 'account_manager_admin.feedback.update', `package_feedback/${updated.id}`, 'Updated department feedback ownership or status.', { previous: { status: current.status, priority: current.priority, accountManagerId: current.accountManagerId }, next: patch });
  return getAccountManagerAdminFeedback(actor, feedbackId);
}

export function listAccountManagerAdminPhotographerTasks(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerPhotographerTasks(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.assignedBy ?? item.accountManagerId)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminPhotographerTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.view_all');
  if (!listAccountManagerAdminPhotographerTasks(actor, { pageSize: 100 }).items.some((item) => same(item.id, taskId))) throw adminError('PHOTOGRAPHER_TASK_NOT_FOUND', 'Photographer task not found.', 404);
  return getAccountManagerPhotographerTask(actor, taskId);
}

export function listAccountManagerAdminUploads(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.uploads.manage');
  const { eventIds } = departmentScope();
  const items = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId))).map((item) => ({ id: item.id, batchName: item.batchName || item.name || `Upload ${item.id}`, clientId: item.clientId || null, eventId: item.eventId, accountManagerId: item.createdByUserId || item.accountManagerId || null, photographerId: item.photographerId || null, status: code(item.status), totalFiles: Number(item.totalFiles || 0), completedFiles: Number(item.completedFiles || 0), failedFiles: Number(item.failedFiles || 0), duplicateFiles: Number(item.duplicateFiles || 0), progress: Number(item.progress || 0), oneDriveStatus: item.syncStatus || item.oneDriveStatus || 'unknown', startedAt: item.startedAt || item.created_at, lastActivityAt: item.updated_at || item.created_at }));
  return page(items, query);
}

export function retryAccountManagerAdminUpload(actor, batchId) {
  assertAdmin(actor, 'account_manager_admin.uploads.manage');
  const result = retryPhotographerUploadRequest(batchId, actor);
  audit(actor, 'account_manager_admin.upload.retry', `photographer_upload_requests/${batchId}`, `Retried upload request ${batchId}.`);
  return result;
}

export function listAccountManagerAdminProposals(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.proposals.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerProposals(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.ownerId ?? item.createdBy)) || eventIds.has(String(item.eventId)));
}

export function getAccountManagerAdminProposal(actor, proposalId) {
  assertAdmin(actor, 'account_manager_admin.proposals.view_all');
  if (!listAccountManagerAdminProposals(actor, { pageSize: 100 }).items.some((item) => same(item.id, proposalId))) throw adminError('PROPOSAL_NOT_FOUND', 'Proposal not found.', 404);
  return getAccountManagerProposal(actor, proposalId);
}

export function reassignAccountManagerAdminProposal(actor, proposalId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.proposals.reassign');
  const member = findAccountManager(payload.accountManagerId);
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('REASSIGN_REASON_REQUIRED', 'A reassignment reason is required.');
  getAccountManagerAdminProposal(actor, proposalId);
  const current = listRows('proposals').data.find((item) => same(item.id, proposalId));
  const updated = updateRows('proposals', [{ column: 'id', value: current.id }], { ownerId: member.id, ownerUserId: member.id, updatedAt: nowIso() }).data[0];
  notify(member.id, 'proposalAssigned', 'proposal', updated.id, 'NORMAL', { proposalName: updated.name });
  audit(actor, 'account_manager_admin.proposal.reassign', `proposals/${updated.id}`, `Reassigned proposal to ${member.name}.`, { previousOwnerId: current.ownerId, nextOwnerId: member.id, reason });
  return getAccountManagerAdminProposal(actor, proposalId);
}

export function escalateAccountManagerAdminStudioRequest(actor, requestId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.studio_requests.escalate');
  const request = listRows('studio_requests').data.find((item) => same(item.id, requestId));
  if (!request) throw adminError('STUDIO_REQUEST_NOT_FOUND', 'Studio request not found.', 404);
  const reason = text(payload.reason, 1000);
  if (!reason) throw adminError('ESCALATION_REASON_REQUIRED', 'An escalation reason is required.');
  const updated = updateRows('studio_requests', [{ column: 'id', value: request.id }], { escalatedAt: nowIso(), escalatedBy: actor.id, escalationReason: reason, priority: payload.priority || request.priority || 'urgent' }).data[0];
  audit(actor, 'account_manager_admin.studio_request.escalate', `studio_requests/${request.id}`, `Escalated Studio request ${request.requestNumber || request.id}.`, { reason });
  return updated;
}

export function listAccountManagerAdminAnnouncements(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  return page(listRows('account_manager_announcements').data.map((item) => ({ ...item, readership: listRows('account_manager_announcement_recipients').data.filter((entry) => same(entry.announcementId, item.id)).length })), query);
}

export function createAccountManagerAdminAnnouncement(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const title = text(payload.title, 180);
  const content = text(payload.content, 8000);
  if (!title || !content) throw adminError('VALIDATION_FAILED', 'Announcement title and content are required.');
  if (payload.audienceType === 'all_employees') throw adminError('COMPANY_AUDIENCE_NOT_PERMITTED', 'Company-wide announcements require a separate permission.', 403);
  const status = ['draft', 'scheduled', 'published'].includes(code(payload.status)) ? code(payload.status) : 'draft';
  const announcement = insertRows('account_manager_announcements', { title, content, priority: ['normal', 'important', 'urgent'].includes(code(payload.priority)) ? code(payload.priority) : 'normal', audienceType: payload.audienceType || 'all_account_managers', audienceUserIds: list(payload.audienceUserIds), status, isPinned: Boolean(payload.isPinned), requiresAcknowledgement: Boolean(payload.requiresAcknowledgement), publishAt: payload.publishAt || null, expiresAt: payload.expiresAt || null, createdBy: actor.id, createdAt: nowIso(), updatedAt: nowIso() }).data[0];
  if (status === 'published') publishAccountManagerAdminAnnouncement(actor, announcement.id);
  audit(actor, 'account_manager_admin.announcement.create', `account_manager_announcements/${announcement.id}`, `Created announcement ${title}.`);
  return announcement;
}

export function updateAccountManagerAdminAnnouncement(actor, announcementId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const current = listRows('account_manager_announcements').data.find((item) => same(item.id, announcementId));
  if (!current) throw adminError('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  const allowed = ['title', 'content', 'priority', 'audienceType', 'audienceUserIds', 'isPinned', 'requiresAcknowledgement', 'publishAt', 'expiresAt', 'status'];
  const patch = Object.fromEntries(allowed.filter((key) => payload[key] !== undefined).map((key) => [key, payload[key]]));
  if (patch.title !== undefined) patch.title = text(patch.title, 180);
  if (patch.content !== undefined) patch.content = text(patch.content, 8000);
  patch.updatedAt = nowIso();
  return updateRows('account_manager_announcements', [{ column: 'id', value: current.id }], patch).data[0];
}

export function publishAccountManagerAdminAnnouncement(actor, announcementId) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const current = listRows('account_manager_announcements').data.find((item) => same(item.id, announcementId));
  if (!current) throw adminError('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  const recipients = current.audienceType === 'selected' ? accountManagers().filter((user) => list(current.audienceUserIds).some((id) => same(id, user.id))) : accountManagers();
  for (const recipient of recipients) {
    if (!listRows('account_manager_announcement_recipients').data.some((item) => same(item.announcementId, current.id) && same(item.userId, recipient.id))) insertRows('account_manager_announcement_recipients', { announcementId: current.id, userId: recipient.id, createdAt: nowIso() });
    notify(recipient.id, 'announcementPublished', 'announcement', current.id, current.priority === 'urgent' ? 'URGENT' : 'NORMAL', { title: current.title });
  }
  const updated = updateRows('account_manager_announcements', [{ column: 'id', value: current.id }], { status: 'published', publishedAt: nowIso(), publishedBy: actor.id, updatedAt: nowIso() }).data[0];
  audit(actor, 'account_manager_admin.announcement.publish', `account_manager_announcements/${current.id}`, `Published announcement ${current.title}.`, { recipientCount: recipients.length });
  return updated;
}

export function archiveAccountManagerAdminAnnouncement(actor, announcementId) {
  assertAdmin(actor, 'account_manager_admin.announcements.create');
  const updated = updateRows('account_manager_announcements', [{ column: 'id', value: announcementId }], { status: 'archived', archivedAt: nowIso(), archivedBy: actor.id }).data[0];
  if (!updated) throw adminError('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  audit(actor, 'account_manager_admin.announcement.archive', `account_manager_announcements/${announcementId}`, `Archived announcement ${updated.title}.`);
  return updated;
}

export function getAccountManagerAdminActivity(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.activity.view');
  const userById = new Map(users().map((user) => [String(user.id), user.name]));
  const { clientIds, eventIds } = departmentScope();
  const resourceInScope = (entry) => {
    const [type, id] = String(entry.resource || '').split('/');
    if (!id) return false;
    if (type === 'clients') return clientIds.has(String(id));
    if (type === 'events') return eventIds.has(String(id));
    const tableByType = { tasks: 'tasks', studio_requests: 'studio_requests', studio_pr_packages: 'studio_pr_packages', photo_update_requests: 'photo_update_requests', package_feedback: 'package_feedback', photographer_tasks: 'photographer_tasks', photographer_upload_requests: 'photographer_upload_requests', proposals: 'proposals' };
    const table = tableByType[type];
    if (!table) return false;
    const row = listRows(table).data.find((item) => same(item.id, id));
    return Boolean(row && (eventIds.has(String(row.eventId ?? row.event_id)) || clientIds.has(String(row.clientId ?? row.client_id))));
  };
  const items = listRows('audit_log').data.filter((entry) => userById.has(String(entry.actorUserId)) || resourceInScope(entry)).map((entry) => ({ id: entry.id, actorUserId: entry.actorUserId, actorName: userById.get(String(entry.actorUserId)) || 'System', action: entry.action, resource: entry.resource, status: entry.status, detail: entry.detail, createdAt: entry.createdAt || entry.created_at }));
  return page(items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), query);
}

export function listAccountManagerAdminNotifications(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.notifications.view');
  const items = listRows('notifications').data.filter((item) => same(item.userId, actor.id) && !item.dismissedAt).map((item) => ({ id: item.id, type: item.type, translationKey: item.translationKey, translationParamsJson: item.translationParamsJson || {}, resourceType: item.resourceType, resourceId: item.resourceId, priority: item.priority || 'NORMAL', readAt: item.readAt || null, createdAt: item.createdAt || item.created_at }));
  return page(items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), query);
}

export function getAccountManagerAdminReports(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.reports.view');
  const tasks = departmentTasks();
  const { userIds, clientIds, eventIds } = departmentScope();
  const events = listRows('events').data.filter((item) => eventIds.has(String(item.id)));
  const clients = listRows('clients').data.filter((item) => clientIds.has(String(item.id)));
  const packages = listRows('studio_pr_packages').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.accountManagerId ?? item.recipientUserId)));
  const requests = listRows('studio_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId)));
  const uploads = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId ?? item.event_id)));
  const photoUpdates = listRows('photo_update_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.requestedByUserId)));
  const proposals = listRows('proposals').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.ownerId ?? item.createdBy)));
  const feedback = listRows('package_feedback').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId)));
  return {
    generatedAt: nowIso(),
    filters: query,
    summary: {
      accountManagers: accountManagers().length,
      activeClients: clients.filter((item) => code(item.status || 'active') === 'active').length,
      activeEvents: events.filter((item) => !['completed', 'cancelled', 'archived'].includes(code(item.status))).length,
      activeTasks: tasks.filter((item) => ACTIVE_TASK_STATUSES.has(code(item.status))).length,
      overdueTasks: tasks.filter((item) => isOverdue(item)).length,
      completedTasks: tasks.filter((item) => COMPLETED_TASK_STATUSES.has(code(item.status))).length,
      packagesWaitingReview: packages.filter((item) => ['published', 'published_to_account_manager', 'waiting_for_review'].includes(code(item.status))).length,
      openStudioRequests: requests.filter((item) => !['completed', 'cancelled', 'archived'].includes(code(item.status))).length,
      failedUploads: uploads.filter((item) => code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0).length,
      openPhotoUpdates: photoUpdates.filter((item) => !['approved', 'cancelled', 'archived'].includes(code(item.status))).length,
      proposalsInProgress: proposals.filter((item) => !['approved', 'rejected', 'archived'].includes(code(item.status))).length,
      unresolvedFeedback: feedback.filter((item) => !['resolved', 'cancelled'].includes(code(item.status))).length,
    },
    teamWorkload: accountManagers().map((member) => ({ name: member.name, ...calculateAccountManagerWorkload(member.id) })),
  };
}

export function exportAccountManagerAdminReport(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.reports.export');
  const report = getAccountManagerAdminReports(actor, query);
  const quote = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const headers = ['Account Manager', 'Workload state', 'Score', 'Capacity', 'Active tasks', 'Overdue tasks', 'Active clients', 'Active events'];
  const rows = report.teamWorkload.map((item) => [item.name, item.state, item.score, item.capacity, item.activeTasks, item.overdueTasks, item.activeClients, item.activeEvents]);
  const content = [headers, ...rows].map((row) => row.map(quote).join(',')).join('\n');
  audit(actor, 'account_manager_admin.report.export', 'reports/workload', 'Exported Account Manager workload report.', { filters: query, rowCount: rows.length });
  return { filename: `account-manager-workload-${new Date().toISOString().slice(0, 10)}.csv`, contentType: 'text/csv;charset=utf-8', content };
}

export function getAccountManagerAdminNavigationSummary(actor) {
  assertAdmin(actor, 'account_manager_admin.navigation_summary.view');
  const tasks = departmentTasks();
  const { userIds, eventIds } = departmentScope();
  const requests = listRows('studio_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId)));
  const packages = listRows('studio_pr_packages').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.accountManagerId ?? item.recipientUserId)));
  const updates = listRows('photo_update_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.requestedByUserId)));
  const feedback = listRows('package_feedback').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId)));
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.assignedBy ?? item.accountManagerId)));
  const uploads = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId ?? item.event_id)));
  return {
    activeTeamTasks: tasks.filter((item) => ACTIVE_TASK_STATUSES.has(code(item.status))).length,
    overdueTeamTasks: tasks.filter((item) => isOverdue(item)).length,
    studioRequestsNeedResponse: requests.filter((item) => code(item.status) === 'waiting_for_account_manager').length,
    urgentStudioRequests: requests.filter((item) => code(item.priority) === 'urgent' && !['completed', 'cancelled', 'archived'].includes(code(item.status))).length,
    packagesWaitingReview: packages.filter((item) => ['published', 'published_to_account_manager', 'waiting_for_review'].includes(code(item.status))).length,
    overduePackageReviews: packages.filter((item) => isOverdue(item, 'reviewDeadline')).length,
    openPhotoUpdates: updates.filter((item) => !['approved', 'cancelled', 'archived'].includes(code(item.status))).length,
    photoUpdatesReadyReview: updates.filter((item) => ['updated_version_ready', 'ready_for_review', 'account_manager_reviewing'].includes(code(item.status))).length,
    unresolvedFeedback: feedback.filter((item) => !['resolved', 'cancelled'].includes(code(item.status))).length,
    overduePhotographerTasks: photographerTasks.filter((item) => isOverdue(item, 'uploadDeadline')).length,
    failedPhotographerSubmissions: photographerTasks.filter((item) => code(item.status).includes('fail')).length,
    failedUploads: uploads.filter((item) => code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0).length,
    scheduledAnnouncements: listRows('account_manager_announcements').data.filter((item) => ['draft', 'scheduled'].includes(code(item.status))).length,
    unreadNotifications: listRows('notifications').data.filter((item) => same(item.userId, actor.id) && !item.readAt && !item.dismissedAt).length,
  };
}

export function getAccountManagerAdminDashboard(actor) {
  assertAdmin(actor, 'account_manager_admin.dashboard.view');
  const reports = getAccountManagerAdminReports(actor);
  const navigation = getAccountManagerAdminNavigationSummary(actor);
  const workloads = accountManagers().map((member) => ({ ...safeUser(member), ...calculateAccountManagerWorkload(member.id) }));
  const attention = [
    ...departmentTasks().filter((item) => isOverdue(item)).map((item) => ({ type: 'overdue_task', priority: 3, title: item.title, href: `/account-manager-admin/tasks/${item.id}` })),
    ...listAccountManagerAdminUploads(actor, { pageSize: 100 }).items.filter((item) => code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0).map((item) => ({ type: 'failed_upload', priority: 2, title: item.batchName || `Upload ${item.id}`, href: `/account-manager-admin/uploads?batch=${item.id}` })),
    ...workloads.filter((item) => item.overloaded).map((item) => ({ type: 'overloaded_manager', priority: 6, title: item.name, href: `/account-manager-admin/team/${item.id}` })),
  ].sort((a, b) => a.priority - b.priority).slice(0, 20);
  return { summary: reports.summary, navigation, teamWorkload: workloads, attention, announcements: listRows('account_manager_announcements').data.filter((item) => item.status === 'published').slice(-5), recentActivity: getAccountManagerAdminActivity(actor, { pageSize: 10 }).items };
}

export function getAccountManagerAdminProgress(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.progress.view');
  const report = getAccountManagerAdminReports(actor, query);
  const totalTasks = report.summary.activeTasks + report.summary.completedTasks;
  return {
    ...report,
    performance: {
      taskCompletionRate: totalTasks ? Math.round((report.summary.completedTasks / totalTasks) * 100) : 0,
      overdueTaskRate: totalTasks ? Math.round((report.summary.overdueTasks / totalTasks) * 100) : 0,
      uploadSuccessRate: Math.max(0, 100 - Math.round((report.summary.failedUploads / Math.max(1, listAccountManagerAdminUploads(actor, { pageSize: 100 }).total)) * 100)),
    },
    workflowStages: ['client_brief_received', 'event_created', 'photographer_assigned', 'images_received', 'studio_request_created', 'studio_processing', 'package_published', 'account_manager_review', 'changes_requested', 'updated_package_published', 'approved', 'delivered', 'completed', 'archived'],
  };
}
