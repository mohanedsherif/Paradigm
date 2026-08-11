import { hasPermission } from '../config/permissions.js';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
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
  getAccountManagerPhotoUpdate,
  getAccountManagerStudioRequest,
  listAccountManagerPhotoUpdates,
  listAccountManagerStudioRequests,
} from './accountManagerRequests.service.js';
import {
  getAccountManagerPhotographerTaskWithAi,
  getAccountManagerProposal,
  listAccountManagerPhotographerTasks,
  listAccountManagerProposals,
  regenerateAccountManagerPhotographerTaskLink,
  disableAccountManagerPhotographerTaskLink,
} from './accountManagerCommercial.service.js';
import { retryPhotographerUploadRequest } from './photographerUpload.service.js';
import { ensureOneDriveFolderPath } from './oneDrive.service.js';
import { sanitizeOneDriveName } from '../utils/storageNaming.js';
import { embedText } from './clipEmbedding.service.js';
import { searchMediaByEmbeddingForEventScope } from '../db/repositories/mediaEmbeddings.repository.js';
import { hybridRank } from './mediaSearchRanking.service.js';
import { clampLimit, cleanDate, cleanIntegerFilter, cleanOptional, toResult } from './mediaSemanticSearch.service.js';
import { env } from '../config/env.js';

const DEPARTMENT = 'account_management';
const ACTIVE_TASK_STATUSES = new Set(['draft', 'open', 'assigned', 'in_progress', 'waiting_for_client', 'waiting_for_photographer', 'waiting_for_studio', 'waiting_for_review', 'changes_requested', 'blocked', 'overdue']);
const COMPLETED_TASK_STATUSES = new Set(['completed', 'approved', 'delivered']);
const CLOSED_TASK_STATUSES = new Set([...COMPLETED_TASK_STATUSES, 'cancelled', 'archived']);
const TASK_STATUSES = new Set([...ACTIVE_TASK_STATUSES, ...CLOSED_TASK_STATUSES]);
const PRIORITIES = new Set(['low', 'normal', 'medium', 'high', 'urgent']);
const EVENT_FOLDER_CATEGORIES = ['People', 'Podium', 'Stage Setups', 'Backdrop', 'Signage', 'Logos', 'Gates', 'Registration Counter', 'Ballroom Layouts', 'Chairs & Side Tables', 'Footer & Stage Mask', 'Other', 'Lighting System', 'Exhibition Booths', 'Mockups', 'Giveaways'];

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

// Backward-compatible with tasks created before multi-assignee support: a
// task with only the legacy singular assigneeUserId/assignedTo field is
// treated as a one-person group.
function taskAssigneeIds(task) {
  const ids = Array.isArray(task.assigneeUserIds) && task.assigneeUserIds.length
    ? task.assigneeUserIds
    : [task.assigneeUserId ?? task.assignedTo];
  return ids.filter((id) => id !== undefined && id !== null && id !== '');
}

function taskHasAssignee(task, userId) {
  return taskAssigneeIds(task).some((id) => same(id, userId));
}

function departmentTasks() {
  return listRows('tasks').data.filter((task) => task.department === DEPARTMENT || accountManagers().some((user) => taskHasAssignee(task, user.id)));
}

function safeTask(task) {
  const assigneeIds = taskAssigneeIds(task);
  const usersById = new Map(users().map((user) => [String(user.id), user]));
  const assignees = assigneeIds.map((id) => usersById.get(String(id))).filter(Boolean).map((user) => ({ id: user.id, name: user.name }));
  return {
    id: task.id,
    taskNumber: task.taskNumber || `AMT-${task.id}`,
    title: task.title,
    instructions: task.instructions || task.description || '',
    taskType: task.taskType || task.type || 'other',
    clientId: task.clientId || null,
    eventId: task.eventId || null,
    assigneeUserId: assigneeIds[0] ?? null,
    assigneeName: assignees[0]?.name || null,
    assigneeUserIds: assigneeIds,
    assignees,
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
  const tasks = departmentTasks().filter((task) => taskHasAssignee(task, userId) && ACTIVE_TASK_STATUSES.has(code(task.status)));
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
    const completedThisMonth = departmentTasks().filter((task) => taskHasAssignee(task, member.id) && COMPLETED_TASK_STATUSES.has(code(task.status)) && String(task.completedAt || '').startsWith(completedMonth)).length;
    return { ...safeUser(member), ...workload, completedThisMonth };
  });
  return page(items, query);
}

export function getAccountManagerAdminTeamMember(actor, userId) {
  assertAdmin(actor, 'account_manager_admin.team.view');
  const member = findAccountManager(userId);
  return { ...safeUser(member), ...calculateAccountManagerWorkload(userId), tasks: departmentTasks().filter((task) => taskHasAssignee(task, userId)).map(safeTask) };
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
  if (query.assigneeUserId) tasks = tasks.filter((task) => task.assigneeUserIds.some((id) => same(id, query.assigneeUserId)));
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
  if (!partial || payload.assigneeUserIds !== undefined || payload.assigneeUserId !== undefined || payload.assignedTo !== undefined) {
    const rawIds = Array.isArray(payload.assigneeUserIds) && payload.assigneeUserIds.length
      ? payload.assigneeUserIds
      : [payload.assigneeUserId ?? payload.assignedTo];
    const ids = [...new Set(rawIds.filter((id) => id !== undefined && id !== null && id !== '').map(String))];
    if (!ids.length) throw adminError('VALIDATION_FAILED', 'At least one assignee is required.');
    const members = ids.map((id) => findAccountManager(id));
    output.assigneeUserIds = members.map((member) => member.id);
    output.assigneeUserId = output.assigneeUserIds[0];
    output.assigneeRole = members[0].role;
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

// Keeps the response shape backward-compatible for the common single-
// assignee case (a plain workload object, as before multi-assignee support)
// while still surfacing every assignee's workload for a group task.
function workloadForAssignees(ids) {
  return ids.length === 1 ? calculateAccountManagerWorkload(ids[0]) : ids.map((id) => calculateAccountManagerWorkload(id));
}

export async function createAccountManagerAdminTask(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.create');
  const values = validateTaskPayload(payload);
  const timestamp = nowIso();
  const task = insertRows('tasks', { ...values, taskNumber: `AMT-${Date.now().toString(36).toUpperCase()}`, department: DEPARTMENT, status: values.status || (payload.saveDraft ? 'draft' : 'assigned'), assignedBy: actor.id, createdByUserId: actor.id, createdAt: timestamp, updatedAt: timestamp }).data[0];
  taskHistory(task.id, null, task.status, actor, 'Task created.');
  for (const assigneeId of task.assigneeUserIds) {
    notify(assigneeId, 'taskAssigned', 'task', task.id, task.priority === 'urgent' ? 'URGENT' : 'NORMAL', { taskNumber: task.taskNumber });
  }
  audit(actor, 'account_manager_admin.task.create', `tasks/${task.id}`, `Created ${task.taskNumber}.`, { assigneeUserIds: task.assigneeUserIds });
  return { task: safeTask(task), workload: workloadForAssignees(task.assigneeUserIds) };
}

export async function updateAccountManagerAdminTask(actor, taskId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.tasks.reassign');
  const current = departmentTasks().find((entry) => same(entry.id, taskId));
  if (!current) throw adminError('TASK_NOT_FOUND', 'Task not found.', 404);
  const patch = { ...validateTaskPayload(payload, { partial: true }), updatedAt: nowIso(), updatedBy: actor.id };
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], patch).data[0];
  if (patch.status && code(current.status) !== patch.status) taskHistory(current.id, code(current.status), patch.status, actor, payload.reason || 'Task updated.');
  if (patch.assigneeUserIds) {
    const previousIds = taskAssigneeIds(current);
    const newlyAdded = patch.assigneeUserIds.filter((id) => !previousIds.some((previousId) => same(previousId, id)));
    for (const assigneeId of newlyAdded) {
      notify(assigneeId, 'taskAssigned', 'task', current.id, 'NORMAL', { taskNumber: current.taskNumber || `AMT-${current.id}` });
    }
  }
  audit(actor, 'account_manager_admin.task.update', `tasks/${current.id}`, `Updated ${current.taskNumber || current.id}.`, { previousAssignees: taskAssigneeIds(current), nextAssignees: patch.assigneeUserIds });
  return { task: safeTask(updated), workload: patch.assigneeUserIds ? workloadForAssignees(patch.assigneeUserIds) : null };
}

export function completeAccountManagerAdminTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.tasks.complete');
  const current = getAccountManagerAdminTask(actor, taskId);
  if (COMPLETED_TASK_STATUSES.has(current.status)) return current;
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status: 'completed', progress: 100, completedAt: timestamp, completedBy: actor.id, updatedAt: timestamp }).data[0];
  taskHistory(current.id, current.status, 'completed', actor, 'Task completed.');
  for (const assigneeId of taskAssigneeIds(updated)) {
    notify(assigneeId, 'taskCompleted', 'task', updated.id, 'NORMAL', { taskNumber: updated.taskNumber || `AMT-${updated.id}` });
  }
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
  for (const assigneeId of taskAssigneeIds(updated)) {
    notify(assigneeId, 'taskReopened', 'task', updated.id, 'HIGH', { taskNumber: updated.taskNumber || `AMT-${updated.id}` });
  }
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
  const userById = new Map(users().map((user) => [String(user.id), user.name]));
  const clientById = new Map(listRows('clients').data.map((client) => [String(client.id), client]));
  const eventById = new Map(listRows('events').data.map((event) => [String(event.id), event]));
  const items = listRows('account_manager_assignments').data.map((item) => {
    const event = eventById.get(String(item.eventId));
    const client = clientById.get(String(item.clientId || event?.clientId));
    return {
      id: item.id,
      assignmentType: item.eventId ? 'event' : 'client',
      clientId: item.clientId || event?.clientId || null,
      clientName: client?.name || null,
      eventId: item.eventId || null,
      eventName: event?.eventName || event?.name || null,
      accountManagerId: item.accountManagerId,
      accountManagerName: managerById.get(String(item.accountManagerId)) || null,
      role: item.role || 'primary',
      assignedBy: item.assignedBy,
      assignedByName: userById.get(String(item.assignedBy)) || 'Admin',
      assignedAt: item.assignedAt || item.created_at,
      endedAt: item.removedAt || null,
      removedAt: item.removedAt || null,
      reason: item.reason || item.removalReason || null,
      status: item.removedAt ? 'ended' : 'active'
    };
  });
  return page(items, query);
}

export function listAccountManagerAdminClients(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const { clientIds } = departmentScope();
  const scoped = listRows('clients').data.filter((client) => clientIds.has(String(client.id))).map((client) => safeAdminClient(client));
  return page(scoped.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))), query);
}

export function getAccountManagerAdminClient(actor, clientId) {
  assertAdmin(actor, 'account_manager_admin.clients.view_all');
  const client = assertAdminClient(clientId);
  const events = listRows('events').data.filter((event) => same(event.clientId, client.id)).map(safeAdminEvent);
  const history = listAccountManagerAdminAssignments(actor, { pageSize: 100 }).items.filter((item) => same(item.clientId, client.id) && !item.eventId);
  return { ...safeAdminClient(client), events, assignmentHistory: history };
}

export function listAccountManagerAdminEvents(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.events.view_all');
  const { eventIds } = departmentScope();
  let events = listRows('events').data.filter((event) => eventIds.has(String(event.id))).map(safeAdminEvent);
  if (query.clientId) events = events.filter((event) => same(event.clientId, query.clientId));
  if (query.accountManagerId) events = events.filter((event) => same(event.accountManagerUserId, query.accountManagerId));
  if (query.oneDriveStatus) events = events.filter((event) => code(event.oneDriveStatus) === code(query.oneDriveStatus));
  return page(events.sort((a, b) => String(b.startDate || '').localeCompare(String(a.startDate || ''))), query);
}

export function getAccountManagerAdminEventWorkspace(actor, eventId) {
  assertAdmin(actor, 'account_manager_admin.events.view_all');
  const event = assertAdminEvent(eventId);
  const history = listAccountManagerAdminAssignments(actor, { pageSize: 100 }).items.filter((item) => same(item.eventId, event.id));
  return { event: safeAdminEvent(event), assignmentHistory: history };
}

export function createAccountManagerAdminClient(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.create');
  const name = text(payload.name, 180);
  if (!name) throw adminError('VALIDATION_FAILED', 'Client name is required.');
  const clientCode = text(payload.clientCode || payload.code || nextCode('CLIENT', 'clients', 'clientCode'), 50).toUpperCase();
  if (listRows('clients').data.some((client) => String(client.clientCode || client.code || '').toUpperCase() === clientCode)) throw adminError('CLIENT_CODE_EXISTS', 'A client with this code already exists.', 409);
  const timestamp = nowIso();
  const managerId = payload.accountManagerId || payload.accountManagerUserId || payload.defaultAccountManagerId || null;
  if (managerId) findAccountManager(managerId);
  const client = insertRows('clients', {
    clientCode,
    code: clientCode,
    name,
    companyName: text(payload.companyName || payload.company, 180),
    industry: text(payload.industry, 120),
    primaryContactName: text(payload.primaryContactName || payload.primaryContact, 180),
    primaryContactEmail: validateEmail(payload.primaryContactEmail || payload.contactEmail, 'Primary contact email'),
    primaryContactPhone: text(payload.primaryContactPhone || payload.contactPhone, 60),
    secondaryContactName: text(payload.secondaryContactName, 180),
    secondaryContactEmail: validateEmail(payload.secondaryContactEmail, 'Secondary contact email'),
    secondaryContactPhone: text(payload.secondaryContactPhone, 60),
    website: text(payload.website, 300),
    country: text(payload.country, 100),
    city: text(payload.city, 100),
    address: text(payload.address, 500),
    notes: text(payload.notes, 4000),
    status: code(payload.status || 'active'),
    department: DEPARTMENT,
    accountManagerUserId: managerId,
    primaryAccountManagerId: managerId,
    defaultAccountManagerId: managerId,
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  if (managerId) assignResource(actor, 'client', client.id, { accountManagerId: managerId, reason: payload.reason || 'Client created with default owner.' }, 'assign');
  audit(actor, 'account_manager_admin.client.create', `clients/${client.id}`, `Created client ${client.name}.`);
  return safeAdminClient(listRows('clients').data.find((item) => same(item.id, client.id)));
}

export function updateAccountManagerAdminClient(actor, clientId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.update');
  const current = assertAdminClient(clientId);
  const patch = {};
  for (const [field, max] of [['name', 180], ['companyName', 180], ['industry', 120], ['primaryContactName', 180], ['primaryContactPhone', 60], ['secondaryContactName', 180], ['secondaryContactPhone', 60], ['website', 300], ['country', 100], ['city', 100], ['address', 500], ['notes', 4000]]) {
    if (payload[field] !== undefined) patch[field] = text(payload[field], max);
  }
  if (payload.clientCode !== undefined) {
    const clientCode = text(payload.clientCode, 50).toUpperCase();
    if (listRows('clients').data.some((client) => !same(client.id, current.id) && String(client.clientCode || client.code || '').toUpperCase() === clientCode)) throw adminError('CLIENT_CODE_EXISTS', 'A client with this code already exists.', 409);
    patch.clientCode = clientCode;
    patch.code = clientCode;
  }
  if (payload.primaryContactEmail !== undefined) patch.primaryContactEmail = validateEmail(payload.primaryContactEmail, 'Primary contact email');
  if (payload.secondaryContactEmail !== undefined) patch.secondaryContactEmail = validateEmail(payload.secondaryContactEmail, 'Secondary contact email');
  if (payload.status !== undefined) patch.status = code(payload.status);
  if (payload.accountManagerId !== undefined || payload.accountManagerUserId !== undefined) {
    const managerId = payload.accountManagerId || payload.accountManagerUserId || null;
    if (managerId) findAccountManager(managerId);
    patch.accountManagerUserId = managerId;
    patch.primaryAccountManagerId = managerId;
    patch.defaultAccountManagerId = managerId;
  }
  if (!Object.keys(patch).length) throw adminError('VALIDATION_FAILED', 'No supported client changes were provided.');
  patch.updatedAt = nowIso();
  const updated = updateRows('clients', [{ column: 'id', value: current.id }], patch).data[0];
  audit(actor, 'account_manager_admin.client.update', `clients/${updated.id}`, `Updated client ${updated.name}.`);
  return safeAdminClient(updated);
}

export function archiveAccountManagerAdminClient(actor, clientId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.clients.archive');
  const current = assertAdminClient(clientId);
  const timestamp = nowIso();
  const updated = updateRows('clients', [{ column: 'id', value: current.id }], { status: 'archived', archivedAt: timestamp, updatedAt: timestamp }).data[0];
  for (const event of listRows('events').data.filter((item) => same(item.clientId, current.id) && code(item.status) !== 'archived')) {
    updateRows('events', [{ column: 'id', value: event.id }], { status: 'archived', archivedAt: timestamp, updatedAt: timestamp });
  }
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => !item.removedAt && same(item.clientId, current.id))) {
    updateRows('account_manager_assignments', [{ column: 'id', value: assignment.id }], { removedAt: timestamp, removalReason: text(payload.reason, 1000) || 'Archived' });
  }
  audit(actor, 'account_manager_admin.client.archive', `clients/${updated.id}`, `Archived client ${updated.name}.`);
  return safeAdminClient(updated);
}

async function provisionAdminEventOneDrive(actor, event) {
  const folderName = sanitizeOneDriveName(`${event.eventName || event.name}_${event.startDate || event.eventDate || event.date || 'date'}_${event.city || event.venue || event.location || 'location'}`, { fallbackPrefix: 'Event' });
  updateRows('events', [{ column: 'id', value: event.id }], { oneDriveStatus: 'creating', oneDriveFolderProvisionStatus: 'creating', updatedAt: nowIso() });
  try {
    const workspace = await ensureOneDriveFolderPath(['Paradigm-Studio', 'Events', folderName]);
    for (const category of EVENT_FOLDER_CATEGORIES) {
      await ensureOneDriveFolderPath(['Paradigm-Studio', 'Events', folderName, category]);
    }
    const eventFolder = workspace.folders.at(-1);
    const patch = {
      oneDriveStatus: 'ready',
      oneDriveFolderProvisionStatus: 'ready',
      oneDriveFolderId: eventFolder?.id || '',
      oneDriveFolderUrl: eventFolder?.webUrl || '',
      oneDriveFolderPath: workspace.path,
      oneDriveFolderProvisionError: '',
      oneDriveFolderProvisionedAt: nowIso(),
      updatedAt: nowIso()
    };
    const updated = updateRows('events', [{ column: 'id', value: event.id }], patch).data[0];
    audit(actor, 'account_manager_admin.onedrive.folder_created', `events/${event.id}`, `Created OneDrive folders for ${event.name || event.eventName}.`, { path: workspace.path });
    return safeAdminEvent(updated);
  } catch (error) {
    const updated = updateRows('events', [{ column: 'id', value: event.id }], { oneDriveStatus: 'failed', oneDriveFolderProvisionStatus: 'failed', oneDriveFolderProvisionError: error.message, updatedAt: nowIso() }).data[0];
    audit(actor, 'account_manager_admin.onedrive.folder_failed', `events/${event.id}`, `OneDrive folder setup failed for ${event.name || event.eventName}.`, { error: error.message });
    return { ...safeAdminEvent(updated), oneDriveError: error.message };
  }
}

export async function createAccountManagerAdminEvent(actor, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.events.create');
  const client = assertAdminClient(payload.clientId);
  const name = text(payload.name || payload.eventName, 180);
  if (!name) throw adminError('VALIDATION_FAILED', 'Event name is required.');
  const venue = text(payload.venue || payload.location, 300);
  if (!venue) throw adminError('VALIDATION_FAILED', 'Venue is required.');
  const startDate = validateDate(payload.startDate || payload.eventDate || payload.date, 'Start date', true);
  const endDate = validateDate(payload.endDate, 'End date');
  if (endDate && endDate < startDate) throw adminError('VALIDATION_FAILED', 'End date cannot be before start date.');
  const eventCode = text(payload.eventCode || payload.code || nextCode('EVENT', 'events', 'eventCode'), 50).toUpperCase();
  if (listRows('events').data.some((event) => String(event.eventCode || event.code || '').toUpperCase() === eventCode)) throw adminError('EVENT_CODE_EXISTS', 'An event with this code already exists.', 409);
  const managerId = payload.accountManagerId || payload.accountManagerUserId || client.accountManagerUserId || client.primaryAccountManagerId || client.defaultAccountManagerId || null;
  if (managerId) findAccountManager(managerId);
  const timestamp = nowIso();
  const event = insertRows('events', {
    eventCode,
    code: eventCode,
    name,
    eventName: name,
    clientId: client.id,
    type: code(payload.type || payload.eventType || 'other'),
    venue,
    location: venue,
    city: text(payload.city, 100),
    startDate,
    eventDate: startDate,
    date: startDate,
    startTime: text(payload.startTime, 20),
    endDate,
    endTime: text(payload.endTime, 20),
    submissionDate: validateDate(payload.submissionDate, 'Submission date'),
    description: text(payload.description, 5000),
    expectedImageCount: Math.max(0, Number(payload.expectedImageCount || payload.expectedNumberOfImages || 0) || 0),
    status: code(payload.status || 'upcoming'),
    department: DEPARTMENT,
    accountManagerUserId: managerId,
    primaryAccountManagerId: managerId,
    accountManagerId: managerId,
    oneDriveStatus: 'not_created',
    oneDriveFolderProvisionStatus: 'not_created',
    notes: text(payload.notes, 4000),
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  if (managerId) assignResource(actor, 'event', event.id, { accountManagerId: managerId, reason: payload.reason || 'Event created with owner.' }, 'assign');
  audit(actor, 'account_manager_admin.event.create', `events/${event.id}`, `Created event ${event.name}.`);
  const provisioned = await provisionAdminEventOneDrive(actor, event);
  return provisioned.oneDriveStatus === 'failed' ? { ...provisioned, warning: 'Event created, but OneDrive folders could not be created.' } : provisioned;
}

export function updateAccountManagerAdminEvent(actor, eventId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.events.update');
  const current = assertAdminEvent(eventId);
  const patch = {};
  if (payload.name !== undefined || payload.eventName !== undefined) {
    patch.name = text(payload.name ?? payload.eventName, 180);
    patch.eventName = patch.name;
  }
  if (payload.eventCode !== undefined) {
    const eventCode = text(payload.eventCode, 50).toUpperCase();
    if (listRows('events').data.some((event) => !same(event.id, current.id) && String(event.eventCode || event.code || '').toUpperCase() === eventCode)) throw adminError('EVENT_CODE_EXISTS', 'An event with this code already exists.', 409);
    patch.eventCode = eventCode;
    patch.code = eventCode;
  }
  if (payload.clientId !== undefined) patch.clientId = assertAdminClient(payload.clientId).id;
  if (payload.type !== undefined || payload.eventType !== undefined) patch.type = code(payload.type ?? payload.eventType);
  for (const [field, max] of [['venue', 300], ['city', 100], ['startTime', 20], ['endTime', 20], ['description', 5000], ['notes', 4000]]) {
    if (payload[field] !== undefined) patch[field] = text(payload[field], max);
  }
  if (payload.venue !== undefined) patch.location = patch.venue;
  if (payload.startDate !== undefined || payload.eventDate !== undefined || payload.date !== undefined) {
    patch.startDate = validateDate(payload.startDate ?? payload.eventDate ?? payload.date, 'Start date', true);
    patch.eventDate = patch.startDate;
    patch.date = patch.startDate;
  }
  if (payload.endDate !== undefined) patch.endDate = validateDate(payload.endDate, 'End date');
  if (payload.submissionDate !== undefined) patch.submissionDate = validateDate(payload.submissionDate, 'Submission date');
  if (patch.endDate && (patch.startDate || current.startDate || current.eventDate || current.date) && patch.endDate < (patch.startDate || current.startDate || current.eventDate || current.date)) throw adminError('VALIDATION_FAILED', 'End date cannot be before start date.');
  if (payload.expectedImageCount !== undefined || payload.expectedNumberOfImages !== undefined) patch.expectedImageCount = Math.max(0, Number(payload.expectedImageCount ?? payload.expectedNumberOfImages) || 0);
  if (payload.status !== undefined) patch.status = code(payload.status);
  if (payload.accountManagerId !== undefined || payload.accountManagerUserId !== undefined) {
    const managerId = payload.accountManagerId || payload.accountManagerUserId || null;
    if (managerId) findAccountManager(managerId);
    patch.accountManagerUserId = managerId;
    patch.primaryAccountManagerId = managerId;
    patch.accountManagerId = managerId;
  }
  if (!Object.keys(patch).length) throw adminError('VALIDATION_FAILED', 'No supported event changes were provided.');
  patch.updatedAt = nowIso();
  const updated = updateRows('events', [{ column: 'id', value: current.id }], patch).data[0];
  audit(actor, 'account_manager_admin.event.update', `events/${updated.id}`, `Updated event ${updated.name || updated.eventName}.`);
  return safeAdminEvent(updated);
}

export function archiveAccountManagerAdminEvent(actor, eventId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.events.archive');
  const current = assertAdminEvent(eventId);
  const timestamp = nowIso();
  const updated = updateRows('events', [{ column: 'id', value: current.id }], { status: 'archived', archivedAt: timestamp, updatedAt: timestamp }).data[0];
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => !item.removedAt && same(item.eventId, current.id))) {
    updateRows('account_manager_assignments', [{ column: 'id', value: assignment.id }], { removedAt: timestamp, removalReason: text(payload.reason, 1000) || 'Archived' });
  }
  audit(actor, 'account_manager_admin.event.archive', `events/${updated.id}`, `Archived event ${updated.name || updated.eventName}.`);
  return safeAdminEvent(updated);
}

export async function retryAccountManagerAdminEventOneDrive(actor, eventId) {
  assertAdmin(actor, 'account_manager_admin.events.update');
  return provisionAdminEventOneDrive(actor, assertAdminEvent(eventId));
}

export function listAccountManagerAdminMedia(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.media.view_department');
  const { eventIds } = departmentScope();
  const payload = listAccountManagerMedia(actor, query, {
    publishedOnly: true,
    allowedEventIds: eventIds
  });
  return {
    ...payload,
    items: payload.items.map((item) => {
      const {
        allowPreview: _allowPreview,
        allowDownload: _allowDownload,
        previewUrl: _previewUrl,
        downloadUrl: _downloadUrl,
        ...metadata
      } = item;
      return metadata;
    })
  };
}

// Natural-language search over the same raw OneDrive-ingested media library
// Studio searches (public.media / public.media_embeddings), scoped to events
// this admin's department administers. This is deliberately a different pool
// than listAccountManagerAdminMedia (which only shows already-published
// package deliverables) — the department's full embedded photo library, not
// just what Studio has finished and sent back yet.
export async function searchAccountManagerAdminMediaSemantically(actor, input = {}) {
  assertAdmin(actor, 'account_manager_admin.media.view_department');
  const trimmedQuery = String(input.query ?? input.q ?? '').replace(/\s+/g, ' ').trim();
  if (!trimmedQuery) throw adminError('SEMANTIC_QUERY_REQUIRED', 'A semantic search query is required.', 400);
  if (trimmedQuery.length > 2_000) throw adminError('SEMANTIC_QUERY_TOO_LONG', 'Semantic search query is too long.', 400);

  const { eventIds } = departmentScope();
  const resultLimit = clampLimit(input.limit);
  const embedded = await embedText(trimmedQuery);
  const rows = eventIds.size ? await searchMediaByEmbeddingForEventScope({
    eventIds: Array.from(eventIds),
    embedding: embedded.embedding,
    embeddingSpace: embedded.embeddingSpace,
    limit: Math.min(100, resultLimit * Math.max(1, env.mediaSearch.candidateMultiplier)),
    location: cleanOptional(input.location),
    dateFrom: cleanDate(input.dateFrom),
    dateTo: cleanDate(input.dateTo),
    fileType: cleanOptional(input.fileType, 20),
    category: cleanOptional(input.category),
    mediaPhase: cleanOptional(input.mediaPhase),
    mediaGroup: cleanOptional(input.mediaGroup),
    mediaType: cleanOptional(input.mediaType),
    approvalStatus: cleanOptional(input.approvalStatus),
    designVersion: cleanOptional(input.designVersion),
    year: cleanIntegerFilter(input.year, { min: 1970, max: 2200, label: 'Year' }),
    month: cleanIntegerFilter(input.month, { min: 1, max: 12, label: 'Month' }),
  }) : [];

  const items = hybridRank(
    rows.map((row) => toResult(row, actor)),
    trimmedQuery,
    { vector: env.mediaSearch.vectorWeight, metadata: env.mediaSearch.metadataWeight },
  ).slice(0, resultLimit);

  console.log(JSON.stringify({
    event: 'account_manager_admin_semantic_media_search_completed',
    actorId: actor?.profileId || actor?.id,
    resultCount: items.length,
    scopedEventCount: eventIds.size,
    embeddingSpace: embedded.embeddingSpace,
  }));

  return {
    query: trimmedQuery,
    modelName: embedded.modelName,
    modelVersion: embedded.modelVersion,
    embeddingSpace: embedded.embeddingSpace,
    searchMode: 'hybrid_semantic_metadata_text_department_scoped',
    items,
    total: items.length,
  };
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

export function listAccountManagerAdminPhotographerTasks(actor, query = {}) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.view_all');
  const { userIds, eventIds } = departmentScope();
  return scopePaged(listAccountManagerPhotographerTasks(actor, { ...query, pageSize: Math.max(100, Number(query.pageSize || 0)) }), (item) => userIds.has(String(item.assignedBy ?? item.accountManagerId)) || eventIds.has(String(item.eventId)));
}

export async function getAccountManagerAdminPhotographerTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.view_all');
  if (!listAccountManagerAdminPhotographerTasks(actor, { pageSize: 100 }).items.some((item) => same(item.id, taskId))) throw adminError('PHOTOGRAPHER_TASK_NOT_FOUND', 'Photographer task not found.', 404);
  return getAccountManagerPhotographerTaskWithAi(actor, taskId);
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

export async function regenerateAccountManagerAdminPhotographerTaskLink(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  getAccountManagerAdminPhotographerTask(actor, taskId);
  return regenerateAccountManagerPhotographerTaskLink(actor, taskId);
}

export function revokeAccountManagerAdminPhotographerTaskLink(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  getAccountManagerAdminPhotographerTask(actor, taskId);
  return disableAccountManagerPhotographerTaskLink(actor, taskId);
}

export function reassignAccountManagerAdminPhotographerTask(actor, taskId, payload = {}) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  const current = getAccountManagerAdminPhotographerTask(actor, taskId);
  const assignee = listRows('users', { filters: [{ column: 'id', value: payload.accountManagerId }], single: true }).data;
  if (!assignee || assignee.disabled || !['account_manager', 'account_manager_admin'].includes(assignee.role) || assignee.department !== DEPARTMENT) {
    throw adminError('ACCOUNT_MANAGER_NOT_FOUND', 'An active Account Manager in this department is required.', 400);
  }
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: current.id }], {
    assignedBy: assignee.id,
    accountManagerId: assignee.id,
    updatedAt: nowIso()
  }).data[0];
  audit(actor, 'account_manager_admin.photographer_task.reassign', `photographer_tasks/${taskId}`, `Reassigned ${current.taskNumber} to ${assignee.name}.`);
  createNotification({
    userId: assignee.id,
    type: 'PHOTOGRAPHER_TASK_REASSIGNED',
    title: 'Photographer task reassigned',
    message: `${current.taskNumber} · ${current.eventName || current.title}`,
    resourceType: 'photographer_task',
    resourceId: current.id
  });
  return getAccountManagerAdminPhotographerTask(actor, updated.id);
}

export function retryAccountManagerAdminPhotographerTask(actor, taskId) {
  assertAdmin(actor, 'account_manager_admin.photographer_tasks.manage');
  const current = getAccountManagerAdminPhotographerTask(actor, taskId);
  const requestId = current.currentLink?.id || current.uploadRequests?.at(-1)?.id;
  if (!requestId) throw adminError('UPLOAD_REQUEST_NOT_FOUND', 'This task has no upload request to retry.', 409);
  return retryPhotographerUploadRequest(requestId, actor);
}

function managerName(userId) {
  return users().find((user) => same(user.id, userId))?.name || null;
}

function safeAdminClient(client, events = listRows('events').data) {
  return client && {
    id: client.id,
    clientCode: client.clientCode || client.code || String(client.id),
    name: client.name,
    companyName: client.companyName || client.company || client.name || '',
    industry: client.industry || '',
    primaryContactName: client.primaryContactName || client.primaryContact || '',
    primaryContactEmail: client.primaryContactEmail || client.contactEmail || '',
    primaryContactPhone: client.primaryContactPhone || client.contactPhone || '',
    secondaryContactName: client.secondaryContactName || '',
    secondaryContactEmail: client.secondaryContactEmail || '',
    secondaryContactPhone: client.secondaryContactPhone || '',
    website: client.website || '',
    country: client.country || '',
    city: client.city || '',
    address: client.address || '',
    notes: client.notes || '',
    status: code(client.status || 'active'),
    accountManagerUserId: client.accountManagerUserId || client.primaryAccountManagerId || client.defaultAccountManagerId || null,
    accountManagerName: managerName(client.accountManagerUserId || client.primaryAccountManagerId || client.defaultAccountManagerId),
    activeEvents: events.filter((event) => same(event.clientId, client.id) && !['completed', 'cancelled', 'archived'].includes(code(event.status))).length,
    createdBy: client.createdBy || null,
    createdAt: client.createdAt || client.created_at || null,
    updatedAt: client.updatedAt || client.updated_at || null,
    archivedAt: client.archivedAt || null,
  };
}

function clientName(clientId) {
  return listRows('clients').data.find((client) => same(client.id, clientId))?.name || null;
}

function safeAdminEvent(event) {
  return event && {
    id: event.id,
    eventCode: event.eventCode || event.code || String(event.id),
    name: event.eventName || event.name,
    clientId: event.clientId,
    clientName: clientName(event.clientId),
    type: event.type || event.eventType || '',
    venue: event.venue || event.location || '',
    location: event.location || event.venue || '',
    city: event.city || '',
    startDate: event.startDate || event.eventDate || event.date || null,
    startTime: event.startTime || '',
    endDate: event.endDate || null,
    endTime: event.endTime || '',
    submissionDate: event.submissionDate || '',
    description: event.description || '',
    expectedImageCount: Number(event.expectedImageCount || event.expectedNumberOfImages || 0),
    status: code(event.status || 'draft'),
    accountManagerUserId: event.accountManagerUserId || event.primaryAccountManagerId || event.accountManagerId || null,
    accountManagerName: managerName(event.accountManagerUserId || event.primaryAccountManagerId || event.accountManagerId),
    oneDriveFolderId: event.oneDriveFolderId || event.oneDriveItemId || '',
    oneDriveFolderUrl: event.oneDriveFolderUrl || event.oneDriveWebUrl || '',
    oneDriveStatus: code(event.oneDriveStatus || event.oneDriveFolderProvisionStatus || 'not_created'),
    oneDriveFolderPath: event.oneDriveFolderPath || '',
    oneDriveError: event.oneDriveFolderProvisionError || event.oneDriveError || '',
    notes: event.notes || '',
    createdBy: event.createdBy || null,
    createdAt: event.createdAt || event.created_at || null,
    updatedAt: event.updatedAt || event.updated_at || null,
    archivedAt: event.archivedAt || null,
  };
}

function nextCode(prefix, table, field) {
  const max = listRows(table).data.reduce((value, row) => {
    const match = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(String(row[field] || row.code || ''));
    return match ? Math.max(value, Number(match[1])) : value;
  }, 0);
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

function validateEmail(value, field) {
  const normalized = text(value, 254).toLowerCase();
  if (normalized && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw adminError('VALIDATION_FAILED', `${field} must be a valid email address.`);
  return normalized;
}

function validateDate(value, field, required = false) {
  const normalized = text(value, 20);
  if (!normalized && !required) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || Number.isNaN(Date.parse(`${normalized}T00:00:00Z`))) throw adminError('VALIDATION_FAILED', `${field} must use YYYY-MM-DD.`);
  return normalized;
}

function assertAdminClient(clientId) {
  const { clientIds } = departmentScope();
  const client = listRows('clients').data.find((item) => same(item.id, clientId));
  if (!client || !clientIds.has(String(client.id))) throw adminError('CLIENT_NOT_FOUND', 'Client not found.', 404);
  return client;
}

function assertAdminEvent(eventId) {
  const { eventIds } = departmentScope();
  const event = listRows('events').data.find((item) => same(item.id, eventId));
  if (!event || !eventIds.has(String(event.id))) throw adminError('EVENT_NOT_FOUND', 'Event not found.', 404);
  return event;
}

function buildAccountManagerAdminBrandOperations() {
  const { userIds, clientIds, eventIds } = departmentScope();
  const managerById = new Map(users().map((user) => [String(user.id), safeUser(user)]));
  const scopedClients = listRows('clients').data.filter((client) => clientIds.has(String(client.id)));
  const scopedEvents = listRows('events').data.filter((event) => eventIds.has(String(event.id)));
  const eventById = new Map(scopedEvents.map((event) => [String(event.id), event]));
  const tasks = departmentTasks();
  const studioRequests = listRows('studio_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.accountManagerId)));
  const packages = listRows('studio_pr_packages').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.accountManagerId ?? item.recipientUserId)));
  const photoUpdates = listRows('photo_update_requests').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.createdBy ?? item.requestedByUserId)));
  const feedback = listRows('package_feedback').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.authorId ?? item.accountManagerId)));
  const photographerTasks = listRows('photographer_tasks').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.assignedBy ?? item.accountManagerId)));
  const proposals = listRows('proposals').data.filter((item) => eventIds.has(String(item.eventId)) || userIds.has(String(item.ownerId ?? item.createdBy)));
  const uploads = listRows('photographer_upload_requests').data.filter((item) => eventIds.has(String(item.eventId ?? item.event_id)));

  const clientById = new Map(scopedClients.map((client) => [String(client.id), {
    id: client.id,
    name: client.name || client.clientName || `Client ${client.id}`,
    status: code(client.status || 'active'),
    ownerId: client.accountManagerUserId ?? client.primaryAccountManagerId ?? null,
    events: [],
    counts: { activeEvents: 0, activeTasks: 0, overdueTasks: 0, studioRequests: 0, packagesWaitingReview: 0, photoUpdates: 0, unresolvedFeedback: 0, photographerTasks: 0, failedUploads: 0, proposals: 0 },
    work: [],
    deadlines: [],
    updatedAt: client.updatedAt || client.updated_at || client.createdAt || client.created_at || null,
  }]));

  const ensureClient = (clientId, fallbackName = '') => {
    const key = String(clientId || '');
    if (clientById.has(key)) return clientById.get(key);
    if (!key) return null;
    const client = { id: clientId, name: fallbackName || `Client ${clientId}`, status: 'active', ownerId: null, events: [], counts: { activeEvents: 0, activeTasks: 0, overdueTasks: 0, studioRequests: 0, packagesWaitingReview: 0, photoUpdates: 0, unresolvedFeedback: 0, photographerTasks: 0, failedUploads: 0, proposals: 0 }, work: [], deadlines: [], updatedAt: null };
    clientById.set(key, client);
    return client;
  };
  const clientFor = (item) => {
    const event = eventById.get(String(item.eventId ?? item.event_id));
    return ensureClient(item.clientId ?? item.client_id ?? event?.clientId, item.clientName || event?.clientName);
  };
  const addWork = (client, type, item, href, dateField = 'deadline') => {
    if (!client) return;
    const deadline = item[dateField] || item.deadline || item.dueDate || item.reviewDeadline || item.uploadDeadline || null;
    client.work.push({ type, id: item.id, title: item.title || item.name || item.batchName || item.requestNumber || `${type} ${item.id}`, status: code(item.status || 'open'), priority: code(item.priority || 'normal'), deadline, overdue: isOverdue(item, dateField), href });
    if (deadline && Number.isFinite(Date.parse(deadline))) client.deadlines.push(deadline);
    client.updatedAt = [client.updatedAt, item.updatedAt, item.updated_at, item.createdAt, item.created_at].filter(Boolean).sort().at(-1) || client.updatedAt;
  };

  for (const event of scopedEvents) {
    const client = ensureClient(event.clientId, event.clientName);
    if (!client) continue;
    const active = !['completed', 'cancelled', 'archived'].includes(code(event.status || 'active'));
    client.events.push({ id: event.id, name: event.name || event.eventName || `Event ${event.id}`, date: event.date || event.eventDate || null, status: code(event.status || 'active'), href: `/account-manager-admin/events/${event.id}` });
    if (active) client.counts.activeEvents += 1;
    client.ownerId = client.ownerId ?? event.accountManagerUserId ?? event.primaryAccountManagerId ?? null;
  }
  for (const task of tasks) {
    const client = clientFor(task);
    if (!client) continue;
    if (ACTIVE_TASK_STATUSES.has(code(task.status))) client.counts.activeTasks += 1;
    if (isOverdue(task)) client.counts.overdueTasks += 1;
    addWork(client, 'task', task, `/account-manager-admin/tasks/${task.id}`, 'dueDate');
  }
  for (const item of studioRequests) { const client = clientFor(item); if (client && !['completed', 'cancelled', 'archived'].includes(code(item.status))) client.counts.studioRequests += 1; addWork(client, 'studioRequest', item, `/account-manager-admin/studio-requests/${item.id}`); }
  for (const item of packages) { const client = clientFor(item); if (client && ['published', 'published_to_account_manager', 'waiting_for_review', 'viewed_by_account_manager'].includes(code(item.status))) client.counts.packagesWaitingReview += 1; addWork(client, 'package', item, `/account-manager-admin/packages/${item.id}`, 'reviewDeadline'); }
  for (const item of photoUpdates) { const client = clientFor(item); if (client && !['approved', 'cancelled', 'archived'].includes(code(item.status))) client.counts.photoUpdates += 1; addWork(client, 'photoUpdate', item, `/account-manager-admin/photo-updates/${item.id}`); }
  for (const item of feedback) { const client = clientFor(item); if (client && !['resolved', 'cancelled'].includes(code(item.status))) client.counts.unresolvedFeedback += 1; }
  for (const item of photographerTasks) { const client = clientFor(item); if (client && !['completed', 'cancelled', 'archived'].includes(code(item.status))) client.counts.photographerTasks += 1; addWork(client, 'photographerTask', item, `/account-manager-admin/photographer-tasks/${item.id}`, 'uploadDeadline'); }
  for (const item of uploads) { const client = clientFor(item); if (client && (code(item.status).includes('fail') || Number(item.failedFiles || 0) > 0)) client.counts.failedUploads += 1; addWork(client, 'upload', item, `/account-manager-admin/uploads?batch=${item.id}`); }
  for (const item of proposals) { const client = clientFor(item); if (client && !['approved', 'rejected', 'archived'].includes(code(item.status))) client.counts.proposals += 1; addWork(client, 'proposal', item, `/account-manager-admin/proposals/${item.id}`); }

  return [...clientById.values()].map((client) => {
    const openWork = client.work.filter((item) => !['completed', 'approved', 'delivered', 'cancelled', 'archived', 'resolved', 'rejected'].includes(item.status));
    const owner = managerById.get(String(client.ownerId));
    const nextDeadline = client.deadlines.filter((deadline) => Date.parse(deadline) >= Date.now()).sort()[0] || client.deadlines.sort()[0] || null;
    const riskScore = (client.counts.overdueTasks * 4) + (client.counts.failedUploads * 4) + (openWork.filter((item) => item.priority === 'urgent').length * 3) + (client.counts.unresolvedFeedback * 2) + client.counts.studioRequests + client.counts.photoUpdates;
    return {
      id: client.id,
      name: client.name,
      status: client.status,
      owner: owner ? { id: owner.id, name: owner.name, initials: owner.initials, availability: owner.availability } : null,
      activeEvents: client.counts.activeEvents,
      openWorkCount: openWork.length,
      riskLevel: riskScore >= 8 ? 'critical' : riskScore >= 4 ? 'watch' : openWork.length ? 'active' : 'calm',
      nextDeadline,
      counts: client.counts,
      currentEvents: client.events.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 3),
      currentWork: openWork.sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.deadline || '9999').localeCompare(String(b.deadline || '9999'))).slice(0, 5),
      updatedAt: client.updatedAt,
      href: `/account-manager-admin/clients/${client.id}`,
    };
  }).sort((a, b) => ({ critical: 4, watch: 3, active: 2, calm: 1 }[b.riskLevel] || 0) - ({ critical: 4, watch: 3, active: 2, calm: 1 }[a.riskLevel] || 0) || b.openWorkCount - a.openWorkCount || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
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
  return { summary: reports.summary, navigation, teamWorkload: workloads, brandOperations: buildAccountManagerAdminBrandOperations(), attention, announcements: listRows('account_manager_announcements').data.filter((item) => item.status === 'published').slice(-5), recentActivity: getAccountManagerAdminActivity(actor, { pageSize: 10 }).items };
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
