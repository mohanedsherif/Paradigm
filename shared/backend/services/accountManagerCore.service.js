import { randomUUID } from 'crypto';
import { deleteRows, getStorageObject, insertRows, listRows, removeStorageObjects, saveStorageObject, updateRows } from './dataStore.service.js';
import {
  ACTIVE_TASK_STATUSES,
  COMPLETED_TASK_STATUSES,
  assertWorkflowStatus,
  assertWorkflowTransition,
  isEventBusinessInformationLocked,
  normalizeStatusCode,
  workflowInitial
} from './accountManagerWorkflow.service.js';
import {
  accountManagerError,
  accountManagementDepartmentScope,
  assertAssignedClient,
  assertAssignedEvent,
  assertAuthorizedMediaVersion,
  assertOwnedTask,
  assignedClientIdSet,
  assignedEventIdSet,
  isAccountManagerSupervisor,
  listAccessiblePublishedPackages,
  safeClientDto,
  safeEventDto,
  safeMediaVersionDto,
  safeStudioRequestDto
} from './accountManagerPolicy.service.js';
import { recordAccountManagerAction } from './accountManagerActivity.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { createAnonymousViewLink } from './graphDrive.service.js';
import { getRoleConfig } from '../config/permissions.js';
import { env } from '../config/env.js';
import { embedText } from './clipEmbedding.service.js';
import { searchMediaByEmbeddingForEventScope } from '../db/repositories/mediaEmbeddings.repository.js';
import { hybridRank } from './mediaSearchRanking.service.js';
import { toResult, clampLimit, cleanOptional, cleanDate, cleanIntegerFilter } from './mediaSemanticSearch.service.js';
import { normalizeStoredImage } from '../utils/storedImage.js';

const REVIEWABLE_PACKAGE_STATUSES = new Set(['published_to_account_manager', 'viewed_by_account_manager', 'republished']);

// Published package items report approvalStatus 'approved'; organized
// photographer uploads report review_status 'SEARCHABLE' once moved into
// their final OneDrive folder. Both mean "ready to show the Account
// Manager" — there is no single shared terminal value across the two rows
// listAccountManagerMedia merges. This is a *listing* filter only (what the
// gallery/search surfaces to browse) — it is deliberately not enforced as an
// access-control gate on direct preview/thumbnail/download-by-ID, because
// the photographer-task review flow legitimately needs to preview raw media
// before it's reviewed/approved (that preview is how an Account Manager
// decides whether to approve it in the first place — see
// photographer.media-ingestion.test.js and the "submitted photographer
// originals resolve by provider IDs" case in account-manager.media-access.test.js).

function nowIso() { return new Date().toISOString(); }
function text(value, max = 1000) { return String(value ?? '').trim().slice(0, max); }
function categoryKey(value) {
  return String(value || '').trim().toLowerCase().replace(/^\d+_/, '').replace(/[_-]+/g, ' ');
}

function assertAssignableAccountManager(userId) {
  const user = listRows('users', { filters: [{ column: 'id', value: userId }], single: true }).data;
  if (!user || user.disabled || !['account_manager', 'account_manager_admin'].includes(String(user.role))) {
    throw accountManagerError('ACCOUNT_MANAGER_NOT_ASSIGNABLE', 'Select an active Account Manager.', 400);
  }
  return user;
}

function updateUserAssignmentList(userId, field, resourceId, include) {
  if (userId === null || userId === undefined || userId === '') return;
  const user = listRows('users', { filters: [{ column: 'id', value: userId }], single: true }).data;
  if (!user) return;
  const resourceKey = String(resourceId);
  const current = Array.isArray(user[field]) ? user[field] : [];
  const next = include
    ? (current.some((id) => String(id) === resourceKey) ? current : [...current, resourceId])
    : current.filter((id) => String(id) !== resourceKey);
  if (JSON.stringify(next) !== JSON.stringify(current)) {
    updateRows('users', [{ column: 'id', value: user.id }], { [field]: next });
  }
}

function reconcileAccountManagerAssignment({ actor, resourceType, resourceId, clientId, accountManagerId, timestamp }) {
  const isEvent = resourceType === 'event';
  const active = listRows('account_manager_assignments').data.filter((assignment) => (
    !assignment.removedAt
    && (isEvent
      ? String(assignment.eventId) === String(resourceId)
      : !assignment.eventId && String(assignment.clientId) === String(resourceId))
  ));
  const correct = active.find((assignment) => (
    String(assignment.accountManagerId) === String(accountManagerId)
    && String(assignment.clientId) === String(clientId)
  ));

  const removedManagerIds = new Set();
  for (const assignment of active) {
    if (correct && String(assignment.id) === String(correct.id)) continue;
    removedManagerIds.add(String(assignment.accountManagerId));
    updateRows('account_manager_assignments', [{ column: 'id', value: assignment.id }], { removedAt: timestamp });
  }
  if (!correct) {
    insertRows('account_manager_assignments', {
      accountManagerId,
      clientId,
      eventId: isEvent ? resourceId : null,
      assignedBy: actor.id,
      assignedAt: timestamp,
      removedAt: null
    });
  }

  const assignmentField = isEvent ? 'assignedEventIds' : 'assignedClientIds';
  for (const removedManagerId of removedManagerIds) {
    if (removedManagerId !== String(accountManagerId)) {
      updateUserAssignmentList(removedManagerId, assignmentField, resourceId, false);
    }
  }
  updateUserAssignmentList(accountManagerId, assignmentField, resourceId, true);
}

function accountManagerResourceHref(resourceType, resourceId) {
  const type = String(resourceType || '');
  const id = encodeURIComponent(String(resourceId));
  if (type === 'events') return `/account-manager/events/${id}`;
  if (type === 'studio_requests') return `/account-manager/studio-requests/${id}`;
  if (type === 'studio_pr_packages') return `/account-manager/packages/${id}`;
  if (type === 'package_feedback') return `/account-manager/feedback/${id}`;
  if (type === 'photo_update_requests') return `/account-manager/photo-updates/${id}`;
  if (type === 'photographer_tasks') return `/account-manager/photographer-tasks/${id}`;
  if (type === 'proposals') return `/account-manager/proposals/${id}`;
  if (type === 'tasks') return `/account-manager/tasks/${id}`;
  return null;
}

function safeAccountManagerActivity(entry) {
  if (!String(entry?.action || '').startsWith('account_manager.')) return null;
  const separator = String(entry.resource || '').indexOf('/');
  const resourceType = separator >= 0 ? String(entry.resource).slice(0, separator) : '';
  const resourceId = separator >= 0 ? String(entry.resource).slice(separator + 1) : '';
  return {
    id: entry.id,
    action: entry.action,
    title: text(entry.detail || entry.action, 300),
    status: entry.status || 'success',
    resourceType,
    resourceId: resourceId || null,
    href: resourceId ? accountManagerResourceHref(resourceType, resourceId) : null,
    occurredAt: entry.occurredAt || entry.created_at || null
  };
}
function mediaAccessPath(mediaId, action) {
  return `/api/account-manager/media/${encodeURIComponent(String(mediaId))}/${action}`;
}
function packageHasExpired(prPackage) {
  return Boolean(prPackage?.expiresAt && Date.parse(prPackage.expiresAt) <= Date.now());
}

function dashboardDate(value) {
  const timestamp = Date.parse(value || '');
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function dashboardUser(userId, users, fallback = {}) {
  const user = users.find((item) => String(item.id) === String(userId));
  if (!user && !fallback.name) return null;
  const role = user?.role || fallback.role || 'account_manager';
  return {
    id: user?.id ?? userId ?? fallback.id ?? null,
    name: user?.name || fallback.name || 'Assigned team member',
    initials: user?.initials || fallback.initials || String(user?.name || fallback.name || 'TM').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
    role,
    roleLabel: getRoleConfig(role)?.label || fallback.roleLabel || role,
    avatarUrl: user?.avatarUrl || user?.avatar || null,
    availability: user?.availability || fallback.availability || 'available'
  };
}

function priorityWeight(value) {
  return { urgent: 4, high: 3, normal: 2, low: 1 }[normalizeStatusCode(value)] || 0;
}

function latestRecord(items, dateFields = ['updatedAt', 'updated_at', 'createdAt', 'created_at']) {
  return [...items].sort((left, right) => {
    const leftDate = dateFields.map((field) => dashboardDate(left?.[field])).find(Boolean) || '';
    const rightDate = dateFields.map((field) => dashboardDate(right?.[field])).find(Boolean) || '';
    return rightDate.localeCompare(leftDate);
  })[0] || null;
}

function buildOperationalActivity(events, requests, packages) {
  return [
    ...events.map((event) => ({
      id: `event:${event.id}`,
      type: 'events',
      date: dashboardDate(event.eventDate || event.createdAt),
      clientId: event.clientId || null,
      eventId: event.id
    })),
    ...requests.map((request) => ({
      id: `studio-request:${request.id}`,
      type: 'studioRequests',
      date: dashboardDate(request.createdAt || request.updatedAt),
      clientId: request.clientId || null,
      eventId: request.eventId || null
    })),
    ...packages.map((prPackage) => ({
      id: `package:${prPackage.id}`,
      type: 'publishedPackages',
      date: dashboardDate(prPackage.publishedAt || prPackage.createdAt || prPackage.created_at),
      clientId: prPackage.clientId || null,
      eventId: prPackage.eventId || null,
      approved: ['approved_by_account_manager', 'delivered'].includes(normalizeStatusCode(prPackage.status))
    }))
  ].filter((item) => item.date);
}

function buildOperationalTrends(activity, periods = 26) {
  const current = new Date();
  current.setUTCHours(0, 0, 0, 0);
  current.setUTCDate(current.getUTCDate() - ((current.getUTCDay() + 6) % 7));
  const buckets = [];
  for (let offset = periods - 1; offset >= 0; offset -= 1) {
    const start = new Date(current);
    start.setUTCDate(start.getUTCDate() - (offset * 7));
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);
    const records = activity.filter((item) => {
      const time = Date.parse(item.date);
      return time >= start.getTime() && time < end.getTime();
    });
    const packageRecords = records.filter((item) => item.type === 'publishedPackages');
    buckets.push({
      periodStart: start.toISOString().slice(0, 10),
      periodEnd: new Date(end.getTime() - 1).toISOString().slice(0, 10),
      events: records.filter((item) => item.type === 'events').length,
      studioRequests: records.filter((item) => item.type === 'studioRequests').length,
      publishedPackages: packageRecords.length,
      packageApprovalRate: packageRecords.length
        ? Math.round((packageRecords.filter((item) => item.approved).length / packageRecords.length) * 100)
        : 0
    });
  }
  return buckets;
}
function withAuthorizedMediaActions(item, prPackage = null) {
  const packageAvailable = !prPackage || !packageHasExpired(prPackage);
  const allowPreview = packageAvailable && (prPackage ? prPackage.allowPreview !== false : true);
  const allowDownload = packageAvailable && (prPackage ? prPackage.allowDownload === true : true);
  return {
    ...item,
    allowPreview,
    allowDownload,
    previewUrl: allowPreview ? mediaAccessPath(item.id, 'preview') : null,
    downloadUrl: allowDownload ? mediaAccessPath(item.id, 'download') : null
  };
}
function optionalDate(value, field) {
  if (value === undefined || value === null || value === '') return value || '';
  const normalized = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || Number.isNaN(Date.parse(`${normalized}T00:00:00Z`))) {
    throw accountManagerError('VALIDATION_FAILED', `${field} must use YYYY-MM-DD.`, 400);
  }
  return normalized;
}

function sequence(prefix, table, numberField) {
  const year = new Date().getUTCFullYear();
  const count = listRows(table).data.filter((row) => String(row[numberField] || '').startsWith(`${prefix}-${year}-`)).length + 1;
  return `${prefix}-${year}-${String(count).padStart(5, '0')}`;
}

function paginate(items, query = {}) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize };
}

function legacyTaskStatus(status) {
  const code = normalizeStatusCode(status || 'not_started');
  if (code === 'open') return 'not_started';
  if (code === 'pending') return 'not_started';
  return code;
}

function safeTaskDto(task) {
  const status = legacyTaskStatus(task.status);
  return {
    id: task.id,
    taskNumber: task.taskNumber || `TASK-${task.id}`,
    accountManagerId: task.accountManagerId || task.assigneeUserId || task.assignedTo || null,
    clientId: task.clientId || null,
    eventId: task.eventId || null,
    title: task.title || 'Task',
    description: task.description || '',
    notes: task.notes || '',
    type: task.type || 'other',
    priority: task.priority || 'normal',
    status,
    dueDate: task.dueDate || task.deadline || '',
    progress: Number(task.progress ?? task.progressPercentage ?? 0),
    relatedRequestId: task.relatedRequestId || null,
    relatedPackageId: task.relatedPackageId || null,
    unreadUpdateCount: Number(task.unreadUpdateCount || 0),
    createdAt: task.createdAt || task.created_at || null,
    updatedAt: task.updatedAt || task.updated_at || null,
    completedAt: task.completedAt || null
  };
}

function ownedTasks(actor) {
  return listRows('tasks').data.filter((task) => {
    if (isAccountManagerSupervisor(actor)) return task.department === 'account_management' || task.accountManagerId;
    const ownerId = task.accountManagerId ?? task.assigneeUserId ?? task.assignedTo ?? task.createdByUserId;
    return String(ownerId) === String(actor.id);
  });
}

export function listAccountManagerTasks(actor, query = {}) {
  let tasks = ownedTasks(actor).map(safeTaskDto);
  if (query.status) tasks = tasks.filter((task) => task.status === normalizeStatusCode(query.status));
  if (query.eventId) {
    assertAssignedEvent(actor, query.eventId);
    tasks = tasks.filter((task) => String(task.eventId) === String(query.eventId));
  }
  if (query.clientId) {
    assertAssignedClient(actor, query.clientId);
    tasks = tasks.filter((task) => String(task.clientId) === String(query.clientId));
  }
  tasks.sort((a, b) => String(a.dueDate || '9999').localeCompare(String(b.dueDate || '9999')));
  const active = tasks.filter((task) => ACTIVE_TASK_STATUSES.has(task.status));
  const completed = tasks.filter((task) => COMPLETED_TASK_STATUSES.has(task.status));
  const cancelled = tasks.filter((task) => task.status === 'cancelled');
  const archived = tasks.filter((task) => task.status === 'archived');
  const section = query.section ? normalizeStatusCode(query.section) : '';
  const selected = section === 'active' ? active : section === 'completed' ? completed : section === 'cancelled' ? cancelled : section === 'archived' ? archived : tasks;
  return { ...paginate(selected, query), active, completed, cancelled, archived };
}

export function getAccountManagerTask(actor, taskId) {
  return safeTaskDto(assertOwnedTask(actor, taskId));
}

export function updateAccountManagerTask(actor, taskId, payload = {}) {
  const current = assertOwnedTask(actor, taskId);
  const patch = {};
  if (payload.title !== undefined) patch.title = text(payload.title, 180);
  if (payload.description !== undefined) patch.description = text(payload.description, 4000);
  if (payload.notes !== undefined) patch.notes = text(payload.notes, 4000);
  if (payload.type !== undefined) patch.type = normalizeStatusCode(payload.type) || 'other';
  if (payload.priority !== undefined) patch.priority = normalizeStatusCode(payload.priority);
  if (payload.dueDate !== undefined) patch.dueDate = optionalDate(payload.dueDate, 'dueDate');
  if (payload.progress !== undefined || payload.progressPercentage !== undefined) {
    const progress = Number(payload.progress ?? payload.progressPercentage);
    if (!Number.isFinite(progress) || progress < 0 || progress > 100) throw accountManagerError('VALIDATION_FAILED', 'progress must be between 0 and 100.', 400);
    patch.progress = progress;
    patch.progressPercentage = progress;
  }
  if (payload.status !== undefined) patch.status = assertWorkflowTransition('task', legacyTaskStatus(current.status), payload.status);
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported task changes were provided.', 400);
  patch.updatedAt = nowIso();
  if (COMPLETED_TASK_STATUSES.has(patch.status)) patch.completedAt = patch.updatedAt;
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], patch).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.task.update', resourceType: 'tasks', resourceId: current.id, previous: safeTaskDto(current), next: safeTaskDto(updated), detail: 'Updated Account Manager task.' });
  return safeTaskDto(updated);
}

export function completeAccountManagerTask(actor, taskId) {
  const current = assertOwnedTask(actor, taskId);
  const currentStatus = legacyTaskStatus(current.status);
  const status = assertWorkflowTransition('task', currentStatus, 'completed');
  const timestamp = nowIso();
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status, progress: 100, progressPercentage: 100, completedAt: timestamp, updatedAt: timestamp }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.task.complete', resourceType: 'tasks', resourceId: current.id, previous: safeTaskDto(current), next: safeTaskDto(updated), detail: 'Completed Account Manager task.' });
  return safeTaskDto(updated);
}

export function reopenAccountManagerTask(actor, taskId) {
  const current = assertOwnedTask(actor, taskId);
  const status = assertWorkflowTransition('task', legacyTaskStatus(current.status), 'in_progress');
  const updated = updateRows('tasks', [{ column: 'id', value: current.id }], { status, completedAt: null, updatedAt: nowIso() }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.task.reopen', resourceType: 'tasks', resourceId: current.id, previous: safeTaskDto(current), next: safeTaskDto(updated), detail: 'Reopened Account Manager task.' });
  return safeTaskDto(updated);
}

const MAX_TASK_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const TASK_ATTACHMENT_MIME_BY_EXTENSION = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.csv': 'text/csv', '.txt': 'text/plain', '.zip': 'application/zip'
};
const TASK_ATTACHMENT_STORAGE_BUCKET = 'account-manager-tasks';

function taskAttachmentExtension(name) {
  return String(name || '').toLowerCase().match(/\.[^.]+$/)?.[0] || '';
}
function safeAttachmentFileName(name) {
  return text(name, 180).replace(/[\\/:*?"<>|]+/g, '_') || 'attachment';
}
function decodeAttachmentBase64(value) {
  const source = String(value || '');
  const encoded = source.includes(',') ? source.slice(source.indexOf(',') + 1) : source;
  if (!encoded || !/^[A-Za-z0-9+/=\r\n]+$/.test(encoded)) throw accountManagerError('INVALID_FILE_CONTENT', 'Attachment content is invalid.', 400);
  return Buffer.from(encoded, 'base64');
}
function taskAttachmentDto(attachment) {
  return {
    id: attachment.id,
    taskId: attachment.taskId,
    fileName: attachment.fileName,
    mimeType: attachment.mimeType,
    sizeBytes: Number(attachment.sizeBytes || 0),
    uploadedBy: attachment.uploadedBy || null,
    previewUrl: `/api/account-manager/tasks/${encodeURIComponent(attachment.taskId)}/attachments/${encodeURIComponent(attachment.id)}/preview`,
    downloadUrl: `/api/account-manager/tasks/${encodeURIComponent(attachment.taskId)}/attachments/${encodeURIComponent(attachment.id)}/download`,
    createdAt: attachment.createdAt || attachment.created_at
  };
}

export function listAccountManagerTaskAttachments(actor, taskId) {
  const task = assertOwnedTask(actor, taskId);
  return listRows('task_attachments').data
    .filter((item) => String(item.taskId) === String(task.id))
    .sort((left, right) => String(left.createdAt || '').localeCompare(String(right.createdAt || '')))
    .map(taskAttachmentDto);
}

export function uploadAccountManagerTaskAttachment(actor, taskId, payload = {}) {
  const task = assertOwnedTask(actor, taskId);
  const originalName = safeAttachmentFileName(payload.fileName || payload.name);
  const ext = taskAttachmentExtension(originalName);
  const mimeType = TASK_ATTACHMENT_MIME_BY_EXTENSION[ext];
  if (!mimeType) throw accountManagerError('FILE_TYPE_NOT_ALLOWED', 'This file type is not allowed.', 400);
  const body = decodeAttachmentBase64(payload.contentBase64 || payload.dataUrl);
  if (!body.byteLength) throw accountManagerError('FILE_SIZE_INVALID', 'Attachment content is empty.', 400);
  if (body.byteLength > MAX_TASK_ATTACHMENT_BYTES) throw accountManagerError('FILE_SIZE_INVALID', `Attachments must be no larger than ${MAX_TASK_ATTACHMENT_BYTES / 1024 / 1024} MB.`, 400);
  const id = randomUUID();
  saveStorageObject(TASK_ATTACHMENT_STORAGE_BUCKET, id, { dataUrl: `data:${mimeType};base64,${body.toString('base64')}`, contentType: mimeType, name: originalName });
  const attachment = insertRows('task_attachments', {
    id,
    taskId: task.id,
    uploadedBy: actor.id,
    fileName: originalName,
    mimeType,
    sizeBytes: body.byteLength,
    createdAt: nowIso()
  }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.task.attachment_upload', resourceType: 'tasks', resourceId: task.id, next: { attachmentId: id, fileName: originalName }, detail: `Uploaded ${originalName} to task ${task.taskNumber || task.id}.` });
  return taskAttachmentDto(attachment);
}

export function getAccountManagerTaskAttachmentContent(actor, taskId, attachmentId) {
  const task = assertOwnedTask(actor, taskId);
  const attachment = listRows('task_attachments').data.find((item) => String(item.id) === String(attachmentId) && String(item.taskId) === String(task.id));
  if (!attachment) throw accountManagerError('ATTACHMENT_NOT_FOUND', 'Attachment not found.', 404);
  const object = getStorageObject(TASK_ATTACHMENT_STORAGE_BUCKET, attachment.id);
  const match = /^data:(.+);base64,(.+)$/.exec(object?.dataUrl || '');
  if (!match) throw accountManagerError('ATTACHMENT_UNAVAILABLE', 'Attachment content is unavailable.', 409);
  return { body: Buffer.from(match[2], 'base64'), contentType: attachment.mimeType || match[1], fileName: attachment.fileName };
}

export function deleteAccountManagerTaskAttachment(actor, taskId, attachmentId) {
  const task = assertOwnedTask(actor, taskId);
  const attachment = listRows('task_attachments').data.find((item) => String(item.id) === String(attachmentId) && String(item.taskId) === String(task.id));
  if (!attachment) throw accountManagerError('ATTACHMENT_NOT_FOUND', 'Attachment not found.', 404);
  removeStorageObjects(TASK_ATTACHMENT_STORAGE_BUCKET, [attachment.id]);
  deleteRows('task_attachments', [{ column: 'id', value: attachment.id }]);
  recordAccountManagerAction({ actor, action: 'account_manager.task.attachment_delete', resourceType: 'tasks', resourceId: task.id, previous: { attachmentId: attachment.id, fileName: attachment.fileName }, detail: `Removed ${attachment.fileName} from task ${task.taskNumber || task.id}.` });
  return { id: attachment.id };
}

export function listAccountManagerClients(actor, query = {}) {
  const allowed = assignedClientIdSet(actor);
  let clients = listRows('clients').data.filter((client) => allowed.has(String(client.id)));
  if (query.status) clients = clients.filter((client) => normalizeStatusCode(client.status) === normalizeStatusCode(query.status));
  if (query.search) {
    const needle = text(query.search).toLowerCase();
    clients = clients.filter((client) => `${client.name || ''} ${client.clientCode || client.code || ''}`.toLowerCase().includes(needle));
  }
  const events = listRows('events').data;
  const mapped = clients.map((client) => ({
    ...safeClientDto(client),
    activeEvents: events.filter((event) => String(event.clientId) === String(client.id) && !['completed', 'cancelled', 'archived'].includes(normalizeStatusCode(event.status))).length
  }));
  return paginate(mapped, query);
}

export function createAccountManagerClient(actor, payload = {}) {
  if (!isAccountManagerSupervisor(actor)) throw accountManagerError('PERMISSION_DENIED', 'Only Account Manager Admins can create clients.', 403);
  const name = text(payload.name, 180);
  if (!name) throw accountManagerError('VALIDATION_FAILED', 'Client name is required.', 400);
  const code = text(payload.clientCode || payload.code || sequence('CL', 'clients', 'clientCode'), 40).toUpperCase();
  if (listRows('clients').data.some((client) => String(client.clientCode || client.code || '').toUpperCase() === code)) {
    throw accountManagerError('CLIENT_CODE_EXISTS', 'Client code already exists.', 409);
  }
  const timestamp = nowIso();
  const managerId = isAccountManagerSupervisor(actor) && payload.accountManagerUserId ? payload.accountManagerUserId : actor.id;
  assertAssignableAccountManager(managerId);
  const logoUrl = normalizeStoredImage(payload.logoUrl ?? payload.logo ?? payload.imageUrl, 'Client image', {
    createError: (message, status) => accountManagerError('VALIDATION_FAILED', message, status),
  });
  const client = insertRows('clients', {
    name,
    clientCode: code,
    logoUrl,
    logo: logoUrl,
    primaryContact: text(payload.primaryContact, 180),
    contactEmail: text(payload.contactEmail, 254).toLowerCase(),
    contactPhone: text(payload.contactPhone, 60),
    accountManagerUserId: managerId,
    status: normalizeStatusCode(payload.status || 'active'),
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  reconcileAccountManagerAssignment({ actor, resourceType: 'client', resourceId: client.id, clientId: client.id, accountManagerId: managerId, timestamp });
  recordAccountManagerAction({ actor, action: 'account_manager.client.create', resourceType: 'clients', resourceId: client.id, next: safeClientDto(client), detail: `Created client ${client.name}.` });
  return safeClientDto(client);
}

export function getAccountManagerClient(actor, clientId) {
  const client = assertAssignedClient(actor, clientId);
  const events = listRows('events').data.filter((event) => String(event.clientId) === String(client.id) && assignedEventIdSet(actor).has(String(event.id))).map(safeEventDto);
  return { ...safeClientDto(client), events };
}

export function updateAccountManagerClient(actor, clientId, payload = {}) {
  const current = assertAssignedClient(actor, clientId);
  const patch = {};
  for (const [field, max] of [['name', 180], ['primaryContact', 180], ['contactEmail', 254], ['contactPhone', 60]]) {
    if (payload[field] !== undefined) patch[field] = text(payload[field], max);
  }
  if (payload.logoUrl !== undefined || payload.logo !== undefined || payload.imageUrl !== undefined) {
    const logoUrl = normalizeStoredImage(payload.logoUrl ?? payload.logo ?? payload.imageUrl, 'Client image', {
      createError: (message, status) => accountManagerError('VALIDATION_FAILED', message, status),
    });
    patch.logoUrl = logoUrl;
    patch.logo = logoUrl;
  }
  if (payload.status !== undefined) patch.status = normalizeStatusCode(payload.status);
  if (isAccountManagerSupervisor(actor) && payload.accountManagerUserId !== undefined) {
    patch.accountManagerUserId = assertAssignableAccountManager(payload.accountManagerUserId).id;
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported client changes were provided.', 400);
  patch.updatedAt = nowIso();
  const updated = updateRows('clients', [{ column: 'id', value: current.id }], patch).data[0];
  if (patch.accountManagerUserId !== undefined) {
    reconcileAccountManagerAssignment({
      actor,
      resourceType: 'client',
      resourceId: current.id,
      clientId: current.id,
      accountManagerId: updated.accountManagerUserId,
      timestamp: patch.updatedAt
    });
  }
  recordAccountManagerAction({ actor, action: 'account_manager.client.update', resourceType: 'clients', resourceId: current.id, previous: safeClientDto(current), next: safeClientDto(updated), detail: 'Updated assigned client.' });
  return safeClientDto(updated);
}

export function listAccountManagerEvents(actor, query = {}) {
  const allowed = assignedEventIdSet(actor);
  let events = listRows('events').data.filter((event) => allowed.has(String(event.id)));
  if (query.clientId) {
    assertAssignedClient(actor, query.clientId);
    events = events.filter((event) => String(event.clientId) === String(query.clientId));
  }
  if (query.status) events = events.filter((event) => normalizeStatusCode(event.status) === normalizeStatusCode(query.status));
  if (query.search) {
    const needle = text(query.search).toLowerCase();
    events = events.filter((event) => `${event.name || event.eventName || ''} ${event.eventCode || event.code || ''}`.toLowerCase().includes(needle));
  }
  events.sort((a, b) => String(b.eventDate || b.date || '').localeCompare(String(a.eventDate || a.date || '')));
  const clients = listRows('clients').data;
  return paginate(events.map((event) => ({
    ...safeEventDto(event),
    clientName: clients.find((client) => String(client.id) === String(event.clientId))?.name || '',
    brandId: event.brandId || event.brand_id || event.brandName || event.brand_name || clients.find((client) => String(client.id) === String(event.clientId))?.name || null,
    brandName: event.brandName || event.brand_name || event.brand?.name || clients.find((client) => String(client.id) === String(event.clientId))?.name || '',
    place: event.place || event.venue || event.location || ''
  })), query);
}

export function listAccountManagerDepartmentEvents(actor, query = {}) {
  const { eventIds } = accountManagementDepartmentScope();
  let events = listRows('events').data.filter((event) => eventIds.has(String(event.id)));
  if (query.clientId) events = events.filter((event) => String(event.clientId) === String(query.clientId));
  if (query.status) events = events.filter((event) => normalizeStatusCode(event.status) === normalizeStatusCode(query.status));
  if (query.search) {
    const needle = text(query.search).toLowerCase();
    events = events.filter((event) => `${event.name || event.eventName || ''} ${event.eventCode || event.code || ''}`.toLowerCase().includes(needle));
  }
  events.sort((a, b) => String(b.eventDate || b.date || '').localeCompare(String(a.eventDate || a.date || '')));
  const clients = listRows('clients').data;
  return paginate(events.map((event) => ({
    ...safeEventDto(event),
    clientName: clients.find((client) => String(client.id) === String(event.clientId))?.name || '',
    brandId: event.brandId || event.brand_id || event.brandName || event.brand_name || clients.find((client) => String(client.id) === String(event.clientId))?.name || null,
    brandName: event.brandName || event.brand_name || event.brand?.name || clients.find((client) => String(client.id) === String(event.clientId))?.name || '',
    place: event.place || event.venue || event.location || ''
  })), query);
}

export function createAccountManagerEvent(actor, payload = {}) {
  if (!isAccountManagerSupervisor(actor)) throw accountManagerError('PERMISSION_DENIED', 'Only Account Manager Admins can create events.', 403);
  const client = assertAssignedClient(actor, payload.clientId);
  const name = text(payload.name || payload.eventName, 180);
  if (!name) throw accountManagerError('VALIDATION_FAILED', 'Event name is required.', 400);
  const eventDate = optionalDate(payload.eventDate || payload.date, 'eventDate');
  if (!eventDate) throw accountManagerError('VALIDATION_FAILED', 'Event date is required.', 400);
  const timestamp = nowIso();
  const managerId = isAccountManagerSupervisor(actor) && payload.accountManagerUserId ? payload.accountManagerUserId : actor.id;
  assertAssignableAccountManager(managerId);
  const initialStatus = assertWorkflowStatus('event', payload.status || workflowInitial('event'));
  if (!['draft', 'confirmed'].includes(initialStatus)) {
    throw accountManagerError('INVALID_INITIAL_STATUS', 'A new event must be draft or confirmed.', 400);
  }
  const eventCode = text(payload.eventCode || sequence('EVT', 'events', 'eventCode'), 50).toUpperCase();
  if (listRows('events').data.some((item) => String(item.eventCode || item.code || '').toUpperCase() === eventCode)) {
    throw accountManagerError('EVENT_CODE_EXISTS', 'Event code already exists.', 409);
  }
  const event = insertRows('events', {
    eventCode,
    name,
    eventName: name,
    clientId: client.id,
    date: eventDate,
    eventDate,
    endDate: optionalDate(payload.endDate, 'endDate'),
    location: text(payload.location, 300),
    venue: text(payload.venue, 300),
    description: text(payload.description, 5000),
    accountManagerUserId: managerId,
    studioAdminId: payload.studioAdminId || null,
    photographerId: payload.photographerId || null,
    deliveryDeadline: optionalDate(payload.deliveryDeadline || payload.requiredDeliveryDate, 'deliveryDeadline'),
    priority: normalizeStatusCode(payload.priority || 'normal'),
    status: initialStatus,
    oneDriveFolderProvisionStatus: 'pending',
    createdBy: actor.id,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];
  reconcileAccountManagerAssignment({ actor, resourceType: 'event', resourceId: event.id, clientId: client.id, accountManagerId: managerId, timestamp });
  recordAccountManagerAction({ actor, action: 'account_manager.event.create', resourceType: 'events', resourceId: event.id, next: safeEventDto(event), detail: `Created event ${event.name}.` });
  return safeEventDto(event);
}

export function getAccountManagerEvent(actor, eventId) {
  return safeEventDto(assertAssignedEvent(actor, eventId));
}

export function updateAccountManagerEvent(actor, eventId, payload = {}) {
  const current = assertAssignedEvent(actor, eventId);
  const locked = isEventBusinessInformationLocked(current.status || 'draft');
  const businessFields = ['name', 'eventName', 'clientId', 'eventDate', 'date', 'endDate', 'location', 'venue', 'description', 'deliveryDeadline'];
  if (locked && businessFields.some((field) => payload[field] !== undefined)) {
    throw accountManagerError('EVENT_FIELDS_LOCKED', 'Event business information is locked after Studio processing begins.', 409);
  }
  const patch = {};
  if (payload.name !== undefined || payload.eventName !== undefined) {
    patch.name = text(payload.name ?? payload.eventName, 180);
    patch.eventName = patch.name;
  }
  if (payload.clientId !== undefined) { patch.clientId = assertAssignedClient(actor, payload.clientId).id; }
  if (payload.eventDate !== undefined || payload.date !== undefined) {
    patch.eventDate = optionalDate(payload.eventDate ?? payload.date, 'eventDate');
    patch.date = patch.eventDate;
  }
  if (payload.endDate !== undefined) patch.endDate = optionalDate(payload.endDate, 'endDate');
  for (const [field, max] of [['location', 300], ['venue', 300], ['description', 5000]]) if (payload[field] !== undefined) patch[field] = text(payload[field], max);
  if (payload.deliveryDeadline !== undefined) patch.deliveryDeadline = optionalDate(payload.deliveryDeadline, 'deliveryDeadline');
  if (payload.priority !== undefined) patch.priority = normalizeStatusCode(payload.priority);
  if (payload.status !== undefined) patch.status = assertWorkflowTransition('event', current.status || 'draft', payload.status);
  if (isAccountManagerSupervisor(actor) && payload.accountManagerUserId !== undefined) {
    patch.accountManagerUserId = assertAssignableAccountManager(payload.accountManagerUserId).id;
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported event changes were provided.', 400);
  patch.updatedAt = nowIso();
  const updated = updateRows('events', [{ column: 'id', value: current.id }], patch).data[0];
  if (patch.accountManagerUserId !== undefined || patch.clientId !== undefined) {
    reconcileAccountManagerAssignment({
      actor,
      resourceType: 'event',
      resourceId: current.id,
      clientId: updated.clientId,
      accountManagerId: updated.accountManagerUserId,
      timestamp: patch.updatedAt
    });
  }
  recordAccountManagerAction({ actor, action: 'account_manager.event.update', resourceType: 'events', resourceId: current.id, previous: safeEventDto(current), next: safeEventDto(updated), detail: 'Updated assigned event.' });
  return safeEventDto(updated);
}

function publishedMediaRows(actor) {
  const packages = listAccessiblePublishedPackages(actor);
  const packageIds = new Set(packages.map((item) => String(item.id)));
  const versions = listRows('studio_pr_package_versions').data.filter((version) => version.immutable && packageIds.has(String(version.packageId)));
  const versionById = new Map(versions.map((version) => [String(version.id), version]));
  const packageById = new Map(packages.map((item) => [String(item.id), item]));
  return listRows('studio_pr_package_items').data.flatMap((item) => {
    const packageVersion = versionById.get(String(item.packageVersionId));
    if (!packageVersion) return [];
    const mediaVersion = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.mediaVersionId }], single: true }).data;
    const mediaAsset = mediaVersion ? listRows('studio_media_assets', { filters: [{ column: 'id', value: mediaVersion.mediaAssetId }], single: true }).data : null;
    if (!mediaVersion || !mediaAsset) return [];
    const prPackage = packageById.get(String(packageVersion.packageId));
    const publicId = `published:${mediaVersion.id}`;
    return [withAuthorizedMediaActions({
      ...safeMediaVersionDto(mediaVersion, mediaAsset),
      id: publicId,
      mediaVersionId: mediaVersion.id,
      packageItemId: item.id,
      packageId: packageVersion.packageId,
      packageStatus: prPackage?.status,
      source: 'published_package'
    }, prPackage)];
  });
}

function photographerMediaRows(actor, { allowedEventIds = null } = {}) {
  const allowedEvents = allowedEventIds instanceof Set ? allowedEventIds : assignedEventIdSet(actor);
  const requests = new Map(listRows('photographer_upload_requests').data.map((request) => [String(request.id), request]));
  const submissions = new Map(listRows('photographer_submissions').data.map((submission) => [String(submission.id), submission]));
  const submitted = new Set([...submissions.values()].filter((submission) => ['submitted', 'completed'].includes(submission.upload_status)).map((submission) => String(submission.id)));
  return listRows('media_files').data
    .filter((file) => allowedEvents.has(String(file.event_id)) && submitted.has(String(file.submission_id)) && file.upload_status === 'completed')
    .map((file) => {
      const submission = submissions.get(String(file.submission_id));
      const request = requests.get(String(submission?.upload_request_id || ''));
      return withAuthorizedMediaActions({
        id: `raw:${file.id}`,
        mediaFileId: file.id,
        taskId: file.photographer_task_id || request?.photographer_task_id || null,
        eventId: file.event_id,
        fileName: file.original_filename,
        storedFileName: file.stored_filename,
        mediaType: String(file.mime_type || '').startsWith('video/') ? 'video' : 'image',
        mimeType: file.mime_type,
        fileSize: file.file_size_bytes,
        width: file.width || null,
        height: file.height || null,
        category: file.category_key,
        aiCategory: file.ai_category || null,
        aiSuggestedCategory: file.ai_category || null,
        aiConfidence: file.ai_confidence ?? null,
        reviewedCategory: file.reviewed_category || null,
        finalCategory: file.final_category || null,
        reviewStatus: file.review_status || (file.final_category ? 'SEARCHABLE' : file.reviewed_category ? 'REVIEWED' : 'NEEDS_REVIEW'),
        checksum: file.local_sha256 || null,
        source: 'photographer_original',
        status: 'submitted',
        createdAt: file.uploaded_at || file.created_at
      });
    });
}

export function listAccountManagerMedia(actor, query = {}, {
  publishedOnly = false,
  allowedEventIds = null,
  rawEventIds = null
} = {}) {
  const rawScope = rawEventIds instanceof Set ? rawEventIds : allowedEventIds;
  let items = [
    ...publishedMediaRows(actor),
    ...(publishedOnly ? [] : photographerMediaRows(actor, { allowedEventIds: rawScope }))
  ];
  if (allowedEventIds instanceof Set) {
    items = items.filter((item) => allowedEventIds.has(String(item.eventId)));
  }
  const events = new Map(listRows('events').data.map((event) => [String(event.id), event]));
  const clients = new Map(listRows('clients').data.map((client) => [String(client.id), client]));
  items = items.map((item) => {
    const event = events.get(String(item.eventId || '')) || {};
    const client = clients.get(String(event.clientId || item.clientId || '')) || {};
    const eventName = item.eventName || event.name || event.eventName || '';
    const place = item.place || event.place || event.venue || event.location || '';
    const eventDate = item.eventDate || event.eventDate || event.date || '';
    const brandName = item.brandName || event.brandName || event.brand_name || event.brand?.name || client.name || '';
    const brandId = item.brandId || event.brandId || event.brand_id || brandName || null;
    const finalCategory = item.finalCategory || item.reviewedCategory || item.category || item.aiCategory || '';
    const reviewStatus = item.reviewStatus || item.approvalStatus || item.status || 'NEEDS_REVIEW';
    const id = item.id;
    return {
      ...item,
      eventName,
      place,
      eventDate,
      clientName: item.clientName || client.name || '',
      brandId,
      brandName,
      aiCategory: item.aiCategory || item.aiSuggestedCategory || null,
      aiConfidence: item.aiConfidence ?? null,
      finalCategory,
      reviewStatus,
      oneDriveFolderUrl: item.oneDriveFolderUrl || event.oneDriveFolderUrl || '',
      thumbnailUrl: `/api/account-manager/media/${encodeURIComponent(String(id))}/thumbnail?size=medium`,
      previewUrl: `/api/account-manager/media/${encodeURIComponent(String(id))}/preview`
    };
  });
  if (query.eventId) {
    if (allowedEventIds instanceof Set) {
      if (!allowedEventIds.has(String(query.eventId))) throw accountManagerError('EVENT_NOT_FOUND', 'Event not found.', 404);
    } else {
      assertAssignedEvent(actor, query.eventId);
    }
    items = items.filter((item) => String(item.eventId) === String(query.eventId));
  }
  if (query.brandId) items = items.filter((item) => String(item.brandId || '') === String(query.brandId));
  if (query.place) {
    const needle = text(query.place).toLowerCase();
    items = items.filter((item) => String(item.place || '').toLowerCase() === needle);
  }
  if (query.dateFrom) items = items.filter((item) => String(item.eventDate || '').slice(0, 10) >= String(query.dateFrom).slice(0, 10));
  if (query.dateTo) items = items.filter((item) => String(item.eventDate || '').slice(0, 10) <= String(query.dateTo).slice(0, 10));
  if (query.mediaType) items = items.filter((item) => item.mediaType === query.mediaType);
  if (query.category) {
    const category = categoryKey(text(query.category));
    items = items.filter((item) => categoryKey(item.finalCategory || '') === category);
  }
  if (query.reviewStatus) {
    // Accepts a comma-separated allow-list because "final/ready" is spelled
    // differently across the two source rows this list merges: published
    // package items report approvalStatus 'approved', while organized
    // photographer uploads report review_status 'SEARCHABLE' once moved into
    // their final OneDrive folder — there is no single shared terminal value.
    const allowed = new Set(text(query.reviewStatus).toLowerCase().split(',').map((value) => value.trim()).filter(Boolean));
    items = items.filter((item) => allowed.has(String(item.reviewStatus || '').toLowerCase()));
  }
  if (query.source) items = items.filter((item) => item.source === query.source);
  if (query.search) {
    const needle = text(query.search).toLowerCase();
    items = items.filter((item) => [item.fileName, item.originalFileName, item.brandName, item.eventName, item.place, item.eventDate, item.finalCategory, item.mediaType]
      .some((value) => String(value || '').toLowerCase().includes(needle)));
  }
  return paginate(items, query);
}

export function listAccountManagerDepartmentMedia(actor, query = {}) {
  const { eventIds } = accountManagementDepartmentScope();
  return listAccountManagerMedia(actor, query, {
    publishedOnly: false,
    allowedEventIds: eventIds,
    rawEventIds: eventIds
  });
}

export function getAccountManagerDepartmentMedia(actor, mediaId) {
  const { eventIds } = accountManagementDepartmentScope();
  return getAccountManagerMedia(actor, mediaId, { rawEventIds: eventIds });
}

export async function getAccountManagerDepartmentMediaThumbnail(actor, mediaId, size = 'medium', options = {}) {
  const { eventIds } = accountManagementDepartmentScope();
  return getAccountManagerMediaThumbnail(actor, mediaId, size, { ...options, rawEventIds: eventIds });
}

export async function getAccountManagerDepartmentMediaAccess(actor, mediaId, action, options = {}) {
  const { eventIds } = accountManagementDepartmentScope();
  return getAccountManagerMediaAccess(actor, mediaId, action, { ...options, rawEventIds: eventIds });
}

export async function createAccountManagerDepartmentMediaShareLink(actor, mediaId) {
  const { eventIds } = accountManagementDepartmentScope();
  const rawMatch = /^raw:(.+)$/.exec(String(mediaId));
  const record = rawMatch
    ? storageRecordForRawMedia(actor, rawMatch[1], { rawEventIds: eventIds })
    : storageRecordForPublishedMedia(actor, String(mediaId).replace(/^published:/, ''));
  const shareUrl = await createAnonymousViewLink(record.driveId, record.itemId);
  if (!shareUrl) throw accountManagerError('ONEDRIVE_SHARE_LINK_NOT_FOUND', 'Unable to create a public share link.', 404);
  return { shareUrl };
}

export async function createAccountManagerDepartmentEventFolderShareLink(actor, eventId) {
  const { eventIds } = accountManagementDepartmentScope();
  if (!eventIds.has(String(eventId))) throw accountManagerError('EVENT_NOT_FOUND', 'Event not found.', 404);
  const event = listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data;
  if (!event) throw accountManagerError('EVENT_NOT_FOUND', 'Event not found.', 404);

  let driveId = event.oneDriveDriveId || event.one_drive_drive_id || event.driveId || env.microsoft.driveId || '';
  let itemId = event.oneDriveFolderId || event.one_drive_folder_id || event.oneDriveItemId || event.one_drive_item_id || '';

  // Legacy events can predate folder provisioning metadata while their
  // approved photographer files are already organized in OneDrive. In that
  // case, share the real containing folder instead of rejecting the action.
  if (!driveId || !itemId) {
    const storedFile = listRows('media_files').data.find((file) => (
      String(file.event_id || file.eventId || '') === String(eventId)
      && (file.drive_id || file.driveId)
      && (file.parent_drive_item_id || file.parentDriveItemId || file.folder_id || file.folderId)
    ));
    if (storedFile) {
      driveId = storedFile.drive_id || storedFile.driveId || driveId;
      itemId = itemId || storedFile.parent_drive_item_id || storedFile.parentDriveItemId || storedFile.folder_id || storedFile.folderId || '';
    }
  }

  if (driveId && itemId) {
    const shareUrl = await createAnonymousViewLink(driveId, itemId);
    if (shareUrl) return { shareUrl };
  }
  const existingUrl = event.oneDriveFolderUrl || event.one_drive_folder_url || event.oneDriveWebUrl || event.one_drive_web_url || '';
  if (existingUrl) return { shareUrl: existingUrl };
  throw accountManagerError('EVENT_STORAGE_UNAVAILABLE', 'This event does not have a OneDrive folder yet.', 409);
}

const SEMANTIC_SEARCH_MAX_QUERY_LENGTH = 500;

function assertSemanticSearchMediaType(mediaType) {
  const normalized = String(mediaType || 'IMAGE').toUpperCase();
  if (normalized !== 'IMAGE') {
    throw accountManagerError('SEMANTIC_MEDIA_TYPE_UNSUPPORTED', 'Semantic search only supports the Photos media type.', 400);
  }
  return normalized;
}

function cleanSemanticSimilarity(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) {
    throw accountManagerError('SEMANTIC_FILTER_INVALID', 'Minimum similarity must be a number between 0 and 1.', 400);
  }
  return number;
}

function cleanSemanticPage(value) {
  const number = Math.trunc(Number(value));
  return Number.isFinite(number) && number >= 1 ? number : 1;
}

// Natural-language visual search over the same OneDrive-ingested, CLIP-embedded
// photo library Account Manager Admin department search already uses
// (public.media / public.media_embeddings via mediaEmbeddings.repository.js),
// scoped instead to this specific Account Manager's own assignedEventIdSet().
// Embedding-only ranking: never LIKE/ILIKE, filename, caption, or manual-tag
// matching. Approval/organization gating is enforced inside
// buildMediaSemanticSearchSql() itself (media.review_status = 'SEARCHABLE' for
// task-linked media, which photographerOrganization/accountManagerCommercial
// only ever set after the OneDrive move is confirmed) — so a row can only
// reach this function if it is a reviewed, approved, moved photo already
// living in its final 02_Post_Event/Photos folder. Empty query is rejected
// here (browse mode stays on listAccountManagerMedia and never embeds).
export async function searchAccountManagerMediaSemantically(actor, input = {}) {
  const trimmedQuery = String(input.query ?? '').replace(/\s+/g, ' ').trim();
  if (!trimmedQuery) throw accountManagerError('SEMANTIC_QUERY_REQUIRED', 'A semantic search query is required.', 400);
  if (trimmedQuery.length > SEMANTIC_SEARCH_MAX_QUERY_LENGTH) {
    throw accountManagerError('SEMANTIC_QUERY_TOO_LONG', `Search text must be ${SEMANTIC_SEARCH_MAX_QUERY_LENGTH} characters or fewer.`, 400);
  }

  const filters = input.filters && typeof input.filters === 'object' ? input.filters : {};
  assertSemanticSearchMediaType(filters.mediaType);
  if (filters.clientId) assertAssignedClient(actor, filters.clientId);
  if (filters.eventId) assertAssignedEvent(actor, filters.eventId);
  const dateFrom = cleanDate(filters.dateFrom);
  const dateTo = cleanDate(filters.dateTo);
  if (dateFrom && dateTo && dateFrom > dateTo) {
    throw accountManagerError('SEMANTIC_FILTER_INVALID', 'Date from must not be after date to.', 400);
  }
  const minimumSimilarity = cleanSemanticSimilarity(input.minimumSimilarity) ?? env.mediaSearch.minSimilarityDefault;
  const page = cleanSemanticPage(input.page);
  const pageSize = clampLimit(input.pageSize ?? 24);

  // A supervisor's assignedEventIdSet() covers every event; a line Account
  // Manager's is exactly their own assignments — this is the same function
  // assertAssignedEvent()/listAccountManagerMedia() already trust, so there is
  // one authorization rule for "which events can this actor see", not two.
  const eventIds = assignedEventIdSet(actor);
  if (!eventIds.size) {
    return { query: trimmedQuery, model: env.clip.modelVersion, results: [], pagination: { page: 1, pageSize, hasMore: false } };
  }

  const startedAt = performance.now();
  const embeddingStartedAt = performance.now();
  const embedded = await embedText(trimmedQuery);
  const textEmbeddingMs = performance.now() - embeddingStartedAt;

  const candidatePoolSize = Math.min(100, pageSize * page * Math.max(1, env.mediaSearch.candidateMultiplier));
  const vectorStartedAt = performance.now();
  const rows = await searchMediaByEmbeddingForEventScope({
    eventIds: Array.from(eventIds),
    embedding: embedded.embedding,
    embeddingSpace: embedded.embeddingSpace,
    limit: candidatePoolSize,
    clientId: cleanOptional(filters.clientId, 200),
    eventId: cleanOptional(filters.eventId, 200),
    location: cleanOptional(filters.place),
    dateFrom,
    dateTo,
    category: cleanOptional(filters.categoryId || filters.category),
    mediaType: 'photo',
    year: cleanIntegerFilter(filters.year, { min: 1970, max: 2200, label: 'Year' }),
  });
  const vectorSearchMs = performance.now() - vectorStartedAt;

  // Ranked by the existing hybrid vector+metadata weighting (env.mediaSearch),
  // the same scorer every other portal's semantic search already uses — this
  // keeps ranking behavior consistent across the app rather than introducing a
  // second, pure-cosine-only order just for this one surface. The minimum-
  // similarity floor below still filters on raw cosine similarity, not the
  // blended score, so a low-similarity item can never be forced in by
  // metadata token overlap alone.
  const ranked = hybridRank(
    rows.map((row) => toResult(row, actor)),
    trimmedQuery,
    { vector: env.mediaSearch.vectorWeight, metadata: env.mediaSearch.metadataWeight },
  ).filter((item) => item.similarity >= minimumSimilarity);

  const offset = (page - 1) * pageSize;
  const pageItems = ranked.slice(offset, offset + pageSize);
  const hasMore = ranked.length > offset + pageSize;

  console.log(JSON.stringify({
    event: 'account_manager_semantic_media_search_completed',
    actorId: actor?.profileId || actor?.id,
    resultCount: pageItems.length,
    scopedEventCount: eventIds.size,
    embeddingSpace: embedded.embeddingSpace,
    textEmbeddingMs: Math.round(textEmbeddingMs * 100) / 100,
    vectorSearchMs: Math.round(vectorSearchMs * 100) / 100,
    totalMs: Math.round((performance.now() - startedAt) * 100) / 100,
  }));

  return {
    query: trimmedQuery,
    model: embedded.modelVersion,
    modelName: embedded.modelName,
    embeddingSpace: embedded.embeddingSpace,
    results: pageItems.map((item) => ({
      id: item.id,
      clientId: item.client?.id || null,
      eventId: item.event?.id || null,
      clientName: item.client?.name || null,
      eventName: item.event?.name || null,
      eventDate: item.event?.date || null,
      place: item.event?.location || null,
      category: item.category || null,
      mediaType: 'IMAGE',
      thumbnailUrl: item.previewUrl,
      similarity: Math.round(item.similarity * 10000) / 10000,
      finalPath: item.finalPath,
      approvalStatus: item.approvalStatus,
      reviewStatus: 'SEARCHABLE',
    })),
    pagination: { page, pageSize, hasMore },
  };
}

export async function getAccountManagerMediaThumbnail(actor, mediaId, size = 'medium', {
  storageService = new OneDriveStorageService(),
  rawEventIds = null
} = {}) {
  const rawMatch = /^raw:(.+)$/.exec(String(mediaId));
  const record = rawMatch
    ? storageRecordForRawMedia(actor, rawMatch[1], { rawEventIds })
    : storageRecordForPublishedMedia(actor, String(mediaId).replace(/^published:/, ''));
  let sets;
  try {
    sets = await storageService.getThumbnail(record.driveId, record.itemId);
  } catch (error) {
    console.error('OneDrive thumbnail lookup failed.', {
      mediaId: record.mediaId,
      status: error?.status,
      message: error?.message,
    });
    throw accountManagerError('THUMBNAIL_UNAVAILABLE', 'The media thumbnail is temporarily unavailable.', 404);
  }
  const thumbnail = Array.isArray(sets) ? sets[0] : null;
  const requested = String(size || 'medium').toLowerCase();
  return thumbnail?.[requested]?.url || thumbnail?.medium?.url || thumbnail?.small?.url || thumbnail?.large?.url || null;
}

export function getAccountManagerMedia(actor, mediaId, { rawEventIds = null } = {}) {
  const rawMatch = /^raw:(.+)$/.exec(String(mediaId));
  if (rawMatch) {
    const item = photographerMediaRows(actor, { allowedEventIds: rawEventIds }).find((row) => String(row.mediaFileId) === rawMatch[1]);
    if (!item) throw accountManagerError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
    return item;
  }
  const versionId = String(mediaId).replace(/^published:/, '');
  const access = assertAuthorizedMediaVersion(actor, versionId);
  const mediaAsset = listRows('studio_media_assets', { filters: [{ column: 'id', value: access.mediaVersion.mediaAssetId }], single: true }).data;
  return withAuthorizedMediaActions({
    ...safeMediaVersionDto(access.mediaVersion, mediaAsset),
    id: `published:${access.mediaVersion.id}`,
    mediaVersionId: access.mediaVersion.id,
    packageId: access.package.id,
    packageItemId: access.item.id,
    source: 'published_package'
  }, access.package);
}

function storageRecordForRawMedia(actor, rawId, { rawEventIds = null } = {}) {
  const visible = photographerMediaRows(actor, { allowedEventIds: rawEventIds }).find((item) => String(item.mediaFileId) === String(rawId));
  if (!visible) throw accountManagerError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
  const file = listRows('media_files', { filters: [{ column: 'id', value: rawId }], single: true }).data;
  if (!file?.drive_id || !file?.drive_item_id || !file?.parent_drive_item_id) {
    throw accountManagerError('MEDIA_STORAGE_UNAVAILABLE', 'Media storage is not available yet.', 409);
  }
  return {
    mediaId: visible.id,
    driveId: file.drive_id,
    itemId: file.drive_item_id,
    fileName: file.original_filename || file.stored_filename || 'Media item',
    package: null
  };
}

function storageRecordForPublishedMedia(actor, versionId) {
  const access = assertAuthorizedMediaVersion(actor, versionId);
  const mediaAsset = listRows('studio_media_assets', {
    filters: [{ column: 'id', value: access.mediaVersion.mediaAssetId }],
    single: true
  }).data;
  const assetPointsToRequestedVersion = String(mediaAsset?.currentVersionId || '') === String(access.mediaVersion.id);
  const driveId = access.mediaVersion.oneDriveDriveId || access.mediaVersion.driveId
    || (assetPointsToRequestedVersion ? (mediaAsset?.oneDriveDriveId || mediaAsset?.driveId) : null);
  const itemId = access.mediaVersion.oneDriveItemId || access.mediaVersion.itemId
    || (assetPointsToRequestedVersion ? (mediaAsset?.oneDriveItemId || mediaAsset?.itemId) : null);
  if (!driveId || !itemId) {
    throw accountManagerError('MEDIA_STORAGE_UNAVAILABLE', 'Media storage is not available yet.', 409);
  }
  return {
    mediaId: `published:${access.mediaVersion.id}`,
    driveId,
    itemId,
    fileName: access.mediaVersion.fileName || mediaAsset?.originalFileName || 'Media item',
    package: access.package
  };
}

export async function getAccountManagerMediaAccess(actor, mediaId, action, {
  storageService = new OneDriveStorageService(),
  rawEventIds = null
} = {}) {
  const normalizedAction = String(action || '').toLowerCase();
  if (!['preview', 'download'].includes(normalizedAction)) {
    throw accountManagerError('INVALID_MEDIA_ACTION', 'Media action is invalid.', 400);
  }

  const rawMatch = /^raw:(.+)$/.exec(String(mediaId));
  const record = rawMatch
    ? storageRecordForRawMedia(actor, rawMatch[1], { rawEventIds })
    : storageRecordForPublishedMedia(actor, String(mediaId).replace(/^published:/, ''));

  if (record.package) {
    if (packageHasExpired(record.package)) throw accountManagerError('PACKAGE_EXPIRED', 'This published package has expired.', 410);
    if (normalizedAction === 'preview' && record.package.allowPreview === false) {
      throw accountManagerError('MEDIA_PREVIEW_DISABLED', 'Preview is not enabled for this package.', 403);
    }
    if (normalizedAction === 'download' && record.package.allowDownload !== true) {
      throw accountManagerError('MEDIA_DOWNLOAD_DISABLED', 'Download is not enabled for this package.', 403);
    }
  }

  let temporaryUrl;
  try {
    temporaryUrl = await storageService.getPreview(record.driveId, record.itemId);
  } catch (error) {
    console.error('OneDrive preview lookup failed.', {
      mediaId: record.mediaId,
      driveId: record.driveId,
      itemId: record.itemId,
      status: error?.status,
      message: error?.message,
    });
    throw accountManagerError('MEDIA_ACCESS_UNAVAILABLE', 'The media provider is temporarily unavailable.', 503);
  }
  if (!temporaryUrl) throw accountManagerError('MEDIA_ACCESS_UNAVAILABLE', 'The media provider did not return an access reference.', 503);

  recordAccountManagerAction({
    actor,
    action: `account_manager.media.${normalizedAction}`,
    resourceType: 'media',
    resourceId: record.mediaId,
    next: { packageId: record.package?.id || null, fileName: record.fileName },
    detail: `${normalizedAction === 'download' ? 'Downloaded' : 'Previewed'} authorized media.`
  });
  return { url: temporaryUrl, mediaId: record.mediaId };
}

export function getAccountManagerNavigationSummary(actor) {
  const tasks = ownedTasks(actor).map(safeTaskDto);
  const now = new Date();
  const packages = listAccessiblePublishedPackages(actor);
  const requests = listRows('studio_requests').data.filter((request) => {
    const delegatedAccountManagers = new Set((request.delegatedAccountManagerIds || []).map(String));
    return isAccountManagerSupervisor(actor) || String(request.createdBy) === String(actor.id) || delegatedAccountManagers.has(String(actor.id));
  });
  const updates = listRows('photo_update_requests').data.filter((request) => isAccountManagerSupervisor(actor) || String(request.createdBy ?? request.requestedByUserId) === String(actor.id));
  const feedback = listRows('package_feedback').data.filter((item) => String(item.authorId) === String(actor.id) || isAccountManagerSupervisor(actor));
  const photographerTasks = listRows('photographer_tasks').data.filter((task) => isAccountManagerSupervisor(actor) || String(task.assignedBy ?? task.createdBy) === String(actor.id));
  const requestIds = new Set(requests.map((request) => String(request.id)));
  const conversations = listRows('request_conversations').data.filter((conversation) => requestIds.has(String(conversation.requestId)));
  const conversationIds = new Set(conversations.map((conversation) => String(conversation.id)));
  const requestsWithConversations = new Set(conversations.map((conversation) => String(conversation.requestId)));
  const unreadRequestActivity = listRows('request_messages').data.filter((message) => conversationIds.has(String(message.conversationId)) && String(message.senderId || '') !== String(actor.id) && !(message.readBy || []).map(String).includes(String(actor.id))).length + listRows('shared_request_messages').data.filter((message) => requestIds.has(String(message.requestId)) && !requestsWithConversations.has(String(message.requestId)) && message.visibility === 'shared_with_account_manager' && !(message.readBy || []).map(String).includes(String(actor.id))).length;
  const unreadNotifications = listRows('notifications').data.filter((notification) => String(notification.userId) === String(actor.id) && !notification.readAt && !notification.dismissedAt).length;
  const newFeedbackResponses = feedback.filter((item) => (
    normalizeStatusCode(item.status) === 'studio_responded'
    && !(item.readBy || []).map(String).includes(String(actor.id))
  )).length;
  return {
    activeTasks: tasks.filter((task) => ACTIVE_TASK_STATUSES.has(task.status)).length,
    overdueTasks: tasks.filter((task) => ACTIVE_TASK_STATUSES.has(task.status) && task.dueDate && new Date(`${task.dueDate}T23:59:59Z`) < now).length,
    newPublishedPackages: packages.filter((item) => item.status === 'published_to_account_manager' && !item.firstViewedAt).length,
    packagesWaitingReview: packages.filter((item) => REVIEWABLE_PACKAGE_STATUSES.has(item.status) && !packageHasExpired(item)).length,
    activeStudioRequests: requests.filter((item) => !['completed', 'closed', 'cancelled', 'archived'].includes(normalizeStatusCode(item.status))).length,
    studioRequestsNeedInfo: requests.filter((item) => ['waiting_for_account_manager', 'waiting_for_information'].includes(normalizeStatusCode(item.status))).length,
    openPhotoUpdates: updates.filter((item) => !['completed', 'cancelled', 'archived'].includes(normalizeStatusCode(item.status))).length,
    photoUpdatesWaitingConfirmation: updates.filter((item) => ['updated_version_ready', 'ready_for_review', 'account_manager_reviewing'].includes(normalizeStatusCode(item.status))).length,
    unresolvedFeedback: feedback.filter((item) => !['resolved', 'cancelled'].includes(normalizeStatusCode(item.status))).length,
    newFeedbackResponses,
    newStudioResponses: newFeedbackResponses,
    activePhotographerTasks: photographerTasks.filter((item) => !['completed', 'cancelled', 'archived'].includes(normalizeStatusCode(item.status))).length,
    overduePhotographerTasks: photographerTasks.filter((item) => {
      if (['completed', 'cancelled', 'archived'].includes(normalizeStatusCode(item.status))) return false;
      const deadline = Date.parse(item.uploadDeadline || item.deadline || '');
      return Number.isFinite(deadline) && deadline < now.getTime();
    }).length,
    unreadRequestActivity,
    unreadNotifications
  };
}

function buildDashboardWorkItems({ actor, events, clients, packages, requests, photoUpdates, photographerTasks, uploadProgress, proposals, users, now }) {
  const clientById = new Map(clients.map((client) => [String(client.id), client]));
  const closed = new Set(['approved', 'delivered', 'completed']);
  const excluded = new Set(['cancelled', 'archived']);
  return events.map((event) => {
    const eventPackages = packages.filter((item) => String(item.eventId) === String(event.id));
    const eventRequests = requests.filter((item) => String(item.eventId) === String(event.id));
    const eventPhotoUpdates = photoUpdates.filter((item) => String(item.eventId) === String(event.id));
    const eventPhotographerTasks = photographerTasks.filter((item) => String(item.eventId) === String(event.id));
    const eventUploads = uploadProgress.filter((item) => String(item.eventId) === String(event.id));
    const eventProposals = proposals.filter((item) => String(item.eventId) === String(event.id));
    const prPackage = latestRecord(eventPackages, ['updatedAt', 'updated_at', 'publishedAt', 'createdAt', 'created_at']);
    const studioRequest = latestRecord(eventRequests);
    const photoUpdate = latestRecord(eventPhotoUpdates);
    const photographerTask = latestRecord(eventPhotographerTasks);
    const upload = latestRecord(eventUploads);
    const proposal = latestRecord(eventProposals);
    const eventStatus = normalizeStatusCode(event.status);
    const packageStatus = normalizeStatusCode(prPackage?.status);
    const requestStatus = normalizeStatusCode(studioRequest?.status);
    const updateStatus = normalizeStatusCode(photoUpdate?.status);
    const taskStatus = normalizeStatusCode(photographerTask?.status);
    const uploadStatus = normalizeStatusCode(upload?.status);
    const eventClosed = ['completed', 'delivered'].includes(eventStatus) || packageStatus === 'delivered';
    const eventExcluded = excluded.has(eventStatus);
    const uploadFailed = Boolean(upload?.failedFiles) || uploadStatus === 'failed';
    const openPhotoUpdate = photoUpdate && ![...closed, ...excluded].includes(updateStatus);
    const packageNeedsReview = prPackage && REVIEWABLE_PACKAGE_STATUSES.has(packageStatus) && !packageHasExpired(prPackage);
    const studioNeedsInformation = requestStatus === 'waiting_for_account_manager';
    const studioActive = studioRequest && ![...closed, ...excluded].includes(requestStatus);
    const uploadActive = upload && !['completed', 'submitted', ...excluded].includes(uploadStatus);
    const photographerActive = photographerTask && ![...closed, ...excluded].includes(taskStatus);

    let stage = 'event_setup';
    let status = event.status || 'draft';
    let action = { type: 'view_event', href: `/account-manager/events/${encodeURIComponent(String(event.id))}` };
    let responsibleId = event.accountManagerUserId || actor.id;

    if (eventClosed) {
      stage = packageStatus === 'delivered' || eventStatus === 'delivered' ? 'delivered' : 'approved';
      status = stage;
    } else if (uploadFailed) {
      stage = 'photographer_upload_failed';
      status = 'failed';
      action = { type: 'view_upload', href: upload.href };
      responsibleId = photographerTask?.photographerId || photographerTask?.assignedPhotographerId || event.photographerId || actor.id;
    } else if (openPhotoUpdate) {
      stage = 'photo_update_in_progress';
      status = photoUpdate.status;
      action = { type: 'view_photo_update', href: `/account-manager/photo-updates/${encodeURIComponent(String(photoUpdate.id))}` };
      responsibleId = studioRequest?.assignedStudioAdminId || event.studioAdminId || actor.id;
    } else if (packageNeedsReview) {
      stage = 'waiting_for_account_manager_review';
      status = 'waiting_for_account_manager';
      action = { type: 'review_package', href: `/account-manager/packages/${encodeURIComponent(String(prPackage.id))}` };
      responsibleId = actor.id;
    } else if (studioNeedsInformation) {
      stage = 'waiting_for_account_manager';
      status = studioRequest.status;
      action = { type: 'open_studio_request', href: `/account-manager/studio-requests/${encodeURIComponent(String(studioRequest.id))}` };
      responsibleId = actor.id;
    } else if (studioActive) {
      stage = 'studio_in_progress';
      status = studioRequest.status;
      action = { type: 'open_studio_request', href: `/account-manager/studio-requests/${encodeURIComponent(String(studioRequest.id))}` };
      responsibleId = studioRequest.assignedStudioAdminId || event.studioAdminId || actor.id;
    } else if (uploadActive) {
      stage = 'photographer_uploading';
      status = upload.status;
      action = { type: 'view_upload', href: upload.href };
      responsibleId = photographerTask?.photographerId || photographerTask?.assignedPhotographerId || event.photographerId || actor.id;
    } else if (photographerActive) {
      stage = 'awaiting_photographer_upload';
      status = photographerTask.status;
      action = { type: 'view_photographer_task', href: `/account-manager/photographer-tasks/${encodeURIComponent(String(photographerTask.id))}` };
      responsibleId = photographerTask.photographerId || photographerTask.assignedPhotographerId || event.photographerId || actor.id;
    } else if (prPackage && ['approved_by_account_manager'].includes(packageStatus)) {
      stage = 'ready_for_delivery';
      status = 'approved';
      action = { type: 'open_package', href: `/account-manager/packages/${encodeURIComponent(String(prPackage.id))}` };
    }

    const milestones = [
      true,
      Boolean(photographerTask || upload || !['draft', 'confirmed'].includes(eventStatus)),
      Boolean(upload && ['completed', 'submitted'].includes(uploadStatus)) || Number(upload?.completedFiles || 0) > 0,
      Boolean(studioRequest),
      Boolean(studioRequest && !['draft', 'submitted'].includes(requestStatus)),
      Boolean(prPackage),
      Boolean(prPackage && ['approved_by_account_manager', 'delivered'].includes(packageStatus)) || eventClosed
    ];
    const completedSteps = milestones.filter(Boolean).length;
    const deadline = prPackage?.deadline || studioRequest?.deadline || event.deliveryDeadline || event.eventDate || null;
    const deadlineTime = Date.parse(deadline || '');
    const overdue = !eventClosed && Number.isFinite(deadlineTime) && deadlineTime < now;
    const needsAttention = overdue || uploadFailed || packageNeedsReview || studioNeedsInformation || normalizeStatusCode(event.priority) === 'urgent';
    const priority = [event.priority, prPackage?.priority, studioRequest?.priority, photoUpdate?.priority, photographerTask?.priority]
      .filter(Boolean)
      .sort((left, right) => priorityWeight(right) - priorityWeight(left))[0] || 'normal';
    const updatedAt = [event.updatedAt, studioRequest?.updatedAt, prPackage?.updatedAt, photoUpdate?.updatedAt, photographerTask?.updatedAt, upload?.updatedAt]
      .map(dashboardDate).filter(Boolean).sort().at(-1) || dashboardDate(event.eventDate);

    return {
      id: event.id,
      clientId: event.clientId,
      clientName: clientById.get(String(event.clientId))?.name || '',
      eventId: event.id,
      eventName: event.name,
      eventDate: event.eventDate,
      stage,
      responsible: dashboardUser(responsibleId, users, { id: actor.id, name: actor.name, initials: actor.initials, role: actor.role }),
      completedSteps,
      totalSteps: milestones.length,
      priority,
      deadline,
      status,
      overdue,
      needsAttention,
      category: eventExcluded ? eventStatus : eventClosed ? 'completed' : needsAttention ? 'needs_attention' : 'active',
      action,
      updatedAt,
      related: {
        packageId: prPackage?.id || null,
        studioRequestId: studioRequest?.id || null,
        photoUpdateId: photoUpdate?.id || null,
        photographerTaskId: photographerTask?.id || null,
        uploadId: upload?.id || null,
        proposalId: proposal?.id || null
      }
    };
  });
}

function buildResponsibilityCards(activeWork) {
  const people = new Map();
  for (const item of activeWork.filter((work) => ['active', 'needs_attention'].includes(work.category))) {
    if (!item.responsible?.id) continue;
    const key = String(item.responsible.id);
    const current = people.get(key) || { ...item.responsible, activeItems: 0, attentionItems: 0, href: item.action?.href || '/account-manager/tasks' };
    current.activeItems += 1;
    current.attentionItems += item.needsAttention ? 1 : 0;
    if (item.needsAttention) current.href = item.action?.href || current.href;
    people.set(key, current);
  }
  return [...people.values()]
    .sort((left, right) => right.attentionItems - left.attentionItems || right.activeItems - left.activeItems || left.name.localeCompare(right.name))
    .slice(0, 2);
}

export function getAccountManagerDashboard(actor) {
  const navigation = getAccountManagerNavigationSummary(actor);
  const events = listAccountManagerEvents(actor, { pageSize: 100 }).items;
  const scopedEventIds = new Set(events.map((event) => String(event.id)));
  const clients = listAccountManagerClients(actor, { pageSize: 100 }).items;
  const packages = listAccessiblePublishedPackages(actor).sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
  const requests = listRows('studio_requests').data.filter((request) => (
    isAccountManagerSupervisor(actor)
    || String(request.createdBy) === String(actor.id)
    || (request.delegatedAccountManagerIds || []).map(String).includes(String(actor.id))
  )).map(safeStudioRequestDto);
  const feedback = listRows('package_feedback').data.filter((item) => isAccountManagerSupervisor(actor) || String(item.authorId) === String(actor.id));
  const photoUpdates = listRows('photo_update_requests').data.filter((request) => isAccountManagerSupervisor(actor) || String(request.createdBy ?? request.requestedByUserId) === String(actor.id));
  const photographerTasks = listRows('photographer_tasks').data.filter((task) => isAccountManagerSupervisor(actor) || String(task.assignedBy ?? task.createdBy) === String(actor.id));
  const proposals = listRows('proposals').data.filter((proposal) => isAccountManagerSupervisor(actor) || String(proposal.ownerId) === String(actor.id));
  const users = listRows('users').data.filter((user) => !user.disabled);
  const uploadRequests = listRows('photographer_upload_requests').data.filter((request) => (
    scopedEventIds.has(String(request.event_id))
    && (isAccountManagerSupervisor(actor) || String(request.created_by) === String(actor.id))
  ));
  const submissions = listRows('photographer_submissions').data;
  const uploadFiles = listRows('media_files').data;
  const tasks = listAccountManagerTasks(actor, { section: 'active', pageSize: 100 }).active;
  const now = Date.now();
  const weekFromNow = now + 7 * 24 * 60 * 60 * 1000;
  const closedEventStatuses = new Set(['delivered', 'completed', 'cancelled', 'archived']);
  const upcomingEvents = events.filter((event) => {
    const time = Date.parse(`${event.eventDate}T00:00:00Z`);
    return time >= now && time <= now + 30 * 24 * 60 * 60 * 1000;
  }).slice(0, 8).map((event) => ({
    ...event,
    resourceType: 'events',
    resourceId: event.id,
    href: `/account-manager/events/${encodeURIComponent(String(event.id))}`
  }));

  const photographerUploadProgress = uploadRequests.map((request) => {
    const submission = submissions.find((item) => String(item.upload_request_id) === String(request.id));
    const files = submission
      ? uploadFiles.filter((item) => String(item.submission_id) === String(submission.id) && !item.superseded_at && !String(item.upload_status || '').startsWith('superseded_'))
      : [];
    const failedFiles = files.filter((file) => ['failed', 'verification_failed'].includes(normalizeStatusCode(file.upload_status))).length;
    const completedFiles = files.filter((file) => normalizeStatusCode(file.upload_status) === 'completed').length;
    return {
      id: request.id,
      eventId: request.event_id || null,
      clientId: request.client_id || null,
      resourceType: 'photographer_upload_requests',
      resourceId: request.id,
      href: `/account-manager/photographer-uploads/${encodeURIComponent(String(request.id))}`,
      title: request.batch_name || request.submission_code || 'Photographer upload',
      description: request.photographer_name || '',
      status: submission?.upload_status || request.status,
      totalFiles: files.length,
      completedFiles,
      failedFiles,
      percentage: files.length ? Math.floor((completedFiles / files.length) * 100) : 0,
      updatedAt: submission?.completed_at || submission?.started_at || request.started_at || request.created_at || null
    };
  }).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  const failedUploads = photographerUploadProgress.filter((item) => item.failedFiles > 0 || normalizeStatusCode(item.status) === 'failed');

  const deliveryDeadlines = events
    .map((event) => ({ event, time: Date.parse(event.deliveryDeadline || '') }))
    .filter(({ event, time }) => Number.isFinite(time) && !closedEventStatuses.has(normalizeStatusCode(event.status)))
    .sort((left, right) => left.time - right.time)
    .map(({ event, time }) => ({
      id: event.id,
      resourceType: 'events',
      resourceId: event.id,
      href: `/account-manager/events/${encodeURIComponent(String(event.id))}`,
      title: event.name,
      description: event.deliveryDeadline,
      deadline: event.deliveryDeadline,
      status: time < now ? 'overdue' : 'upcoming'
    }));
  const overdueDeliveries = deliveryDeadlines.filter((item) => Date.parse(item.deadline) < now);
  const deliveriesDueThisWeek = deliveryDeadlines.filter((item) => {
    const time = Date.parse(item.deadline);
    return time >= now && time <= weekFromNow;
  });
  const overduePhotographerTasks = photographerTasks.filter((task) => {
    if (['completed', 'cancelled', 'archived'].includes(normalizeStatusCode(task.status))) return false;
    const deadline = Date.parse(task.uploadDeadline || task.deadline || '');
    return Number.isFinite(deadline) && deadline < now;
  });
  const urgentPhotoUpdates = photoUpdates.filter((request) => (
    normalizeStatusCode(request.priority) === 'urgent'
    && !['approved', 'completed', 'cancelled', 'archived'].includes(normalizeStatusCode(request.status))
  ));
  const feedbackResponses = feedback.filter((item) => normalizeStatusCode(item.status) === 'studio_responded');
  const nearTermEvents = upcomingEvents.filter((event) => Date.parse(`${event.eventDate}T00:00:00Z`) <= weekFromNow);
  const urgencyOrder = {
    overdue_client_delivery: 0,
    overdue_photographer_task: 0,
    overdue_task: 0,
    failed_photographer_upload: 1,
    package_review: 2,
    urgent_photo_update: 2,
    studio_request_information: 3,
    feedback_response: 3,
    upcoming_event_deadline: 4
  };
  const attention = [
    ...overdueDeliveries.map((item) => ({ ...item, type: 'overdue_client_delivery', priority: 'urgent' })),
    ...packages.filter((item) => REVIEWABLE_PACKAGE_STATUSES.has(normalizeStatusCode(item.status)) && !packageHasExpired(item)).map((item) => ({ type: 'package_review', resourceId: item.id, title: item.name, priority: 'high', deadline: item.deadline || null, href: `/account-manager/packages/${item.id}` })),
    ...requests.filter((item) => normalizeStatusCode(item.status) === 'waiting_for_account_manager').map((item) => ({ type: 'studio_request_information', resourceId: item.id, title: item.title, priority: 'high', deadline: item.deadline || null, href: `/account-manager/studio-requests/${item.id}?tab=conversation` })),
    ...failedUploads.map((item) => ({ ...item, type: 'failed_photographer_upload', priority: 'high' })),
    ...urgentPhotoUpdates.map((item) => ({ type: 'urgent_photo_update', resourceId: item.id, title: item.requestNumber || item.reason || 'Photo update', priority: 'high', deadline: item.deadline || null, href: `/account-manager/photo-updates/${item.id}` })),
    ...overduePhotographerTasks.map((item) => ({ type: 'overdue_photographer_task', resourceId: item.id, title: item.title, priority: 'high', deadline: item.uploadDeadline || item.deadline || null, href: `/account-manager/photographer-tasks/${item.id}?tab=uploads` })),
    ...nearTermEvents.map((item) => ({ ...item, type: 'upcoming_event_deadline', priority: 'normal', deadline: item.eventDate })),
    ...feedbackResponses.map((item) => ({ type: 'feedback_response', resourceId: item.id, title: text(item.comment || 'Feedback response', 180), priority: item.priority || 'normal', href: `/account-manager/feedback/${item.id}` })),
    ...tasks.filter((task) => task.dueDate && Date.parse(`${task.dueDate}T23:59:59Z`) < now).map((task) => ({ type: 'overdue_task', resourceId: task.id, title: task.title, priority: 'urgent', deadline: task.dueDate, href: `/account-manager/tasks/${task.id}` }))
  ].sort((left, right) => (
    (urgencyOrder[left.type] ?? 99) - (urgencyOrder[right.type] ?? 99)
    || String(left.deadline || '9999').localeCompare(String(right.deadline || '9999'))
  )).slice(0, 12).map((item) => ({ ...item, urgencyRank: urgencyOrder[item.type] ?? 99 }));
  const operationalActivity = buildOperationalActivity(events, requests, packages);
  const activeWork = buildDashboardWorkItems({
    actor,
    events,
    clients,
    packages,
    requests,
    photoUpdates,
    photographerTasks,
    uploadProgress: photographerUploadProgress,
    proposals,
    users,
    now
  });
  const workflowDistribution = Object.entries(activeWork.reduce((counts, item) => {
    if (!['cancelled', 'archived'].includes(item.category)) counts[item.stage] = (counts[item.stage] || 0) + 1;
    return counts;
  }, {})).map(([status, count]) => ({ status, count }));
  const responsiblePeople = buildResponsibilityCards(activeWork);
  const continueWorking = attention[0] || (tasks[0] ? { type: 'task', resourceId: tasks[0].id, title: tasks[0].title, href: `/account-manager/tasks/${tasks[0].id}` } : null);
  return {
    profile: {
      id: actor.id,
      name: actor.name,
      initials: actor.initials || String(actor.name || 'AM').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase(),
      role: actor.role,
      roleLabel: getRoleConfig(actor.role)?.label || actor.role,
      department: actor.department || 'account_management',
      email: actor.email,
      phoneExtension: actor.phoneExtension || actor.extension || null,
      avatarUrl: actor.avatarUrl || actor.avatar || null,
      availability: actor.availability || 'available'
    },
    metrics: {
      activeClients: clients.filter((client) => normalizeStatusCode(client.status) === 'active').length,
      activeEvents: activeWork.filter((item) => ['active', 'needs_attention'].includes(item.category)).length,
      packagesWaitingReview: navigation.packagesWaitingReview,
      openStudioRequests: navigation.activeStudioRequests,
      openPhotoUpdates: navigation.openPhotoUpdates,
      proposalsInProgress: proposals.filter((proposal) => !['approved', 'completed', 'delivered', 'cancelled', 'archived'].includes(normalizeStatusCode(proposal.status))).length,
      deliveriesThisWeek: deliveriesDueThisWeek.length,
      failedPhotographerUploads: failedUploads.length
    },
    summary: {
      activeClients: clients.filter((client) => client.status === 'active').length,
      activeEvents: activeWork.filter((item) => ['active', 'needs_attention'].includes(item.category)).length,
      upcomingEvents: upcomingEvents.length,
      activeStudioRequests: navigation.activeStudioRequests,
      packagesWaitingReview: navigation.packagesWaitingReview,
      openPhotoUpdates: navigation.openPhotoUpdates,
      activePhotographerTasks: navigation.activePhotographerTasks,
      photographerTasks: navigation.activePhotographerTasks,
      overdueItems: navigation.overdueTasks + overdueDeliveries.length + overduePhotographerTasks.length,
      unreadFeedback: navigation.unresolvedFeedback,
      failedPhotographerUploads: failedUploads.length,
      deliveriesDueThisWeek: deliveriesDueThisWeek.length,
      unreadNotifications: navigation.unreadNotifications
    },
    attention,
    attentionItems: attention,
    operationalActivity,
    operationalTrends: buildOperationalTrends(operationalActivity),
    responsiblePeople,
    activeWork,
    workflowDistribution,
    filterOptions: {
      clients: clients.map((client) => ({ id: client.id, name: client.name })),
      events: events.map((event) => ({ id: event.id, clientId: event.clientId, name: event.name })),
      statuses: [...new Set(activeWork.map((item) => item.stage))]
    },
    upcomingEvents,
    publishedPackages: packages.slice(0, 6).map((item) => ({
      id: item.id,
      resourceType: 'studio_pr_packages',
      resourceId: item.id,
      href: `/account-manager/packages/${encodeURIComponent(String(item.id))}`,
      name: item.name,
      status: item.status,
      publishedAt: item.publishedAt,
      eventId: item.eventId,
      clientId: item.clientId
    })),
    studioRequests: requests
      .filter((item) => !['completed', 'cancelled', 'archived'].includes(item.status))
      .slice(0, 6)
      .map((item) => ({ ...item, resourceType: 'studio_requests', resourceId: item.id, href: `/account-manager/studio-requests/${encodeURIComponent(String(item.id))}` })),
    photographerUploadProgress: photographerUploadProgress.slice(0, 8),
    recentFeedback: feedback
      .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
      .slice(0, 6)
      .map((item) => ({
        id: item.id,
        resourceType: 'package_feedback',
        resourceId: item.id,
        href: `/account-manager/feedback/${encodeURIComponent(String(item.id))}`,
        title: text(item.comment || 'Package feedback', 180),
        status: item.status,
        priority: item.priority,
        createdAt: item.createdAt || item.created_at || null
      })),
    recentActivity: listRows('audit_log').data
      .filter((entry) => String(entry.actorUserId) === String(actor.id))
      .sort((a, b) => String(b.occurredAt || b.created_at).localeCompare(String(a.occurredAt || a.created_at)))
      .map(safeAccountManagerActivity)
      .filter(Boolean)
      .slice(0, 8),
    deliveryDeadlines: deliveryDeadlines.slice(0, 8),
    announcements: [],
    continueWorking
  };
}

export function getAccountManagerEventWorkspace(actor, eventId) {
  const event = assertAssignedEvent(actor, eventId);
  const media = listAccountManagerMedia(actor, { eventId, pageSize: 100 }).items;
  const studioRequests = listRows('studio_requests').data.filter((request) => String(request.eventId) === String(event.id) && (isAccountManagerSupervisor(actor) || String(request.createdBy) === String(actor.id))).map(safeStudioRequestDto);
  const packages = listAccessiblePublishedPackages(actor).filter((item) => String(item.eventId) === String(event.id)).map((item) => ({ id: item.id, name: item.name, status: item.status, publishedAt: item.publishedAt, currentVersionId: item.currentVersionId }));
  const photographerTasks = listRows('photographer_tasks').data.filter((task) => String(task.eventId) === String(event.id) && (isAccountManagerSupervisor(actor) || String(task.assignedBy ?? task.createdBy) === String(actor.id)));
  const feedback = listRows('package_feedback').data.filter((item) => packages.some((prPackage) => String(prPackage.id) === String(item.publishedPackageId)));
  const proposals = listRows('proposals').data.filter((proposal) => String(proposal.eventId) === String(event.id) && (isAccountManagerSupervisor(actor) || String(proposal.ownerId) === String(actor.id)));
  const photoUpdateIds = new Set(listRows('photo_update_requests').data.filter((request) => String(request.eventId) === String(event.id)).map((request) => String(request.id)));
  const allowedActivityResources = new Set([
    `events/${event.id}`,
    ...studioRequests.map((request) => `studio_requests/${request.id}`),
    ...packages.map((prPackage) => `studio_pr_packages/${prPackage.id}`),
    ...photographerTasks.map((task) => `photographer_tasks/${task.id}`),
    ...feedback.map((item) => `package_feedback/${item.id}`),
    ...proposals.map((proposal) => `proposals/${proposal.id}`),
    ...media.flatMap((item) => [`media/${item.id}`, item.mediaVersionId ? `media/published:${item.mediaVersionId}` : null]).filter(Boolean),
    ...[...photoUpdateIds].map((id) => `photo_update_requests/${id}`)
  ]);
  const activity = listRows('audit_log').data
    .filter((entry) => allowedActivityResources.has(String(entry.resource || '')))
    .sort((a, b) => String(b.occurredAt || b.created_at).localeCompare(String(a.occurredAt || a.created_at)))
    .map(safeAccountManagerActivity)
    .filter(Boolean)
    .slice(0, 50);
  return { event: safeEventDto(event), media, studioRequests, packages, photographerTasks, feedback, proposals, activity };
}
