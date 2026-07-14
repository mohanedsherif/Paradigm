import { hasPermission } from '../config/permissions.js';
import { insertRows, listRows, updateRows } from './localDatabase.service.js';
import {
  createPhotographerUploadRequest,
  getPhotographerUploadRequest,
  getUploadRequestProgress,
  retryPhotographerUploadRequest
} from './photographerUpload.service.js';
import { assertWorkflowStatus, assertWorkflowTransition, normalizeStatusCode, workflowInitial } from './accountManagerWorkflow.service.js';
import {
  accountManagerError,
  assertAssignedClient,
  assertAssignedEvent,
  assertAuthorizedMediaVersion,
  assertOwnedPhotographerTask,
  assertOwnedProposal,
  isAccountManagerSupervisor,
  safeClientDto,
  safeEventDto,
  safeMediaVersionDto
} from './accountManagerPolicy.service.js';
import { notifyAccountManagerResource, recordAccountManagerAction } from './accountManagerActivity.service.js';

function nowIso() { return new Date().toISOString(); }
function text(value, max = 4000) { return String(value ?? '').trim().slice(0, max); }
function code(value) { return normalizeStatusCode(value); }
function list(value) { return Array.isArray(value) ? [...new Set(value.filter((item) => item !== null && item !== undefined))] : []; }
function paginate(items, query = {}) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize };
}
function sequence(prefix, table, field) {
  const year = new Date().getUTCFullYear();
  const next = listRows(table).data.filter((row) => String(row[field] || '').startsWith(`${prefix}-${year}-`)).length + 1;
  return `${prefix}-${year}-${String(next).padStart(5, '0')}`;
}
function date(value, field) {
  if (value === undefined || value === null || value === '') return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw accountManagerError('VALIDATION_FAILED', `${field} must use YYYY-MM-DD.`, 400);
  return String(value);
}

function photographerTaskDto(task) {
  const uploadRequests = listRows('photographer_upload_requests').data
    .filter((request) => String(request.photographer_task_id || '') === String(task.id))
    .map((request) => ({ id: request.id, submissionCode: request.submission_code, status: request.status, expiresAt: request.expires_at }));
  return {
    id: task.id,
    taskNumber: task.taskNumber,
    clientId: task.clientId,
    eventId: task.eventId,
    photographerId: task.photographerId || null,
    photographerName: task.photographerName || '',
    photographerEmail: task.photographerEmail || '',
    assignedBy: task.assignedBy,
    title: task.title,
    instructions: task.instructions || '',
    priority: task.priority,
    status: task.status,
    eventDate: task.eventDate || '',
    location: task.location || '',
    uploadDeadline: task.uploadDeadline || '',
    uploadRequests,
    createdAt: task.createdAt || task.created_at,
    updatedAt: task.updatedAt || task.updated_at,
    completedAt: task.completedAt || null
  };
}

function accessiblePhotographerTasks(actor) {
  return listRows('photographer_tasks').data.filter((task) => isAccountManagerSupervisor(actor) || String(task.assignedBy ?? task.createdBy) === String(actor.id));
}

export function listAccountManagerPhotographerTasks(actor, query = {}) {
  let items = accessiblePhotographerTasks(actor);
  if (query.eventId) { assertAssignedEvent(actor, query.eventId); items = items.filter((item) => String(item.eventId) === String(query.eventId)); }
  if (query.status) items = items.filter((item) => item.status === code(query.status));
  items.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  return paginate(items.map(photographerTaskDto), query);
}

export function createAccountManagerPhotographerTask(actor, payload = {}) {
  const event = assertAssignedEvent(actor, payload.eventId);
  const client = assertAssignedClient(actor, payload.clientId || event.clientId);
  if (String(client.id) !== String(event.clientId)) throw accountManagerError('EVENT_CLIENT_MISMATCH', 'Event does not belong to the selected client.', 400);
  if (payload.photographerId) {
    const photographer = listRows('users', { filters: [{ column: 'id', value: Number(payload.photographerId) }], single: true }).data;
    if (!photographer || photographer.disabled || photographer.role !== 'photographer') throw accountManagerError('PHOTOGRAPHER_NOT_FOUND', 'Photographer not found.', 404);
  }
  const title = text(payload.title, 180);
  if (!title) throw accountManagerError('VALIDATION_FAILED', 'Task title is required.', 400);
  const timestamp = nowIso();
  const status = assertWorkflowStatus('photographer_task', payload.status || (payload.photographerId || payload.photographerEmail ? 'assigned' : workflowInitial('photographer_task')));
  if (!['draft', 'assigned'].includes(status)) {
    throw accountManagerError('INVALID_INITIAL_STATUS', 'A new photographer task must be draft or assigned.', 400);
  }
  const task = insertRows('photographer_tasks', {
    taskNumber: sequence('PT', 'photographer_tasks', 'taskNumber'),
    clientId: client.id,
    eventId: event.id,
    photographerId: payload.photographerId || null,
    photographerName: text(payload.photographerName, 180),
    photographerEmail: text(payload.photographerEmail, 254).toLowerCase(),
    assignedBy: actor.id,
    title,
    instructions: text(payload.instructions, 8000),
    priority: code(payload.priority || 'normal'),
    status,
    eventDate: date(payload.eventDate || event.eventDate || event.date, 'eventDate'),
    location: text(payload.location || event.location, 300),
    uploadDeadline: date(payload.uploadDeadline, 'uploadDeadline'),
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null
  }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_task.create', resourceType: 'photographer_tasks', resourceId: task.id, next: photographerTaskDto(task), detail: `Created photographer task ${task.taskNumber}.` });
  notifyAccountManagerResource({ userId: task.photographerId, type: 'PHOTOGRAPHER_TASK_ASSIGNED', translationKey: 'notifications.photographerTaskAssigned', translationParamsJson: { taskNumber: task.taskNumber, eventName: event.name || event.eventName }, resourceType: 'photographer_task', resourceId: task.id, priority: task.priority === 'urgent' ? 'URGENT' : 'IMPORTANT', eventKey: `photographer-task:${task.id}` });
  return photographerTaskDto(task);
}

export function getAccountManagerPhotographerTask(actor, taskId) {
  return photographerTaskDto(assertOwnedPhotographerTask(actor, taskId));
}

export function updateAccountManagerPhotographerTask(actor, taskId, payload = {}) {
  const current = assertOwnedPhotographerTask(actor, taskId);
  const patch = {};
  if (['draft', 'assigned'].includes(current.status)) {
    if (payload.title !== undefined) patch.title = text(payload.title, 180);
    if (payload.instructions !== undefined) patch.instructions = text(payload.instructions, 8000);
    if (payload.priority !== undefined) patch.priority = code(payload.priority);
    if (payload.uploadDeadline !== undefined) patch.uploadDeadline = date(payload.uploadDeadline, 'uploadDeadline');
    if (payload.photographerName !== undefined) patch.photographerName = text(payload.photographerName, 180);
    if (payload.photographerEmail !== undefined) patch.photographerEmail = text(payload.photographerEmail, 254).toLowerCase();
  }
  if (payload.status !== undefined) {
    const next = assertWorkflowTransition('photographer_task', current.status, payload.status);
    const managerStatuses = new Set(['assigned', 'in_progress', 'cancelled', 'completed', 'archived']);
    if (!managerStatuses.has(next)) throw accountManagerError('STATUS_MANAGED_BY_PHOTOGRAPHER', 'This status is managed by the photographer upload workflow.', 403);
    patch.status = next;
    if (next === 'completed') patch.completedAt = nowIso();
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported photographer task changes were provided.', 400);
  patch.updatedAt = nowIso();
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: current.id }], patch).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_task.update', resourceType: 'photographer_tasks', resourceId: current.id, previous: photographerTaskDto(current), next: photographerTaskDto(updated), detail: 'Updated photographer task.' });
  return photographerTaskDto(updated);
}

export function listAccountManagerPhotographerTaskMessages(actor, taskId, query = {}) {
  assertOwnedPhotographerTask(actor, taskId);
  const messages = listRows('photographer_task_messages').data
    .filter((message) => String(message.photographerTaskId) === String(taskId) && message.visibility === 'shared_with_photographer')
    .map((message) => {
      const readBy = Array.isArray(message.readBy) ? message.readBy : [];
      if (readBy.map(String).includes(String(actor.id))) return message;
      return updateRows('photographer_task_messages', [{ column: 'id', value: message.id }], { readBy: [...readBy, actor.id] }).data[0] || message;
    })
    .sort((a, b) => String(a.createdAt || a.created_at).localeCompare(String(b.createdAt || b.created_at)))
    .map((message) => ({ id: message.id, photographerTaskId: message.photographerTaskId, senderId: message.senderId, content: message.content, visibility: message.visibility, replyToMessageId: message.replyToMessageId || null, attachments: list(message.attachments), createdAt: message.createdAt || message.created_at, editedAt: message.editedAt || null }));
  return paginate(messages, query);
}

export function createAccountManagerPhotographerTaskMessage(actor, taskId, payload = {}) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const content = text(payload.content || payload.body, 8000);
  if (!content) throw accountManagerError('VALIDATION_FAILED', 'Message content is required.', 400);
  const message = insertRows('photographer_task_messages', {
    photographerTaskId: task.id,
    senderId: actor.id,
    content,
    visibility: 'shared_with_photographer',
    replyToMessageId: payload.replyToMessageId || null,
    attachments: list(payload.attachments).map((item) => ({ id: item.id || null, name: text(item.name, 255), size: Number(item.size || 0) })),
    readBy: [actor.id],
    createdAt: nowIso(),
    editedAt: null
  }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_task.message', resourceType: 'photographer_tasks', resourceId: task.id, next: { messageId: message.id }, detail: 'Added photographer task message.' });
  notifyAccountManagerResource({ userId: task.photographerId, type: 'PHOTOGRAPHER_TASK_MESSAGE', translationKey: 'notifications.photographerTaskMessage', translationParamsJson: { taskNumber: task.taskNumber }, resourceType: 'photographer_task', resourceId: task.id, priority: 'NORMAL', eventKey: `photographer-message:${message.id}` });
  return { id: message.id, photographerTaskId: task.id, senderId: actor.id, content: message.content, visibility: message.visibility, attachments: message.attachments, createdAt: message.createdAt };
}

export async function createAccountManagerPhotographerUpload(actor, payload = {}) {
  const task = payload.photographerTaskId || payload.taskId ? assertOwnedPhotographerTask(actor, payload.photographerTaskId || payload.taskId) : null;
  const event = assertAssignedEvent(actor, payload.eventId || task?.eventId);
  if (task && String(task.eventId) !== String(event.id)) {
    throw accountManagerError('PHOTOGRAPHER_TASK_EVENT_MISMATCH', 'Photographer task does not belong to the selected event.', 400);
  }
  if (task && ['completed', 'cancelled', 'archived'].includes(code(task.status))) {
    throw accountManagerError('PHOTOGRAPHER_TASK_CLOSED', 'A closed photographer task cannot receive a new upload request.', 409);
  }
  const maximumFiles = Number(payload.maximumFiles ?? payload.maxFiles ?? 5000);
  if (!Number.isInteger(maximumFiles) || maximumFiles < 1 || maximumFiles > 5000) throw accountManagerError('VALIDATION_FAILED', 'maxFiles must be between 1 and 5000.', 400);
  const expiresInHours = Number(payload.expiresInHours ?? 14 * 24);
  if (!Number.isFinite(expiresInHours) || expiresInHours < 1 || expiresInHours > 30 * 24) throw accountManagerError('VALIDATION_FAILED', 'expiresInHours must be between 1 and 720.', 400);
  const batchName = text(payload.batchName || task?.title || '', 180);
  const expiresAt = payload.expiresAt || new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();
  const result = await createPhotographerUploadRequest(event.id, {
    ...payload,
    maximumFiles,
    expiresAt,
    photographerTaskId: task?.id || null,
    photographerId: payload.photographerId || task?.photographerId || null,
    photographerName: payload.photographerName || task?.photographerName || '',
    photographerEmail: payload.photographerEmail || task?.photographerEmail || '',
    notes: payload.notes || task?.instructions || ''
  }, actor);
  const rawRequest = listRows('photographer_upload_requests', { filters: [{ column: 'id', value: result.id }], single: true }).data;
  if (rawRequest) updateRows('photographer_upload_requests', [{ column: 'id', value: rawRequest.id }], { photographer_task_id: task?.id || null, batch_name: batchName });
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_upload.create', resourceType: 'photographer_upload_requests', resourceId: result.id, next: { eventId: event.id, taskId: task?.id || null }, detail: 'Created secure photographer upload request.' });
  return { ...result, batchName };
}

function assertOwnedUploadRequest(actor, requestId) {
  const request = listRows('photographer_upload_requests', { filters: [{ column: 'id', value: requestId }], single: true }).data;
  if (!request) throw accountManagerError('PHOTOGRAPHER_UPLOAD_NOT_FOUND', 'Photographer upload not found.', 404);
  assertAssignedEvent(actor, request.event_id);
  if (!isAccountManagerSupervisor(actor) && String(request.created_by) !== String(actor.id)) throw accountManagerError('PHOTOGRAPHER_UPLOAD_NOT_FOUND', 'Photographer upload not found.', 404);
  return request;
}

export function getAccountManagerPhotographerUpload(actor, requestId) {
  const request = assertOwnedUploadRequest(actor, requestId);
  const progress = getUploadRequestProgress(requestId);
  return {
    ...getPhotographerUploadRequest(requestId),
    batchName: request.batch_name || '',
    photographerTaskId: request.photographer_task_id || null,
    totalFiles: progress.expectedFiles || 0,
    completedFiles: progress.completedFiles || 0,
    failedFiles: progress.failedFiles || 0,
    duplicateFiles: progress.duplicateFiles || 0,
    progress
  };
}

export async function retryAccountManagerPhotographerUpload(actor, requestId) {
  assertOwnedUploadRequest(actor, requestId);
  const result = await retryPhotographerUploadRequest(requestId, actor);
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_upload.retry', resourceType: 'photographer_upload_requests', resourceId: requestId, next: { supersededAttempts: result.supersededAttempts, supersededFailedAttempts: result.supersededFailedAttempts, supersededAbandonedAttempts: result.supersededAbandonedAttempts }, detail: 'Rotated the secure upload link and superseded failed or abandoned attempts without changing completed originals.' });
  return result;
}

function proposalItems(proposalId) {
  return listRows('proposal_media_items').data
    .filter((item) => String(item.proposalId) === String(proposalId))
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map((item) => {
      const version = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.mediaVersionId }], single: true }).data;
      const asset = version ? listRows('studio_media_assets', { filters: [{ column: 'id', value: version.mediaAssetId }], single: true }).data : null;
      const media = safeMediaVersionDto(version, asset);
      return {
        id: item.id,
        proposalId: item.proposalId,
        mediaVersionId: item.mediaVersionId,
        position: item.position,
        caption: item.caption || '',
        ...(media || {}),
        media
      };
    });
}

function proposalDto(proposal) {
  const client = listRows('clients', { filters: [{ column: 'id', value: proposal.clientId }], single: true }).data;
  const event = listRows('events', { filters: [{ column: 'id', value: proposal.eventId }], single: true }).data;
  return {
    id: proposal.id,
    proposalNumber: proposal.proposalNumber,
    clientId: proposal.clientId,
    eventId: proposal.eventId,
    clientName: client?.name || '',
    eventName: event?.eventName || event?.name || '',
    ownerId: proposal.ownerId,
    name: proposal.name,
    description: proposal.description || '',
    status: proposal.status,
    deadline: proposal.deadline || '',
    items: proposalItems(proposal.id),
    createdAt: proposal.createdAt || proposal.created_at,
    updatedAt: proposal.updatedAt || proposal.updated_at,
    archivedAt: proposal.archivedAt || null
  };
}

function accessibleProposals(actor) {
  return listRows('proposals').data.filter((proposal) => isAccountManagerSupervisor(actor) || String(proposal.ownerId) === String(actor.id));
}

function assertProposalMediaForEvent(actor, mediaVersionId, eventId, clientId) {
  const access = assertAuthorizedMediaVersion(actor, mediaVersionId, { forProposal: true });
  const mediaAsset = listRows('studio_media_assets', { filters: [{ column: 'id', value: access.mediaVersion.mediaAssetId }], single: true }).data;
  const matchesEvent = mediaAsset
    && String(mediaAsset.eventId) === String(eventId)
    && String(access.package.eventId) === String(eventId);
  const matchesClient = (!mediaAsset?.clientId || String(mediaAsset.clientId) === String(clientId))
    && (!access.package.clientId || String(access.package.clientId) === String(clientId));
  if (!matchesEvent || !matchesClient) {
    throw accountManagerError('MEDIA_NOT_AUTHORIZED', 'Proposal media must belong to the proposal event.', 403);
  }
  return access;
}

export function listAccountManagerProposals(actor, query = {}) {
  let items = accessibleProposals(actor);
  if (query.eventId) { assertAssignedEvent(actor, query.eventId); items = items.filter((item) => String(item.eventId) === String(query.eventId)); }
  if (query.status) items = items.filter((item) => item.status === code(query.status));
  return paginate(items.map(proposalDto), query);
}

export function createAccountManagerProposal(actor, payload = {}) {
  const event = assertAssignedEvent(actor, payload.eventId);
  const client = assertAssignedClient(actor, payload.clientId || event.clientId);
  if (String(client.id) !== String(event.clientId)) throw accountManagerError('EVENT_CLIENT_MISMATCH', 'Event does not belong to the selected client.', 400);
  const name = text(payload.name, 180);
  if (!name) throw accountManagerError('VALIDATION_FAILED', 'Proposal name is required.', 400);
  const status = assertWorkflowStatus('proposal', payload.status || workflowInitial('proposal'));
  if (!['draft', 'in_progress'].includes(status)) {
    throw accountManagerError('INVALID_INITIAL_STATUS', 'A new proposal must be draft or in progress.', 400);
  }
  const deadline = date(payload.deadline, 'deadline');
  const authorizedMedia = list(payload.mediaVersionIds).map((mediaVersionId) => (
    assertProposalMediaForEvent(actor, mediaVersionId, event.id, client.id)
  ));
  const timestamp = nowIso();
  const proposal = insertRows('proposals', {
    proposalNumber: sequence('PROP', 'proposals', 'proposalNumber'),
    clientId: client.id,
    eventId: event.id,
    ownerId: actor.id,
    name,
    description: text(payload.description, 5000),
    status,
    deadline,
    createdAt: timestamp,
    updatedAt: timestamp,
    archivedAt: null
  }).data[0];
  if (authorizedMedia.length) {
    insertRows('proposal_media_items', authorizedMedia.map((access, index) => ({
      proposalId: proposal.id,
      mediaVersionId: access.mediaVersion.id,
      position: index + 1,
      caption: '',
      createdAt: timestamp
    })));
  }
  recordAccountManagerAction({ actor, action: 'account_manager.proposal.create', resourceType: 'proposals', resourceId: proposal.id, next: proposalDto(proposal), detail: `Created proposal ${proposal.proposalNumber}.` });
  return proposalDto(proposal);
}

export function getAccountManagerProposal(actor, proposalId) {
  return proposalDto(assertOwnedProposal(actor, proposalId));
}

export function updateAccountManagerProposal(actor, proposalId, payload = {}) {
  const current = assertOwnedProposal(actor, proposalId);
  const patch = {};
  if (!['delivered', 'archived'].includes(current.status)) {
    if (payload.name !== undefined) patch.name = text(payload.name, 180);
    if (payload.description !== undefined) patch.description = text(payload.description, 5000);
    if (payload.deadline !== undefined) patch.deadline = date(payload.deadline, 'deadline');
  }
  if (payload.status !== undefined) {
    patch.status = assertWorkflowTransition('proposal', current.status, payload.status);
    if (patch.status === 'archived') patch.archivedAt = nowIso();
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported proposal changes were provided.', 400);
  patch.updatedAt = nowIso();
  const updated = updateRows('proposals', [{ column: 'id', value: current.id }], patch).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.proposal.update', resourceType: 'proposals', resourceId: current.id, previous: proposalDto(current), next: proposalDto(updated), detail: 'Updated proposal.' });
  return proposalDto(updated);
}

export function addAccountManagerProposalMedia(actor, proposalId, payload = {}) {
  const proposal = assertOwnedProposal(actor, proposalId);
  if (['delivered', 'archived'].includes(proposal.status)) throw accountManagerError('PROPOSAL_LOCKED', 'Delivered or archived proposals cannot be changed.', 409);
  const access = assertProposalMediaForEvent(actor, payload.mediaVersionId, proposal.eventId, proposal.clientId);
  const existing = listRows('proposal_media_items').data.find((item) => String(item.proposalId) === String(proposal.id) && String(item.mediaVersionId) === String(access.mediaVersion.id));
  if (existing) return proposalDto(proposal);
  const position = Number(payload.position) || listRows('proposal_media_items').data.filter((item) => String(item.proposalId) === String(proposal.id)).length + 1;
  const item = insertRows('proposal_media_items', { proposalId: proposal.id, mediaVersionId: access.mediaVersion.id, position, caption: text(payload.caption, 1000), createdAt: nowIso() }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.proposal.media_add', resourceType: 'proposals', resourceId: proposal.id, next: { proposalMediaItemId: item.id, mediaVersionId: item.mediaVersionId }, detail: 'Added authorized media to proposal.' });
  return proposalDto(proposal);
}

function requireTeamPermission(actor, permission) {
  if (actor?.role !== 'super_admin' && !hasPermission(actor?.role, permission)) throw accountManagerError('TEAM_ACCESS_DENIED', 'You do not have permission to manage the Account Manager team.', 403);
}

function safeTeamMember(user) {
  const clientIds = new Set(list(user.assignedClientIds).map(String));
  const eventIds = new Set(list(user.assignedEventIds).map(String));
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => String(item.accountManagerId) === String(user.id) && !item.removedAt)) {
    if (assignment.clientId) clientIds.add(String(assignment.clientId));
    if (assignment.eventId) eventIds.add(String(assignment.eventId));
  }
  const tasks = listRows('tasks').data.filter((task) => String(task.accountManagerId ?? task.assigneeUserId ?? task.assignedTo) === String(user.id));
  const activeTasks = tasks.filter((task) => !['completed', 'approved', 'delivered', 'cancelled', 'archived'].includes(code(task.status))).length;
  const overdueTasks = tasks.filter((task) => task.dueDate && Date.parse(`${task.dueDate}T23:59:59Z`) < Date.now() && !['completed', 'approved', 'delivered', 'cancelled', 'archived'].includes(code(task.status))).length;
  return { id: user.id, name: user.name, email: user.email, initials: user.initials, role: user.role, assignedClients: clientIds.size, activeEvents: eventIds.size, activeTasks, overdueTasks, availability: user.availability || 'available', workload: user.workload || 'normal', availabilityNote: user.availabilityNote || '', lastActivityAt: user.lastActivityAt || null };
}

export function listAccountManagerTeam(actor, query = {}) {
  requireTeamPermission(actor, 'account_manager.team.view');
  const members = listRows('users').data.filter((user) => ['account_manager', 'account_manager_admin'].includes(user.role) && !user.disabled).map(safeTeamMember);
  return paginate(members, query);
}

export function getAccountManagerTeamMember(actor, userId) {
  requireTeamPermission(actor, 'account_manager.team.view');
  const user = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
  if (!user || !['account_manager', 'account_manager_admin'].includes(user.role) || user.disabled) throw accountManagerError('TEAM_MEMBER_NOT_FOUND', 'Team member not found.', 404);
  const member = safeTeamMember(user);
  return {
    ...member,
    clients: listRows('clients').data.filter((client) => String(client.accountManagerUserId) === String(user.id) || list(user.assignedClientIds).map(String).includes(String(client.id))).map(safeClientDto),
    events: listRows('events').data.filter((event) => String(event.accountManagerUserId) === String(user.id) || list(user.assignedEventIds).map(String).includes(String(event.id))).map(safeEventDto)
  };
}

export function updateAccountManagerAvailability(actor, userId, payload = {}) {
  requireTeamPermission(actor, 'account_manager.team.manage');
  const user = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
  if (!user || !['account_manager', 'account_manager_admin'].includes(user.role) || user.disabled) throw accountManagerError('TEAM_MEMBER_NOT_FOUND', 'Team member not found.', 404);
  const allowed = new Set(['available', 'busy', 'limited', 'away', 'on_leave', 'unavailable']);
  const availability = code(payload.availability);
  if (!allowed.has(availability)) throw accountManagerError('VALIDATION_FAILED', 'Invalid availability.', 400);
  const updated = updateRows('users', [{ column: 'id', value: user.id }], { availability, workload: code(payload.workload || user.workload || 'normal'), availabilityNote: text(payload.note || payload.availabilityNote, 500), availabilityUpdatedAt: nowIso(), availabilityUpdatedBy: actor.id }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.team.availability_update', resourceType: 'users', resourceId: user.id, previous: { availability: user.availability }, next: { availability: updated.availability }, detail: 'Updated Account Manager availability.' });
  return safeTeamMember(updated);
}
