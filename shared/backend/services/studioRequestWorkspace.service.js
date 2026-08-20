import { getDatabasePool } from '../db/client.js';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { normalizeStatusCode } from './accountManagerWorkflow.service.js';
import { createNotification } from './notification.service.js';
import { createStudioAdminTask, listStudioAdminTasks } from './studioAdmin.service.js';
import { createProductionTask, listProductionTasksByRequest } from './productionTaskWorkflow.service.js';
import { createStudioPackage, listStudioPackagesForRequest, sendStudioPackageToAccountManager } from './studioPortal.service.js';
import { ensureStudioRequestTicket } from './studioRequestTicketBridge.service.js';
import { assignRequestEmployee, changeRequestStatus } from './requestConversation.service.js';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function nowIso() { return new Date().toISOString(); }
function lifecycleStatus(value) { const status = normalizeStatusCode(value); return ({ draft: 'new', submitted: 'new', received_by_studio: 'new', waiting_for_account_manager: 'waiting_for_information', waiting_for_review: 'ready_for_account_manager_review', ready_for_review: 'ready_for_account_manager_review', completed: 'closed', archived: 'closed' })[status] || status; }

function getStudioRequestOrThrow(requestId) {
  const request = listRows('studio_requests', { filters: [{ column: 'id', value: requestId }], single: true }).data;
  if (!request) throw createError('Studio request not found.', 404);
  return request;
}

function clientName(clientId) {
  return listRows('clients', { filters: [{ column: 'id', value: clientId }], single: true }).data?.name || '';
}

function eventName(eventId) {
  return listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data?.name || '';
}

function userName(userId) {
  const user = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
  return user?.name || user?.username || '';
}

function linkedTicket(request) {
  if (request.studioTicketId) {
    const byId = listRows('studio_tickets', { filters: [{ column: 'id', value: request.studioTicketId }], single: true }).data;
    if (byId) return byId;
  }
  return listRows('studio_tickets').data.find((ticket) => (
    ticket.bridgeSource === 'account_manager_studio_request' && String(ticket.accountManagerRequestId || '') === String(request.id)
  )) || null;
}

async function tasksForRequest(requestId) {
  if (getDatabasePool()) {
    try {
      const tasks = await listProductionTasksByRequest(requestId);
      if (tasks.length) return tasks;
    } catch {
      // fall through to the legacy JSON task list below
    }
  }
  return listStudioAdminTasks().filter((task) => String(task.sourceRequestId || '') === String(requestId));
}

function taskProgress(tasks) {
  const total = tasks.length;
  const completed = tasks.filter((task) => ['completed', 'approved'].includes(task.status)).length;
  return { total, completed, percent: total ? Math.round((completed / total) * 100) : 0 };
}

function isOverdue(request) {
  if (!request.deadline || ['completed', 'cancelled', 'archived'].includes(request.status)) return false;
  return new Date(request.deadline).getTime() < Date.now();
}

function requestSummary(request, tasks, packages) {
  const progress = taskProgress(tasks);
  const currentPackage = packages.at(-1) || null;
  return {
    id: request.id,
    requestNumber: request.requestNumber,
    title: request.title,
    requestType: request.requestType,
    clientId: request.clientId,
    clientName: clientName(request.clientId),
    eventId: request.eventId,
    eventName: eventName(request.eventId),
    accountManagerId: request.createdBy,
    accountManagerName: userName(request.createdBy),
    priority: request.priority,
    status: lifecycleStatus(request.status),
    submittedAt: request.submittedAt,
    createdAt: request.createdAt,
    deadline: request.deadline,
    overdue: isOverdue(request),
    taskProgress: progress,
    currentVersion: currentPackage ? {
      id: currentPackage.id,
      versionNumber: currentPackage.currentVersion?.versionNumber || 1,
      status: currentPackage.status
    } : null
  };
}

export async function listStudioAdminRequests(actor, query = {}) {
  let requests = listRows('studio_requests').data.filter((item) => normalizeStatusCode(item.status) !== 'draft');
  if (query.status) requests = requests.filter((item) => lifecycleStatus(item.status) === lifecycleStatus(query.status));
  if (query.priority) requests = requests.filter((item) => normalizeStatusCode(item.priority) === normalizeStatusCode(query.priority));
  if (query.clientId) requests = requests.filter((item) => String(item.clientId) === String(query.clientId));
  if (query.eventId) requests = requests.filter((item) => String(item.eventId) === String(query.eventId));
  if (query.search) {
    const needle = String(query.search).trim().toLowerCase();
    requests = requests.filter((item) => [item.title, item.requestNumber, clientName(item.clientId), eventName(item.eventId)]
      .some((field) => String(field || '').toLowerCase().includes(needle)));
  }

  const rows = await Promise.all(requests.map(async (request) => {
    const tasks = await tasksForRequest(request.id);
    const packages = listStudioPackagesForRequest(request.id);
    return requestSummary(request, tasks, packages);
  }));
  rows.sort((a, b) => String(b.submittedAt || b.createdAt || '').localeCompare(String(a.submittedAt || a.createdAt || '')));

  const kpis = {
    new: rows.filter((row) => row.status === 'new').length,
    awaitingAssignment: rows.filter((row) => row.status === 'new').length,
    inProgress: rows.filter((row) => ['assigned', 'in_progress'].includes(row.status)).length,
    waitingForAccountManager: rows.filter((row) => row.status === 'ready_for_account_manager_review').length,
    changesRequested: rows.filter((row) => row.status === 'changes_requested').length,
    approvedClosed: rows.filter((row) => ['approved', 'closed'].includes(row.status)).length,
    overdue: rows.filter((row) => row.overdue).length
  };

  return { kpis, requests: rows };
}

function requestActivity(request, tasks, packages, messages) {
  const events = [
    { at: request.createdAt, label: `${userName(request.createdBy) || 'Account Manager'} created the request.` },
    request.submittedAt ? { at: request.submittedAt, label: 'Request submitted to Studio.' } : null,
    ...tasks.map((task) => ({ at: task.createdAt, label: `Task "${task.title}" created${task.assignedEmployeeName ? ` for ${task.assignedEmployeeName}` : ''}.` })),
    ...tasks.filter((task) => task.completedAt).map((task) => ({ at: task.completedAt, label: `Task "${task.title}" completed.` })),
    ...packages.map((pkg) => ({ at: pkg.createdAt, label: `Version ${pkg.currentVersion?.versionNumber || 1} created.` })),
    ...packages.filter((pkg) => pkg.publishedAt).map((pkg) => ({ at: pkg.publishedAt, label: `Version ${pkg.currentVersion?.versionNumber || 1} sent to Account Manager.` })),
    ...packages.filter((pkg) => pkg.approvedAt).map((pkg) => ({ at: pkg.approvedAt, label: `Account Manager approved version ${pkg.currentVersion?.versionNumber || 1}.` })),
    ...packages.filter((pkg) => pkg.changesRequestedAt).map((pkg) => ({ at: pkg.changesRequestedAt, label: `Account Manager requested changes on version ${pkg.currentVersion?.versionNumber || 1}.` })),
    request.approvedAt ? { at: request.approvedAt, label: 'Account Manager approved and closed the request.' } : null,
    ...messages.map((message) => ({ at: message.createdAt, label: `${userName(message.senderId) || 'Someone'} sent a message.` })),
    ...listRows('request_status_history').data.filter((item) => String(item.requestId) === String(request.id)).map((item) => ({ at: item.createdAt || item.created_at, label: `${userName(item.changedBy) || 'A participant'} changed the request from ${String(item.previousStatus).replaceAll('_', ' ')} to ${String(item.newStatus).replaceAll('_', ' ')}${item.reason ? `: ${item.reason}` : ''}.` }))
  ].filter(Boolean);
  return events
    .filter((event) => event.at)
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

export async function getStudioAdminRequestWorkspace(actor, requestId) {
  const request = getStudioRequestOrThrow(requestId);
  const tasks = await tasksForRequest(requestId);
  const packages = listStudioPackagesForRequest(requestId);
  const ticket = linkedTicket(request);
  const messages = listRows('shared_request_messages').data
    .filter((message) => String(message.requestId) === String(requestId))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  const internalMessages = ticket
    ? listRows('studio_ticket_messages').data
      .filter((message) => String(message.ticketId) === String(ticket.id) && message.visibility === 'studio_internal')
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    : [];

  return {
    ...requestSummary(request, tasks, packages),
    instructions: request.instructions,
    referenceDocuments: request.referenceDocuments || [],
    referenceImages: request.referenceImages || [],
    selectedMediaVersionIds: request.selectedMediaVersionIds || [],
    ticketId: ticket?.id || null,
    tasks,
    versions: packages,
    conversation: messages,
    internalConversation: internalMessages,
    activity: requestActivity(request, tasks, packages, messages)
  };
}

export async function createStudioRequestTask(actor, requestId, payload = {}) {
  const request = getStudioRequestOrThrow(requestId);
  const taskPayload = {
    ...payload,
    eventId: request.eventId,
    clientName: clientName(request.clientId),
    sourceRequestId: request.id,
    taskType: 'STUDIO_REQUEST',
    requestType: 'STUDIO_REQUEST',
    // The legacy JSON task fallback requires a non-empty image-category list (a leftover
    // of its photo-editing-task origins); Studio Request tasks aren't category-driven, so
    // a single placeholder category satisfies that validation without surfacing it in the UI.
    requiredCategoryIds: Array.isArray(payload.requiredCategoryIds) && payload.requiredCategoryIds.length ? payload.requiredCategoryIds : ['general']
  };

  let task;
  if (getDatabasePool()) {
    task = await createProductionTask({
      ...taskPayload,
      assigneeUserId: payload.assigneeUserId || payload.assignedTo,
      instructions: payload.instructions || payload.notes,
      description: payload.description || payload.brief
    }, actor);
  } else {
    task = createStudioAdminTask(taskPayload, actor);
  }

  const assignedEmployeeId = payload.assigneeUserId || payload.assignedTo;
  if (assignedEmployeeId) assignRequestEmployee(actor, request.id, { employeeId: assignedEmployeeId });
  return task;
}

// A version created with only `payload.attachments` (name/size metadata) has no
// underlying file bytes anywhere - the Account Manager would be "approving" and
// "publishing" a description, not a document. Resolving a real, OneDrive-backed
// studio_task_versions row (the actual output of a Studio Employee's work
// submission upload, see studioSubmission.service.js#createWorkSubmission) is
// what makes a later OneDrive publish step possible at all.
function resolveTaskVersionAttachments(request, taskVersionId, actor) {
  const version = listRows('studio_task_versions', { filters: [{ column: 'id', value: taskVersionId }], single: true }).data;
  if (!version) throw createError('Task version not found.', 404);
  const task = listRows('tasks', { filters: [{ column: 'id', value: version.taskId }], single: true }).data;
  if (!task || String(task.sourceRequestId || '') !== String(request.id)) {
    throw createError('This version does not belong to a task on the selected request.', 409);
  }
  if (!['studio_admin', 'super_admin'].includes(actor?.role) && String(task.assignedTo || task.assigneeUserId) !== String(actor?.id)) {
    throw createError('You are not assigned to this Studio task.', 403);
  }
  const files = listRows('studio_media_files', { filters: [{ column: 'versionId', value: version.id }] }).data;
  if (!files.length) throw createError('This version has no uploaded files yet.', 409);
  const incomplete = files.filter((file) => !file.oneDriveItemId || !file.oneDriveDriveId);
  if (incomplete.length) throw createError('This version has files that have not finished uploading to OneDrive.', 409);
  return files.map((file) => ({
    name: file.fileName,
    mimeType: file.fileType,
    size: file.fileSize,
    checksum: file.checksum,
    categoryId: file.categoryId,
    oneDriveDriveId: file.oneDriveDriveId,
    oneDriveItemId: file.oneDriveItemId,
    oneDriveParentItemId: file.oneDriveParentItemId,
    oneDrivePath: file.oneDrivePath,
    sourceTaskVersionId: version.id,
    sourceMediaFileId: file.id
  }));
}

export function createStudioRequestVersion(actor, requestId, payload = {}) {
  const request = getStudioRequestOrThrow(requestId);
  const attachments = payload.taskVersionId
    ? resolveTaskVersionAttachments(request, payload.taskVersionId, actor)
    : (payload.attachments || []);
  return createStudioPackage({
    eventId: request.eventId,
    clientId: request.clientId,
    studioRequestId: request.id,
    accountManagerId: request.createdBy,
    name: payload.name || `${request.title} - Delivery`,
    description: payload.notes || payload.description || '',
    attachments,
    priority: request.priority,
    deadline: request.deadline
  }, actor);
}

export function sendStudioRequestVersion(actor, requestId, packageId, payload = {}) {
  const request = getStudioRequestOrThrow(requestId);
  const published = sendStudioPackageToAccountManager(packageId, actor, payload);
  if (String(published.studioRequestId || '') !== String(request.id)) {
    throw createError('This version does not belong to the selected request.', 409);
  }

  let current = getStudioRequestOrThrow(request.id);
  if (['submitted', 'received_by_studio', 'new'].includes(normalizeStatusCode(current.status))) { changeRequestStatus(actor, current.id, 'assigned', 'Studio accepted the request for delivery.'); current = getStudioRequestOrThrow(request.id); }
  if (['assigned', 'changes_requested', 'waiting_for_information', 'waiting_for_account_manager'].includes(normalizeStatusCode(current.status))) changeRequestStatus(actor, current.id, 'in_progress', 'Studio prepared the delivery.');
  changeRequestStatus(actor, current.id, 'ready_for_account_manager_review', payload.note || 'A Studio delivery is ready for review.');
  current = getStudioRequestOrThrow(request.id);
  ensureStudioRequestTicket(current, actor);

  if (request.createdBy) {
    createNotification({
      userId: request.createdBy,
      type: 'STUDIO_REQUEST_VERSION_READY',
      translationKey: 'notifications.studioRequestVersionReady',
      translationParamsJson: { requestNumber: request.requestNumber, title: request.title },
      resourceType: 'studio_request',
      resourceId: request.id,
      priority: 'IMPORTANT',
      eventKey: `studio-request-version-ready:${request.id}:${published.id}`
    });
  }
  return published;
}
