import { deleteRows, insertRows, listRows, updateRows } from './dataStore.service.js';
import { getDatabasePool } from '../db/client.js';
import { findProductionTaskById, updateProductionTask } from './productionTaskWorkflow.service.js';
import { createNotification } from './notification.service.js';
import { dispatchTaskAssignmentNotification, dispatchTaskUnassignedNotification } from './notificationDispatch.service.js';
import {
  isAccountManagerSharedTicket,
  mirrorStudioTicketMessageToAccountManager,
  studioTicketMessageVisibility,
  syncStudioRequestStatusFromTicket
} from './studioRequestTicketBridge.service.js';

const TASK_STATUSES = new Set([
  'pending',
  'assigned',
  'in_progress',
  'ready_for_review',
  'changes_requested',
  'approved',
  'completed',
  'cancelled'
]);

const VERSION_STATUSES = new Set([
  'draft',
  'in_progress',
  'ready_for_review',
  'changes_requested',
  'approved',
  'rejected'
]);

const TICKET_CATEGORIES = new Set([
  'Pricing',
  'Design',
  'Proposal',
  'Media Upload',
  'Media Editing',
  'Metadata',
  'PR Preparation',
  'Revision Request',
  'OneDrive Issue',
  'Technical Problem',
  'Missing Files',
  'Quality Issue',
  'Approval Request',
  'Internal Request',
  'Other'
]);

const TICKET_PRIORITIES = new Set(['Low', 'Normal', 'High', 'Urgent']);
const TICKET_STATUSES = new Set([
  'Open',
  'Assigned',
  'In Progress',
  'Waiting for Employee',
  'Waiting for Manager',
  'Waiting for Account Manager',
  'Blocked',
  'Resolved',
  'Closed',
  'Reopened',
  'Cancelled'
]);

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function hasStoredDeliveryFile(taskId) {
  return listRows('studio_media_files').data.some((file) => (
    String(file.taskId) === String(taskId)
    && Boolean(String(file.fileName || '').trim())
    && Boolean(file.oneDriveItemId || (!getDatabasePool() && (file.fileUrl || file.url)))
  ));
}

function requireStoredDeliveryFile(taskId) {
  if (hasStoredDeliveryFile(taskId)) return;
  const error = createError('Attach at least one completed file before submitting this task for review.', 409);
  error.code = 'TASK_SUBMISSION_FILES_REQUIRED';
  throw error;
}

function nowIso() {
  return new Date().toISOString();
}

function getStartOfDay(date = new Date()) {
  const clone = new Date(date);
  clone.setHours(0, 0, 0, 0);
  return clone;
}

function getStartOfWeek(date = new Date()) {
  const clone = getStartOfDay(date);
  const day = clone.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  clone.setDate(clone.getDate() + diff);
  return clone;
}

function toNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getElapsedSeconds(startedAt, endedAt = nowIso()) {
  if (!startedAt) return 0;
  const diff = Math.floor((new Date(endedAt).getTime() - new Date(startedAt).getTime()) / 1000);
  return Math.max(diff, 0);
}

function getUserLabel(userId) {
  const user = listRows('users', { filters: [{ column: 'id', value: userId }], single: true }).data;
  return user?.name || user?.email || (userId ? `User ${userId}` : 'Unassigned');
}

function isActiveEmployee(user) {
  return Boolean(user && !user.disabled && user.department && user.role !== 'super_admin');
}

function getStudioAnnouncementRecipients(announcement) {
  const users = listRows('users').data.filter(isActiveEmployee);
  const audienceType = String(announcement.audienceType || 'all_employees');

  if (audienceType === 'selected_users') {
    const ids = new Set((announcement.audienceUserIds || []).map(String));
    return users.filter((user) => ids.has(String(user.id)));
  }

  if (audienceType === 'department') {
    const department = String(announcement.department || '').trim();
    return users.filter((user) => String(user.department || '') === department);
  }

  return users;
}

function notifyStudioAnnouncementRecipients(announcement) {
  const recipients = getStudioAnnouncementRecipients(announcement);
  const priority = announcement.priority === 'urgent'
    ? 'URGENT'
    : announcement.priority === 'important'
      ? 'IMPORTANT'
      : 'NORMAL';

  recipients.forEach((recipient) => {
    if (!listRows('studio_announcement_recipients').data.some((item) => (
      String(item.announcementId) === String(announcement.id)
      && String(item.userId) === String(recipient.id)
    ))) {
      insertRows('studio_announcement_recipients', {
        announcementId: announcement.id,
        userId: recipient.id,
        createdAt: nowIso()
      });
    }

    createNotification({
      userId: recipient.id,
      type: 'ADMIN_ANNOUNCEMENT',
      translationKey: 'notifications.adminAnnouncement',
      translationParamsJson: { title: announcement.title },
      resourceType: 'announcement',
      resourceId: announcement.id,
      priority,
      eventKey: `studio-announcement:${announcement.id}:${recipient.id}`
    });
  });

  return recipients;
}

function isDoneStatus(status) {
  return ['completed', 'approved'].includes(status);
}

function isOpenTaskStatus(status) {
  return ['pending', 'assigned', 'open'].includes(status);
}

function isOverdueTask(task, today = getStartOfDay()) {
  if (!task?.deadline || ['completed', 'approved', 'cancelled'].includes(task.status)) return false;
  return new Date(task.deadline) < today;
}

function getDeadlineState(task, today = getStartOfDay()) {
  if (!task?.deadline) return 'no_deadline';
  const deadlineDate = getStartOfDay(new Date(task.deadline));

  if (task.completedAt) {
    return new Date(task.completedAt) <= deadlineDate ? 'finished_before_deadline' : 'finished_after_deadline';
  }

  if (deadlineDate < today) return 'overdue_open';
  return 'within_deadline';
}

function toPercent(value) {
  return Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
}

async function getStudioTask(taskId) {
  if (getDatabasePool()) {
    const task = await findProductionTaskById(taskId);
    if (task) {
      if (task.department !== 'studio') throw createError('Studio task not found.', 404);
      return task;
    }
  }
  const task = listRows('tasks', { filters: [{ column: 'id', value: taskId }], single: true }).data;
  if (!task || task.department !== 'studio') throw createError('Studio task not found.', 404);
  return task;
}

function canAccessStudioTask(task, actor) {
  if (!task || !actor) return false;
  if (['super_admin', 'manager', 'studio_admin'].includes(actor.role)) return true;
  return Number(task.assignedTo || task.assigneeUserId) === Number(actor.id) || task.assigneeRole === actor.role;
}

function normalizeTicketLabel(value, allowedValues, fallback) {
  const normalized = String(value || fallback).trim();
  const match = [...allowedValues].find((allowed) => allowed.toLowerCase() === normalized.toLowerCase());
  return match || fallback;
}

function getTicketById(ticketId) {
  const ticket = listRows('studio_tickets', { filters: [{ column: 'id', value: ticketId }], single: true }).data;
  if (!ticket) throw createError('Ticket not found.', 404);
  return ticket;
}

function canAccessTicket(ticket, actor) {
  if (!ticket || !actor) return false;
  if (['super_admin', 'studio_admin'].includes(actor.role)) return true;
  if (['account_manager', 'account_manager_admin'].includes(actor.role)) return false;

  const participantIds = new Set((ticket.participants || []).map((id) => Number(id)));
  if (Number(ticket.createdByUserId) === Number(actor.id)) return true;
  if (Number(ticket.assignedEmployeeId) === Number(actor.id)) return true;
  if (participantIds.has(Number(actor.id))) return true;

  return false;
}

function assertTicketAccess(ticket, actor) {
  if (!canAccessTicket(ticket, actor)) {
    throw createError('You do not have permission to access this ticket.', 403);
  }
}

function enrichTicket(ticket, actor) {
  const messages = listRows('studio_ticket_messages').data
    .filter((message) => String(message.ticketId) === String(ticket.id))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((message) => ({
      ...message,
      senderName: getUserLabel(message.senderUserId),
      isMine: Number(message.senderUserId) === Number(actor?.id || 0),
      read: (message.readBy || []).some((id) => Number(id) === Number(actor?.id || 0))
    }));

  return {
    ...ticket,
    createdByName: getUserLabel(ticket.createdByUserId),
    accountManagerName: getUserLabel(ticket.requestedByAccountManagerId || ticket.createdByUserId),
    assignedEmployeeName: getUserLabel(ticket.assignedEmployeeId),
    participantNames: (ticket.participants || []).map(getUserLabel),
    messages,
    messageCount: messages.length,
    latestMessageAt: messages.at(-1)?.createdAt || ticket.updatedAt || ticket.createdAt
  };
}

function createTicketSystemMessage(ticketId, actor, body) {
  return insertRows('studio_ticket_messages', {
    ticketId,
    senderUserId: actor.id,
    body,
    messageType: 'system',
    visibility: studioTicketMessageVisibility.internal,
    attachments: [],
    replyToMessageId: null,
    editedAt: null,
    readBy: [actor.id],
    createdAt: nowIso()
  }).data[0];
}

function assertStudioTaskAccess(task, actor) {
  if (!canAccessStudioTask(task, actor)) {
    throw createError('You do not have permission to access this studio task.', 403);
  }
}

function normalizeTaskPayload(payload, actor, current = {}) {
  const timestamp = nowIso();
  const status = payload.status || current.status || 'assigned';
  if (!TASK_STATUSES.has(status)) throw createError('Invalid task status.');

  return {
    title: String(payload.title ?? current.title ?? 'Untitled studio task').trim(),
    description: String(payload.description ?? current.description ?? '').trim(),
    eventName: String(payload.eventName ?? current.eventName ?? '').trim(),
    eventId: payload.eventId ?? current.eventId ?? null,
    eventLocation: String(payload.eventLocation ?? current.eventLocation ?? '').trim(),
    clientName: String(payload.clientName ?? current.clientName ?? '').trim(),
    assignedTo: Number(payload.assignedTo ?? current.assignedTo ?? payload.assigneeUserId ?? current.assigneeUserId ?? 0) || null,
    assignedBy: current.assignedBy || actor.id,
    priority: payload.priority || current.priority || 'medium',
    deadline: payload.deadline || current.deadline || payload.dueDate || current.dueDate || '',
    status,
    progressPercentage: Number(payload.progressPercentage ?? current.progressPercentage ?? 0),
    currentVersionId: payload.currentVersionId ?? current.currentVersionId ?? null,
    finalVersionId: payload.finalVersionId ?? current.finalVersionId ?? null,
    notes: String(payload.notes ?? current.notes ?? '').trim(),
    brief: String(payload.brief ?? current.brief ?? '').trim(),
    requiredOutputType: payload.requiredOutputType || current.requiredOutputType || 'photos',
    referenceFiles: Array.isArray(payload.referenceFiles) ? payload.referenceFiles : current.referenceFiles || [],
    requiredCategoryIds: Array.isArray(payload.requiredCategoryIds) ? [...new Set(payload.requiredCategoryIds.map(String))] : current.requiredCategoryIds || [],
    taskCategoryMode: payload.taskCategoryMode || current.taskCategoryMode || 'single_category',
    sourceRequestId: payload.sourceRequestId ?? current.sourceRequestId ?? null,
    startedAt: payload.startedAt ?? current.startedAt ?? null,
    completedAt: payload.completedAt ?? current.completedAt ?? null,
    timerStartedAt: payload.timerStartedAt ?? current.timerStartedAt ?? null,
    trackedSeconds: toNumber(payload.trackedSeconds ?? current.trackedSeconds ?? 0),
    department: 'studio',
    assigneeRole: 'studio',
    assigneeUserId: Number(payload.assignedTo ?? current.assignedTo ?? payload.assigneeUserId ?? current.assigneeUserId ?? 0) || null,
    dueDate: payload.deadline || current.deadline || payload.dueDate || current.dueDate || '',
    updatedAt: timestamp
  };
}

function enrichTask(task) {
  const versions = listRows('studio_task_versions').data
    .filter((version) => String(version.taskId) === String(task.id))
    .sort((a, b) => Number(a.versionNumber) - Number(b.versionNumber));
  const mediaFiles = listRows('studio_media_files').data
    .filter((file) => String(file.taskId) === String(task.id));
  const logs = listRows('studio_activity_logs').data
    .filter((log) => String(log.taskId) === String(task.id))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const currentVersion = versions.find((version) => String(version.id) === String(task.currentVersionId))
    || versions.find((version) => version.isLatest)
    || versions.at(-1)
    || null;
  const finalVersion = versions.find((version) => String(version.id) === String(task.finalVersionId)) || null;
  const trackedSeconds = toNumber(task.trackedSeconds || 0) + getElapsedSeconds(task.timerStartedAt);

  return {
    ...task,
    assignedEmployee: task.assignedEmployee || task.assignedEmployeeName || getUserLabel(task.assignedTo || task.assigneeUserId),
    assignedByName: task.assignedByName || getUserLabel(task.assignedBy || task.createdByUserId),
    currentVersion,
    finalVersion,
    currentVersionLabel: currentVersion?.versionLabel || task.currentVersionLabel || 'No versions yet',
    versions,
    mediaFiles,
    activityLogs: logs,
    trackedSeconds,
    isTimerRunning: Boolean(task.timerStartedAt),
    latestUpdate: task.updatedAt || task.updated_at || task.createdAt || task.created_at
  };
}

function summarizeFile(file) {
  if (!file || typeof file !== 'object') return file;
  const { fileUrl, url, dataUrl, previewUrl, ...metadata } = file;
  return metadata;
}

function summarizeTaskForList(task) {
  return {
    ...task,
    referenceFiles: (task.referenceFiles || []).map(summarizeFile),
    mediaFiles: (task.mediaFiles || []).map(summarizeFile)
  };
}

export function listStudioEmployees() {
  return listRows('users').data
    .filter((user) => user.department === 'studio' && ['studio', 'studio_admin'].includes(user.role) && !user.disabled)
    .map(({ password, passwordHash, ...user }) => user);
}

export function getStudioTeamOverview() {
  const employees = listStudioEmployees();
  const tasks = listStudioAdminTasks();
  const logs = listStudioActivityLogs();

  const roster = employees.map((employee) => {
    const employeeTasks = tasks.filter((task) => Number(task.assignedTo || task.assigneeUserId) === Number(employee.id));
    const activeTasks = employeeTasks.filter((task) => ['assigned', 'pending', 'in_progress', 'ready_for_review', 'changes_requested'].includes(task.status));
    const completedTasks = employeeTasks.filter((task) => isDoneStatus(task.status));
    const trackedSeconds = employeeTasks.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0);
    const latestActivity = logs
      .filter((log) => Number(log.userId) === Number(employee.id))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];

    return {
      ...employee,
      totalTasks: employeeTasks.length,
      activeTasks: activeTasks.length,
      completedTasks: completedTasks.length,
      trackedSeconds,
      latestActivity: latestActivity?.createdAt || null,
      latestAction: latestActivity?.action || '',
      focus: employeeTasks[0]?.title || ''
    };
  });

  return {
    employees: roster,
    summary: {
      totalMembers: roster.length,
      activeAssignments: roster.reduce((sum, employee) => sum + employee.activeTasks, 0),
      completedAssignments: roster.reduce((sum, employee) => sum + employee.completedTasks, 0),
      trackedSeconds: roster.reduce((sum, employee) => sum + employee.trackedSeconds, 0)
    }
  };
}

export function listStudioTickets(actor) {
  return listRows('studio_tickets').data
    .filter((ticket) => canAccessTicket(ticket, actor))
    .map((ticket) => enrichTicket(ticket, actor))
    .sort((a, b) => String(b.latestMessageAt).localeCompare(String(a.latestMessageAt)));
}

// Incoming Account Manager requests reach Studio as a `studio_requests` row
// bridged to a `studio_tickets` row (see studioRequestTicketBridge.service.js),
// which stamps the ticket with the originating eventId directly. Some legacy
// tickets predate that stamp, so fall back to joining through the linked
// studio_requests row's eventId for those.
export function listStudioTicketsForEvent(eventId, actor) {
  const bridgedRequestIds = new Set(
    listRows('studio_requests', { filters: [{ column: 'eventId', value: eventId }] }).data
      .map((request) => String(request.id))
  );

  return listRows('studio_tickets').data
    .filter((ticket) => (
      String(ticket.eventId || '') === String(eventId)
      || bridgedRequestIds.has(String(ticket.accountManagerRequestId || ''))
    ))
    .filter((ticket) => canAccessTicket(ticket, actor))
    .map((ticket) => enrichTicket(ticket, actor))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function createStudioTicket(payload, actor) {
  const timestamp = nowIso();
  const participantIds = [
    actor.id,
    Number(payload.assignedEmployeeId || 0) || null,
    ...(Array.isArray(payload.participants) ? payload.participants : [])
  ]
    .map((id) => Number(id))
    .filter(Boolean);

  const nextNumber = 1001 + listRows('studio_tickets').data.length;
  const ticketId = `ticket-${Date.now()}`;
  const ticket = insertRows('studio_tickets', {
    id: ticketId,
    ticketNumber: payload.ticketNumber || `ST-${nextNumber}`,
    title: String(payload.title || 'Internal work request').trim(),
    description: String(payload.description || '').trim(),
    category: normalizeTicketLabel(payload.category, TICKET_CATEGORIES, 'Internal Request'),
    priority: normalizeTicketLabel(payload.priority, TICKET_PRIORITIES, 'Normal'),
    status: normalizeTicketLabel(payload.status, TICKET_STATUSES, 'Open'),
    createdByUserId: actor.id,
    assignedEmployeeId: Number(payload.assignedEmployeeId || 0) || null,
    assignedTeam: String(payload.assignedTeam || 'Studio').trim(),
    participants: [...new Set(participantIds)],
    relatedResourceType: String(payload.relatedResourceType || 'General internal work request').trim(),
    relatedResourceId: String(payload.relatedResourceId || '').trim(),
    sharedWithAccountManager: Boolean(payload.sharedWithAccountManager),
    dueDate: payload.dueDate || '',
    createdAt: timestamp,
    updatedAt: timestamp,
    resolvedAt: null,
    closedAt: null
  }).data[0];

  createTicketSystemMessage(ticket.id, actor, `${getUserLabel(actor.id)} created this ticket.`);
  return enrichTicket(ticket, actor);
}

export function createStudioTicketMessage(ticketId, payload, actor) {
  const ticket = getTicketById(ticketId);
  assertTicketAccess(ticket, actor);

  const body = String(payload.body || '').trim();
  if (!body) throw createError('Message body is required.');

  const visibility = payload.visibility === studioTicketMessageVisibility.sharedWithAccountManager
    ? studioTicketMessageVisibility.sharedWithAccountManager
    : studioTicketMessageVisibility.internal;
  if (visibility === studioTicketMessageVisibility.sharedWithAccountManager && !isAccountManagerSharedTicket(ticket)) {
    const error = createError('This ticket is not linked to an Account Manager Studio request.', 409);
    error.code = 'TICKET_NOT_SHARED_WITH_ACCOUNT_MANAGER';
    throw error;
  }
  if (payload.replyToMessageId) {
    const reply = listRows('studio_ticket_messages', { filters: [{ column: 'id', value: payload.replyToMessageId }], single: true }).data;
    if (!reply || String(reply.ticketId) !== String(ticket.id)) throw createError('Reply message not found.', 404);
  }

  const message = insertRows('studio_ticket_messages', {
    ticketId: ticket.id,
    senderUserId: actor.id,
    body,
    messageType: 'employee',
    visibility,
    attachments: Array.isArray(payload.attachments) ? payload.attachments : [],
    replyToMessageId: payload.replyToMessageId || null,
    editedAt: null,
    readBy: [actor.id],
    createdAt: nowIso()
  }).data[0];

  if (visibility === studioTicketMessageVisibility.sharedWithAccountManager) {
    mirrorStudioTicketMessageToAccountManager(ticket, message, payload, actor);
  }

  [...new Set([ticket.createdByUserId, ticket.assignedEmployeeId, ...(ticket.participants || [])].filter(Boolean))]
    .filter((userId) => Number(userId) !== Number(actor.id))
    .filter((userId) => {
      const user = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
      return !['account_manager', 'account_manager_admin'].includes(user?.role);
    })
    .forEach((userId) => createNotification({ userId, type: 'NEW_TASK_MESSAGE', translationKey: 'notifications.newTaskMessage', translationParamsJson: { taskNumber: ticket.ticketNumber || ticket.id }, resourceType: 'ticket', resourceId: ticket.id, priority: 'NORMAL', eventKey: `ticket-message:${ticket.id}:${Date.now()}:${userId}` }));
  updateRows('studio_tickets', [{ column: 'id', value: ticket.id }], { updatedAt: nowIso() });
  return enrichTicket(getTicketById(ticket.id), actor);
}

export function updateStudioTicket(ticketId, payload, actor) {
  const current = getTicketById(ticketId);
  assertTicketAccess(current, actor);

  if (current.accountManagerRequestId && (
    (payload.status && payload.status !== current.status)
    || (payload.assignedEmployeeId !== undefined && Number(payload.assignedEmployeeId || 0) !== Number(current.assignedEmployeeId || 0))
  )) {
    const error = createError('Use the linked Studio Request controls to change assignment or lifecycle status.', 409);
    error.code = 'LINKED_REQUEST_CONTROL_REQUIRED';
    throw error;
  }

  const patch = {};
  const systemMessages = [];

  if (payload.status && payload.status !== current.status) {
    patch.status = normalizeTicketLabel(payload.status, TICKET_STATUSES, current.status);
    if (patch.status === 'Resolved') patch.resolvedAt = nowIso();
    if (patch.status === 'Closed') patch.closedAt = nowIso();
    systemMessages.push(`${getUserLabel(actor.id)} changed status to ${patch.status}.`);
  }

  if (payload.priority && payload.priority !== current.priority) {
    patch.priority = normalizeTicketLabel(payload.priority, TICKET_PRIORITIES, current.priority);
    systemMessages.push(`${getUserLabel(actor.id)} changed priority to ${patch.priority}.`);
  }

  if (payload.assignedEmployeeId !== undefined && Number(payload.assignedEmployeeId || 0) !== Number(current.assignedEmployeeId || 0)) {
    const assignedEmployeeId = Number(payload.assignedEmployeeId || 0) || null;
    const assignedEmployee = assignedEmployeeId
      ? listRows('users', { filters: [{ column: 'id', value: assignedEmployeeId }], single: true }).data
      : null;
    if (assignedEmployeeId && (!assignedEmployee || assignedEmployee.disabled || assignedEmployee.department !== 'studio' || !['studio', 'studio_admin'].includes(assignedEmployee.role))) {
      throw createError('Requests can only be assigned to an active Studio team member.', 400);
    }
    if (actor.role !== 'studio_admin' && assignedEmployeeId !== Number(actor.id)) {
      throw createError('Only a Studio Manager can assign a request to another team member.', 403);
    }
    patch.assignedEmployeeId = assignedEmployeeId;
    patch.participants = [...new Set([...(current.participants || []), patch.assignedEmployeeId].filter(Boolean))];
    systemMessages.push(`${getUserLabel(actor.id)} assigned this ticket to ${getUserLabel(patch.assignedEmployeeId)}.`);
  }

  if (payload.dueDate !== undefined && payload.dueDate !== current.dueDate) {
    patch.dueDate = payload.dueDate || '';
    systemMessages.push(`${getUserLabel(actor.id)} changed the due date.`);
  }

  if (!Object.keys(patch).length) return enrichTicket(current, actor);

  patch.updatedAt = nowIso();
  const updated = updateRows('studio_tickets', [{ column: 'id', value: current.id }], patch).data[0];
  systemMessages.forEach((message) => createTicketSystemMessage(current.id, actor, message));
  if (patch.assignedEmployeeId && Number(patch.assignedEmployeeId) !== Number(actor.id)) {
    createNotification({
      userId: patch.assignedEmployeeId,
      type: 'TASK_ASSIGNED',
      translationKey: 'notifications.taskAssigned',
      translationParamsJson: { taskNumber: current.ticketNumber || current.id, eventName: current.title || '' },
      resourceType: 'ticket',
      resourceId: current.id,
      priority: current.priority === 'Urgent' ? 'URGENT' : 'IMPORTANT',
      eventKey: `ticket-assigned:${current.id}:${patch.assignedEmployeeId}`
    });
  }
  if (patch.status) syncStudioRequestStatusFromTicket(updated, actor);
  return enrichTicket(updated, actor);
}

export function createStudioActivityLog(taskId, actor, action, description) {
  return insertRows('studio_activity_logs', {
    taskId,
    userId: actor.id,
    action,
    description,
    createdAt: nowIso()
  }).data[0];
}

export function listStudioAdminTasks() {
  return listRows('tasks').data
    .filter((task) => task.department === 'studio')
    .map(enrichTask)
    .map(summarizeTaskForList)
    .sort((a, b) => String(b.createdAt || b.created_at).localeCompare(String(a.createdAt || a.created_at)));
}

export async function getStudioAdminTask(taskId) {
  return enrichTask(await getStudioTask(taskId));
}

export function createStudioAdminTask(payload, actor) {
  const event = listRows('events', { filters: [{ column: 'id', value: payload.eventId }], single: true }).data;
  if (!event) throw createError('Select a valid Studio event.');
  const employee = listRows('users', { filters: [{ column: 'id', value: Number(payload.assignedTo) }], single: true }).data;
  if (!employee || employee.department !== 'studio' || employee.role !== 'studio' || employee.disabled) throw createError('Select an active Studio Employee.');
  const requiredCategoryIds = Array.isArray(payload.requiredCategoryIds) ? [...new Set(payload.requiredCategoryIds.map(String))] : [];
  if (!requiredCategoryIds.length) throw createError('Select at least one required image category.');
  const timestamp = nowIso();
  const task = insertRows('tasks', {
    ...normalizeTaskPayload({
      ...payload,
      eventName: event.eventName || event.name,
      eventLocation: event.location,
      clientName: event.clientName || payload.clientName,
      requiredCategoryIds,
      taskCategoryMode: requiredCategoryIds.length === 1 ? 'single_category' : 'multiple_categories',
      status: 'assigned',
      progressPercentage: 0
    }, actor),
    trackedSeconds: 0,
    timerStartedAt: null,
    startedAt: null,
    completedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];

  requiredCategoryIds.forEach((categoryId) => insertRows('studio_task_categories', {
    taskId: task.id,
    categoryId,
    isRequired: true,
    assignedEmployeeId: employee.id,
    createdAt: timestamp
  }));

  void dispatchTaskAssignmentNotification({ task, assignee: employee, actor, mode: 'assigned', event });

  createStudioActivityLog(task.id, actor, 'Task assigned', `Task assigned to ${getUserLabel(task.assignedTo)}.`);
  return enrichTask(task);
}

export async function updateStudioAdminTask(taskId, payload, actor) {
  const current = await getStudioTask(taskId);
  const patch = normalizeTaskPayload(payload, actor, current);
  const nextStatus = payload.status || current.status;
  const timestamp = nowIso();
  let action = 'Task updated';
  let description = `Task "${current.title}" was updated.`;

  if (nextStatus === 'completed') {
    patch.status = 'completed';
    patch.completedAt = current.completedAt || timestamp;
    patch.timerStartedAt = null;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    patch.progressPercentage = 100;
    description = `${current.title} was marked complete.`;
    action = 'Task completed';
  } else if (nextStatus === 'ready_for_review') {
    requireStoredDeliveryFile(current.id);
    patch.status = 'ready_for_review';
    patch.timerStartedAt = null;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    patch.progressPercentage = Math.max(toNumber(current.progressPercentage || 0), 85);
    description = `${current.title} was submitted for review.`;
    action = 'Task submitted';
  } else if (nextStatus === 'in_progress') {
    patch.status = 'in_progress';
    patch.startedAt = current.startedAt || timestamp;
    patch.completedAt = null;
    patch.timerStartedAt = current.timerStartedAt || timestamp;
    patch.progressPercentage = Math.max(toNumber(current.progressPercentage || 0), 15);
    description = `${current.title} is now in progress.`;
    action = current.timerStartedAt ? 'Task resumed' : 'Task started';
  } else if (['assigned', 'pending', 'open', 'changes_requested', 'approved', 'cancelled'].includes(nextStatus)) {
    if (current.timerStartedAt) {
      patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    }
    patch.timerStartedAt = null;

    if (['assigned', 'pending', 'open', 'changes_requested'].includes(nextStatus)) {
      patch.completedAt = null;
    }
  }

  patch.updatedAt = timestamp;
  const task = updateRows('tasks', [{ column: 'id', value: taskId }], patch).data[0];
  createStudioActivityLog(task.id, actor, action, description);
  return enrichTask(task);
}

export async function reassignStudioAdminTask(taskId, payload, actor) {
  const current = await getStudioTask(taskId);
  const nextAssignedTo = Number(payload.assignedTo ?? payload.assigneeUserId ?? 0);
  if (!nextAssignedTo) throw createError('New studio employee is required.');
  const employee = listRows('users', { filters: [{ column: 'id', value: nextAssignedTo }], single: true }).data;
  if (!employee || employee.department !== 'studio' || employee.role !== 'studio' || employee.disabled) throw createError('Select an active Studio Employee.');

  const previousAssignedTo = current.assignedTo || current.assigneeUserId;
  // A double-submitted reassignment (double-click) resolves to the same
  // employee already holding the task — skip re-notifying entirely rather
  // than relying on a timestamp-based idempotency key, since a fresh
  // updatedAt on every call would otherwise defeat event-key dedup (§12/§13).
  const assigneeUnchanged = Number(previousAssignedTo) === nextAssignedTo;
  const previousEmployee = previousAssignedTo && !assigneeUnchanged
    ? listRows('users', { filters: [{ column: 'id', value: Number(previousAssignedTo) }], single: true }).data
    : null;
  const oldName = getUserLabel(previousAssignedTo);
  const nextName = getUserLabel(nextAssignedTo);
  const task = updateRows('tasks', [{ column: 'id', value: taskId }], {
    assignedTo: nextAssignedTo,
    assigneeUserId: nextAssignedTo,
    reassignmentReason: payload.reason || '',
    timerStartedAt: null,
    updatedAt: nowIso()
  }).data[0];

  createStudioActivityLog(
    task.id,
    actor,
    'Task reassigned',
    `Task reassigned from ${oldName} to ${nextName}${payload.reason ? `: ${payload.reason}` : '.'}`
  );
  if (!assigneeUnchanged) {
    void dispatchTaskAssignmentNotification({ task, assignee: employee, actor, mode: 'reassigned' });
    if (previousEmployee) void dispatchTaskUnassignedNotification({ task, previousAssignee: previousEmployee, actor });
  }

  return enrichTask(task);
}

export async function deleteStudioAdminTask(taskId, actor) {
  const current = await getStudioTask(taskId);
  const submissions = listRows('work_submissions').data
    .filter((submission) => String(submission.taskId) === String(current.id));

  for (const submission of submissions) {
    deleteRows('work_submission_files', [{ column: 'submissionId', value: submission.id }]);
    deleteRows('work_submission_categories', [{ column: 'submissionId', value: submission.id }]);
  }

  deleteRows('work_submissions', [{ column: 'taskId', value: current.id }]);
  deleteRows('studio_task_categories', [{ column: 'taskId', value: current.id }]);
  deleteRows('studio_task_versions', [{ column: 'taskId', value: current.id }]);
  deleteRows('studio_media_files', [{ column: 'taskId', value: current.id }]);
  deleteRows('studio_activity_logs', [{ column: 'taskId', value: current.id }]);
  deleteRows('notifications', [
    { column: 'resourceType', value: 'task' },
    { column: 'resourceId', value: current.id }
  ]);
  deleteRows('tasks', [{ column: 'id', value: current.id }]);

  return {
    id: current.id,
    deleted: true,
    deletedBy: actor.id
  };
}

export function listStudioTasksForEmployee(actor) {
  return listRows('tasks').data
    .filter((task) => task.department === 'studio' && canAccessStudioTask(task, actor))
    .map(enrichTask)
    .sort((a, b) => String(a.deadline || '9999-12-31').localeCompare(String(b.deadline || '9999-12-31')));
}

export async function updateStudioTaskWorkflow(taskId, payload, actor) {
  const current = await getStudioTask(taskId);
  assertStudioTaskAccess(current, actor);

  const nextStatus = payload.status || current.status;
  if (!TASK_STATUSES.has(nextStatus)) throw createError('Invalid task status.');
  if (actor.role === 'studio') {
    const employeeTransitions = {
      pending: new Set(['assigned', 'in_progress']),
      open: new Set(['in_progress']),
      assigned: new Set(['in_progress']),
      in_progress: new Set(['assigned', 'ready_for_review']),
      changes_requested: new Set(['in_progress', 'ready_for_review']),
      ready_for_review: new Set()
    };
    if (nextStatus !== current.status && !employeeTransitions[current.status]?.has(nextStatus)) {
      const error = createError('This task status transition is not allowed for your role.', 403);
      error.code = 'TASK_TRANSITION_DENIED';
      throw error;
    }
  }

  const timestamp = nowIso();
  const patch = { updatedAt: timestamp };
  let action = 'Task updated';
  let description = `Task "${current.title}" was updated.`;

  if (nextStatus === 'in_progress') {
    patch.status = 'in_progress';
    patch.startedAt = current.startedAt || timestamp;
    patch.timerStartedAt = current.timerStartedAt || timestamp;
    patch.progressPercentage = Math.max(toNumber(current.progressPercentage || 0), 15);
    action = current.timerStartedAt ? 'Task resumed' : 'Task started';
    description = `${current.title} is now in progress.`;
  } else if (nextStatus === 'ready_for_review') {
    requireStoredDeliveryFile(current.id);
    patch.status = 'ready_for_review';
    patch.timerStartedAt = null;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    patch.progressPercentage = Math.max(toNumber(current.progressPercentage || 0), 85);
    description = `${current.title} was submitted for review.`;
    action = 'Task submitted';
  } else if (nextStatus === 'completed') {
    patch.status = 'completed';
    patch.timerStartedAt = null;
    patch.completedAt = timestamp;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    patch.progressPercentage = 100;
    description = `${current.title} was marked complete.`;
    action = 'Task completed';
  } else if (nextStatus === 'assigned') {
    patch.status = 'assigned';
    patch.timerStartedAt = null;
    patch.trackedSeconds = toNumber(current.trackedSeconds || 0) + getElapsedSeconds(current.timerStartedAt, timestamp);
    description = `${current.title} was paused and moved back to assigned.`;
    action = 'Task paused';
  } else {
    patch.status = nextStatus;
    if (payload.progressPercentage !== undefined) {
      patch.progressPercentage = toNumber(payload.progressPercentage, toNumber(current.progressPercentage || 0));
    }
  }

  const updated = updateRows('tasks', [{ column: 'id', value: taskId }], patch).data[0];
  createStudioActivityLog(updated.id, actor, action, description);
  return enrichTask(updated);
}

export async function createStudioTaskVersion(taskId, payload, actor) {
  const task = await getStudioTask(taskId);
  assertStudioTaskAccess(task, actor);
  const versions = listRows('studio_task_versions').data.filter((version) => String(version.taskId) === String(task.id));
  const versionNumber = versions.length + 1;
  const timestamp = nowIso();

  for (const version of versions) {
    if (version.isLatest) updateRows('studio_task_versions', [{ column: 'id', value: version.id }], { isLatest: false });
  }

  const status = payload.status || 'ready_for_review';
  if (!VERSION_STATUSES.has(status)) throw createError('Invalid version status.');

  const files = Array.isArray(payload.files) ? payload.files : [];
  if (status === 'ready_for_review' && !files.some((file) => (
    Boolean(String(file?.fileName || file?.name || '').trim())
    && Boolean(file?.oneDriveItemId || (!getDatabasePool() && (file?.fileUrl || file?.url)))
  ))) {
    const error = createError('Attach at least one completed file before submitting this version for review.', 409);
    error.code = 'TASK_SUBMISSION_FILES_REQUIRED';
    throw error;
  }

  const version = insertRows('studio_task_versions', {
    taskId: task.id,
    versionNumber,
    versionLabel: payload.versionLabel || `Version ${versionNumber}`,
    uploadedBy: payload.uploadedBy || actor.id,
    status,
    notes: payload.notes || '',
    reviewComment: '',
    isLatest: true,
    isFinal: false,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];

  for (const file of files) {
    insertRows('studio_media_files', {
      taskId: task.id,
      versionId: version.id,
      fileName: file.fileName || file.name || 'Uploaded file',
      fileUrl: file.fileUrl || file.url || '',
      fileType: file.fileType || file.type || 'file',
      fileSize: file.fileSize || file.size || 0,
      categoryId: file.categoryId || null,
      generatedFileName: file.generatedFileName || '',
      checksum: file.checksum || '',
      oneDriveDriveId: file.oneDriveDriveId || '',
      oneDriveItemId: file.oneDriveItemId || '',
      oneDriveParentItemId: file.oneDriveParentItemId || '',
      oneDrivePath: file.oneDrivePath || '',
      uploadedBy: payload.uploadedBy || actor.id,
      createdAt: timestamp
    });
  }

  // studio_task_versions/studio_media_files above are always generic-collection and
  // reference the task by soft taskId string, so those inserts are correct regardless
  // of where the task itself lives. Only the task's own status/progress write-back
  // needs branching: a Postgres-backed task has no row in the generic-collection
  // 'tasks' store, so updateRows below would silently no-op for it.
  if (getDatabasePool() && (await findProductionTaskById(task.id))) {
    await updateProductionTask(task.id, {
      status: status === 'ready_for_review' ? 'ready_for_review' : undefined,
      progressPercentage: Math.max(Number(task.progressPercentage || 0), status === 'ready_for_review' ? 75 : 25)
    }, actor, { requireAssigned: true });
  } else {
    updateRows('tasks', [{ column: 'id', value: task.id }], {
      currentVersionId: version.id,
      status: status === 'ready_for_review' ? 'ready_for_review' : task.status,
      progressPercentage: Math.max(Number(task.progressPercentage || 0), status === 'ready_for_review' ? 75 : 25),
      updatedAt: timestamp
    });
  }
  createStudioActivityLog(task.id, actor, 'Version submitted', `${version.versionLabel} submitted for review.`);

  return await getStudioAdminTask(task.id);
}

export async function reviewStudioTaskVersion(taskId, versionId, payload, actor) {
  const task = await getStudioTask(taskId);
  const version = listRows('studio_task_versions', { filters: [{ column: 'id', value: versionId }], single: true }).data;
  if (!version || String(version.taskId) !== String(task.id)) throw createError('Task version not found.', 404);

  const action = payload.action;
  const reviewComment = payload.reviewComment || payload.comment || '';
  let versionPatch = { updatedAt: nowIso() };
  let taskPatch = { updatedAt: nowIso() };
  let logAction = 'Version reviewed';
  let logDescription = `${version.versionLabel} was reviewed.`;

  if (action === 'approve') {
    versionPatch = { ...versionPatch, status: 'approved', reviewComment };
    taskPatch = { ...taskPatch, status: 'approved' };
    logAction = 'Version approved';
    logDescription = `${version.versionLabel} approved.`;
  } else if (action === 'reject') {
    versionPatch = { ...versionPatch, status: 'rejected', reviewComment };
    taskPatch = { ...taskPatch, status: 'changes_requested' };
    logAction = 'Version rejected';
    logDescription = `${version.versionLabel} rejected${reviewComment ? `: ${reviewComment}` : '.'}`;
  } else if (action === 'changes') {
    versionPatch = { ...versionPatch, status: 'changes_requested', reviewComment };
    taskPatch = { ...taskPatch, status: 'changes_requested' };
    logAction = 'Changes requested';
    logDescription = `Changes requested for ${version.versionLabel}${reviewComment ? `: ${reviewComment}` : '.'}`;
  } else if (action === 'final') {
    for (const otherVersion of listRows('studio_task_versions').data.filter((item) => String(item.taskId) === String(task.id))) {
      updateRows('studio_task_versions', [{ column: 'id', value: otherVersion.id }], { isFinal: false });
    }
    versionPatch = { ...versionPatch, status: 'approved', isFinal: true };
    taskPatch = {
      ...taskPatch,
      status: 'completed',
      progressPercentage: 100,
      completedAt: task.completedAt || nowIso(),
      timerStartedAt: null,
      finalVersionId: version.id,
      currentVersionId: version.id
    };
    logAction = 'Final version selected';
    logDescription = `${version.versionLabel} selected as final.`;
  } else {
    throw createError('Invalid review action.');
  }

  updateRows('studio_task_versions', [{ column: 'id', value: version.id }], versionPatch);
  updateRows('tasks', [{ column: 'id', value: task.id }], taskPatch);
  createStudioActivityLog(task.id, actor, logAction, logDescription);

  return await getStudioAdminTask(task.id);
}

export function getStudioMediaLibrary() {
  const tasks = listStudioAdminTasks();
  const versions = listRows('studio_task_versions').data;
  const mediaFiles = listRows('studio_media_files').data;

  return mediaFiles
    .map((file) => {
      const task = tasks.find((item) => String(item.id) === String(file.taskId));
      const version = versions.find((item) => String(item.id) === String(file.versionId));
      if (!task || !version || (!version.isFinal && version.status !== 'approved')) return null;
      return {
        ...file,
        taskTitle: task.title,
        clientName: task.clientName,
        eventName: task.eventName,
        versionNumber: version.versionNumber,
        versionLabel: version.versionLabel,
        status: version.status,
        isFinal: version.isFinal,
        uploadedByName: getUserLabel(file.uploadedBy)
      };
    })
    .filter(Boolean);
}

export function getStudioProgressOverview() {
  const tasks = listStudioAdminTasks();
  const employees = listStudioEmployees();
  const logs = listStudioActivityLogs();
  const today = getStartOfDay();
  const weekStart = getStartOfWeek(today);
  const totalTrackedSeconds = tasks.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0);
  const completedTasks = tasks.filter((task) => isDoneStatus(task.status));
  const openTasks = tasks.filter((task) => !['completed', 'approved', 'cancelled'].includes(task.status));
  const deadlineBreakdown = {
    finishedBeforeDeadline: completedTasks.filter((task) => getDeadlineState(task, today) === 'finished_before_deadline').length,
    finishedAfterDeadline: completedTasks.filter((task) => getDeadlineState(task, today) === 'finished_after_deadline').length,
    withoutDeadline: tasks.filter((task) => !task.deadline).length,
    overdueOpen: openTasks.filter((task) => getDeadlineState(task, today) === 'overdue_open').length
  };
  const hoursPerTask = tasks.length ? totalTrackedSeconds / tasks.length : 0;
  const hoursPerCompletedTask = completedTasks.length
    ? completedTasks.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0) / completedTasks.length
    : 0;
  const recentFinishedTasks = completedTasks
    .filter((task) => task.completedAt)
    .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)))
    .slice(0, 8)
    .map((task) => ({
      id: task.id,
      title: task.title,
      assignedEmployee: task.assignedEmployee || 'Unassigned',
      clientName: task.clientName || 'No client',
      eventName: task.eventName || 'No event',
      completedAt: task.completedAt,
      trackedSeconds: task.trackedSeconds || 0,
      progressPercentage: task.progressPercentage || 0,
      currentVersionLabel: task.currentVersionLabel,
      deadlineState: getDeadlineState(task, today)
    }));

  const deadlineReport = tasks
    .map((task) => ({
      id: task.id,
      title: task.title,
      assignedEmployee: task.assignedEmployee || 'Unassigned',
      status: task.status,
      deadline: task.deadline,
      completedAt: task.completedAt || null,
      trackedSeconds: task.trackedSeconds || 0,
      progressPercentage: task.progressPercentage || 0,
      deadlineState: getDeadlineState(task, today)
    }))
    .sort((a, b) => {
      const priority = {
        finished_after_deadline: 0,
        overdue_open: 1,
        no_deadline: 2,
        within_deadline: 3,
        finished_before_deadline: 4
      };
      return (priority[a.deadlineState] ?? 99) - (priority[b.deadlineState] ?? 99);
    });

  const taskHoursReport = tasks
    .map((task) => ({
      id: task.id,
      title: task.title,
      assignedEmployee: task.assignedEmployee || 'Unassigned',
      status: task.status,
      trackedSeconds: task.trackedSeconds || 0,
      deadline: task.deadline,
      progressPercentage: task.progressPercentage || 0,
      deadlineState: getDeadlineState(task, today)
    }))
    .sort((a, b) => b.trackedSeconds - a.trackedSeconds);

  const attentionTasks = tasks
    .filter((task) => (
      isOverdueTask(task, today)
      || task.status === 'changes_requested'
      || task.status === 'ready_for_review'
      || task.isTimerRunning
    ))
    .sort((a, b) => String(b.latestUpdate || '').localeCompare(String(a.latestUpdate || '')))
    .slice(0, 10)
    .map((task) => ({
      id: task.id,
      title: task.title,
      assignedEmployee: task.assignedEmployee || 'Unassigned',
      status: task.status,
      deadline: task.deadline,
      trackedSeconds: task.trackedSeconds || 0,
      progressPercentage: task.progressPercentage || 0,
      latestUpdate: task.latestUpdate,
      reason: isOverdueTask(task, today)
        ? 'Overdue'
        : task.status === 'changes_requested'
          ? 'Needs fixes'
          : task.status === 'ready_for_review'
            ? 'Waiting for admin review'
            : 'Timer currently running'
    }));

  const employeeStats = employees
    .filter((employee) => employee.role === 'studio' || tasks.some((task) => Number(task.assignedTo || task.assigneeUserId) === Number(employee.id)))
    .map((employee) => {
      const employeeTasks = tasks.filter((task) => Number(task.assignedTo || task.assigneeUserId) === Number(employee.id));
      const employeeLogs = logs.filter((log) => Number(log.userId) === Number(employee.id));
      const employeeCompletedTasks = employeeTasks.filter((task) => isDoneStatus(task.status));
      const employeeOpenTasks = employeeTasks.filter((task) => !['completed', 'approved', 'cancelled'].includes(task.status));
      const employeeReadyForReview = employeeTasks.filter((task) => task.status === 'ready_for_review');
      const employeeChangesRequested = employeeTasks.filter((task) => task.status === 'changes_requested');
      const employeeOverdueTasks = employeeTasks.filter((task) => isOverdueTask(task, today));
      const employeeDoneBeforeDeadline = employeeCompletedTasks.filter((task) => getDeadlineState(task, today) === 'finished_before_deadline');
      const employeeDoneAfterDeadline = employeeCompletedTasks.filter((task) => getDeadlineState(task, today) === 'finished_after_deadline');
      const tasksWithoutDeadline = employeeTasks.filter((task) => !task.deadline);
      const trackedSeconds = employeeTasks.reduce((sum, task) => sum + Number(task.trackedSeconds || 0), 0);
      const averageProgress = employeeTasks.length
        ? Math.round(employeeTasks.reduce((sum, task) => sum + Number(task.progressPercentage || 0), 0) / employeeTasks.length)
        : 0;
      const averageTaskHours = employeeTasks.length ? trackedSeconds / employeeTasks.length : 0;
      const lastActivityAt = [...employeeTasks.map((task) => task.latestUpdate), ...employeeLogs.map((log) => log.createdAt)]
        .filter(Boolean)
        .sort((a, b) => String(b).localeCompare(String(a)))[0] || null;
      const latestCompletedTask = employeeCompletedTasks
        .filter((task) => task.completedAt)
        .sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)))[0] || null;

      return {
        id: employee.id,
        name: employee.name,
        role: employee.role,
        totalTasks: employeeTasks.length,
        openTasks: employeeOpenTasks.length,
        inProgressTasks: employeeTasks.filter((task) => task.status === 'in_progress').length,
        readyForReviewTasks: employeeReadyForReview.length,
        changesRequestedTasks: employeeChangesRequested.length,
        completedTasks: employeeCompletedTasks.length,
        overdueTasks: employeeOverdueTasks.length,
        activeTimers: employeeTasks.filter((task) => task.isTimerRunning).length,
        trackedSeconds,
        averageTaskHours,
        averageProgress: toPercent(averageProgress),
        completionRate: employeeTasks.length ? toPercent((employeeCompletedTasks.length / employeeTasks.length) * 100) : 0,
        doneBeforeDeadline: employeeDoneBeforeDeadline.length,
        doneAfterDeadline: employeeDoneAfterDeadline.length,
        tasksWithoutDeadline: tasksWithoutDeadline.length,
        lastActivityAt,
        latestCompletedTaskTitle: latestCompletedTask?.title || '',
        latestCompletedAt: latestCompletedTask?.completedAt || null
      };
    })
    .sort((a, b) => (
      b.completedTasks - a.completedTasks
      || b.trackedSeconds - a.trackedSeconds
      || b.openTasks - a.openTasks
    ));

  const topPerformer = employeeStats[0] || null;
  const busiestEmployee = [...employeeStats].sort((a, b) => (
    b.openTasks - a.openTasks
    || b.trackedSeconds - a.trackedSeconds
    || b.inProgressTasks - a.inProgressTasks
  ))[0] || null;
  const needsAttention = employeeStats
    .filter((employee) => employee.overdueTasks > 0 || employee.changesRequestedTasks > 0)
    .sort((a, b) => (
      b.overdueTasks - a.overdueTasks
      || b.changesRequestedTasks - a.changesRequestedTasks
      || b.openTasks - a.openTasks
    ))[0] || null;

  return {
    total: tasks.length,
    pending: tasks.filter((task) => isOpenTaskStatus(task.status)).length,
    inProgress: tasks.filter((task) => task.status === 'in_progress').length,
    readyForReview: tasks.filter((task) => task.status === 'ready_for_review').length,
    completed: completedTasks.length,
    overdue: tasks.filter((task) => isOverdueTask(task, today)).length,
    totalTrackedSeconds,
    activeEmployees: employeeStats.filter((employee) => employee.totalTasks > 0).length,
    doneThisWeek: completedTasks.filter((task) => task.completedAt && new Date(task.completedAt) >= weekStart).length,
    completionRate: tasks.length ? toPercent((completedTasks.length / tasks.length) * 100) : 0,
    report: {
      generatedAt: nowIso(),
      totalTrackedSeconds,
      openTasks: openTasks.length,
      avgHoursPerTask: hoursPerTask,
      avgHoursPerCompletedTask: hoursPerCompletedTask,
      deadlineBreakdown,
      topPerformer: topPerformer ? {
        name: topPerformer.name,
        completedTasks: topPerformer.completedTasks,
        trackedSeconds: topPerformer.trackedSeconds,
        completionRate: topPerformer.completionRate
      } : null,
      busiestEmployee: busiestEmployee ? {
        name: busiestEmployee.name,
        openTasks: busiestEmployee.openTasks,
        trackedSeconds: busiestEmployee.trackedSeconds,
        averageTaskHours: busiestEmployee.averageTaskHours
      } : null,
      needsAttention: needsAttention ? {
        name: needsAttention.name,
        overdueTasks: needsAttention.overdueTasks,
        changesRequestedTasks: needsAttention.changesRequestedTasks,
        openTasks: needsAttention.openTasks
      } : null
    },
    employeeStats,
    attentionTasks,
    recentFinishedTasks,
    deadlineReport,
    taskHoursReport,
    tasks
  };
}

export function getReviewReadyVersions() {
  return listStudioAdminTasks()
    .flatMap((task) => task.versions
      .filter((version) => version.status === 'ready_for_review')
      .map((version) => ({
        ...version,
        task,
        files: task.mediaFiles.filter((file) => String(file.versionId) === String(version.id))
      })));
}

export function listStudioAdminAnnouncements() {
  const recipients = listRows('studio_announcement_recipients').data;
  return listRows('studio_announcements').data
    .map((announcement) => ({
      ...announcement,
      recipientCount: recipients.filter((item) => String(item.announcementId) === String(announcement.id)).length
    }))
    .sort((a, b) => String(b.createdAt || b.created_at).localeCompare(String(a.createdAt || a.created_at)));
}

export function createStudioAdminAnnouncement(payload = {}, actor) {
  const title = String(payload.title || '').trim();
  const content = String(payload.content || '').trim();
  if (!title) throw createError('Announcement title is required.');
  if (!content) throw createError('Announcement message is required.');

  const status = payload.status === 'published' ? 'published' : 'draft';
  const priority = ['normal', 'important', 'urgent'].includes(String(payload.priority)) ? String(payload.priority) : 'normal';
  const audienceType = ['all_employees', 'department', 'selected_users'].includes(String(payload.audienceType))
    ? String(payload.audienceType)
    : 'all_employees';
  const timestamp = nowIso();
  const announcement = insertRows('studio_announcements', {
    title,
    content,
    priority,
    audienceType,
    department: audienceType === 'department' ? String(payload.department || '').trim() : '',
    audienceUserIds: Array.isArray(payload.audienceUserIds) ? payload.audienceUserIds : [],
    status,
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp,
    publishedAt: status === 'published' ? timestamp : null,
    publishedBy: status === 'published' ? actor.id : null
  }).data[0];

  const recipients = status === 'published' ? notifyStudioAnnouncementRecipients(announcement) : [];
  createStudioActivityLog(null, actor, 'Announcement created', `Announcement "${title}" was created for ${audienceType.replaceAll('_', ' ')}.`);
  return { ...announcement, recipientCount: recipients.length };
}

export function publishStudioAdminAnnouncement(announcementId, actor) {
  const current = listRows('studio_announcements', { filters: [{ column: 'id', value: announcementId }], single: true }).data;
  if (!current) throw createError('Announcement not found.', 404);

  const timestamp = nowIso();
  const updated = updateRows('studio_announcements', [{ column: 'id', value: current.id }], {
    status: 'published',
    publishedAt: current.publishedAt || timestamp,
    publishedBy: current.publishedBy || actor.id,
    updatedAt: timestamp
  }).data[0];
  const recipients = notifyStudioAnnouncementRecipients(updated);
  createStudioActivityLog(null, actor, 'Announcement published', `Announcement "${updated.title}" was sent to ${recipients.length} employee(s).`);
  return { ...updated, recipientCount: recipients.length };
}

export function archiveStudioAdminAnnouncement(announcementId, actor) {
  const current = listRows('studio_announcements', { filters: [{ column: 'id', value: announcementId }], single: true }).data;
  if (!current) throw createError('Announcement not found.', 404);

  const updated = updateRows('studio_announcements', [{ column: 'id', value: current.id }], {
    status: 'archived',
    archivedAt: nowIso(),
    archivedBy: actor.id
  }).data[0];
  createStudioActivityLog(null, actor, 'Announcement archived', `Announcement "${updated.title}" was archived.`);
  return updated;
}

// This is deliberately a single, compact query surface for the admin shell.
// Keep navigation counts here so they share the same department-scoping rules as
// the Studio Admin services instead of being calculated independently in the UI.
export function getStudioAdminNavigationSummary(actor) {
  const today = getStartOfDay();
  const tasks = listStudioAdminTasks();
  const activeTasks = tasks.filter((task) => !['completed', 'approved', 'cancelled'].includes(task.status));
  const uploads = listRows('studio_upload_batches').data;
  const media = listRows('studio_media_assets').data;
  const packages = listRows('studio_pr_packages').data;
  const tickets = listStudioTickets(actor);
  const accessibleTicketIds = new Set(tickets.map((ticket) => String(ticket.id)));
  const unreadTicketMessages = listRows('studio_ticket_messages').data.filter((message) => (
    accessibleTicketIds.has(String(message.ticketId))
      && String(message.senderUserId) !== String(actor.id)
      && !(message.readBy || message.readByUserIds || []).map(String).includes(String(actor.id))
  )).length;
  const requestConversationIds = new Set(listRows('request_conversations').data.map((conversation) => String(conversation.id)));
  const unreadRequestMessages = listRows('request_messages').data.filter((message) => requestConversationIds.has(String(message.conversationId)) && String(message.senderId || '') !== String(actor.id) && !(message.readBy || []).map(String).includes(String(actor.id))).length;

  return {
    activeTasks: activeTasks.length,
    overdueTasks: activeTasks.filter((task) => isOverdueTask(task, today)).length,
    mediaWaitingReview: media.filter((item) => ['waiting_for_review', 'ready_for_review'].includes(item.processingStatus)).length,
    packagesWaitingApproval: packages.filter((item) => item.status === 'ready_for_studio_review').length,
    revisionRequests: packages.filter((item) => (
      ['changes_requested_by_account_manager', 'changes_requested_by_studio_manager'].includes(item.status)
    )).length,
    urgentTickets: tickets.filter((ticket) => ticket.priority === 'Urgent' && !['Resolved', 'Closed', 'Cancelled'].includes(ticket.status)).length,
    unreadTicketMessages: unreadTicketMessages + unreadRequestMessages,
    failedUploads: uploads.reduce((sum, batch) => sum + Number(batch.failedFiles || 0), 0),
    oneDriveErrors: media.filter((item) => item.oneDriveSyncStatus && !['synced', 'registered', 'queued'].includes(item.oneDriveSyncStatus)).length,
    scheduledAnnouncements: listRows('studio_announcements').data.filter((item) => ['draft', 'scheduled'].includes(item.status)).length
  };
}

export function listStudioActivityLogs() {
  return listRows('studio_activity_logs').data
    .map((log) => {
      const task = listRows('tasks', { filters: [{ column: 'id', value: log.taskId }], single: true }).data;
      return {
        ...log,
        taskTitle: task?.title || 'Unknown task',
        userName: getUserLabel(log.userId)
      };
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}
