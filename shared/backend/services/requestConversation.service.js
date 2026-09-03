import { randomUUID } from 'crypto';
import { getItemContentBuffer } from './graphDrive.service.js';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { createNotification } from './notification.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { writeAuditLog } from './audit.service.js';
import { publishRequestConversationEvent } from './requestConversationRealtime.service.js';
import { dispatchStudioRequestAssignmentEmail, scheduleStudioRequestReminders } from './notificationDispatch.service.js';

const MAX_BODY_LENGTH = 8000;
const MAX_ATTACHMENT_BYTES = 12 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf', '.docx', '.xlsx', '.pptx', '.zip', '.mp4']);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip', 'video/mp4'
]);
const MIME_TYPES_BY_EXTENSION = {
  '.jpg': ['image/jpeg'], '.jpeg': ['image/jpeg'], '.png': ['image/png'], '.webp': ['image/webp'], '.pdf': ['application/pdf'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  '.pptx': ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  '.zip': ['application/zip', 'application/x-zip-compressed'], '.mp4': ['video/mp4']
};

export const REQUEST_STATUSES = [
  'new', 'assigned', 'in_progress', 'waiting_for_information',
  'ready_for_account_manager_review', 'changes_requested', 'approved', 'closed', 'cancelled'
];

const TERMINAL_STATUSES = new Set(['closed', 'cancelled']);
const TRANSITIONS = {
  new: ['assigned', 'cancelled'],
  assigned: ['in_progress', 'waiting_for_information', 'cancelled'],
  in_progress: ['waiting_for_information', 'ready_for_account_manager_review', 'cancelled'],
  waiting_for_information: ['in_progress', 'cancelled'],
  ready_for_account_manager_review: ['changes_requested', 'approved', 'cancelled'],
  changes_requested: ['in_progress', 'ready_for_account_manager_review', 'cancelled'],
  approved: ['closed'],
  closed: ['approved', 'in_progress'],
  cancelled: ['new']
};

function failure(code, message, status = 400) {
  return Object.assign(new Error(message), { code, status });
}
function nowIso() { return new Date().toISOString(); }
function same(left, right) { return String(left ?? '') === String(right ?? ''); }
function normalize(value) { return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_'); }
function cleanText(value, max = MAX_BODY_LENGTH) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);
}
function canonicalStatus(value) {
  const code = normalize(value);
  return ({
    draft: 'new', submitted: 'new', received_by_studio: 'new',
    waiting_for_account_manager: 'waiting_for_information', waiting_for_review: 'ready_for_account_manager_review',
    ready_for_review: 'ready_for_account_manager_review', completed: 'closed', archived: 'closed'
  })[code] || code || 'new';
}
function statusLabel(value) {
  return canonicalStatus(value).split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}
function userById(userId) {
  return listRows('users').data.find((user) => same(user.id, userId)) || null;
}
function actorLabel(actor) {
  const user = actor?.name || actor?.email || actor?.username ? actor : userById(actor?.id);
  return user?.name || user?.email || user?.username || 'System';
}
function safeUser(user, memberRole = '') {
  if (!user) return null;
  return {
    id: user.id,
    name: user.name || user.username || user.email || 'Participant',
    role: user.role,
    memberRole,
    initials: user.initials || String(user.name || user.email || '?').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  };
}
function requestOrThrow(requestId) {
  const request = listRows('studio_requests').data.find((row) => same(row.id, requestId));
  if (!request) throw failure('STUDIO_REQUEST_NOT_FOUND', 'Studio request not found.', 404);
  return request;
}
function activeMembership(conversationId, userId) {
  return listRows('request_conversation_members').data.find((member) => same(member.conversationId, conversationId) && same(member.userId, userId) && !member.leftAt) || null;
}
function linkedStudioTicket(request) {
  return listRows('studio_tickets').data.find((ticket) => same(ticket.id, request.studioTicketId) || (ticket.bridgeSource === 'account_manager_studio_request' && same(ticket.accountManagerRequestId, request.id))) || null;
}
function syncLinkedTicketAssignment(request, employeeId, previousEmployeeId = null) {
  const ticket = linkedStudioTicket(request);
  if (!ticket) return null;
  const collaborators = new Set((request.collaboratorEmployeeIds || []).map(String));
  const participants = new Set((ticket.participants || []).map(String));
  if (previousEmployeeId && !collaborators.has(String(previousEmployeeId))) participants.delete(String(previousEmployeeId));
  if (employeeId) participants.add(String(employeeId));
  if (request.assignedStudioAdminId) participants.add(String(request.assignedStudioAdminId));
  return updateRows('studio_tickets', [{ column: 'id', value: ticket.id }], {
    assignedEmployeeId: employeeId || null,
    participants: [...participants],
    status: ['Open', 'Assigned'].includes(ticket.status) ? 'Assigned' : ticket.status,
    updatedAt: nowIso()
  }).data[0] || ticket;
}
function syncLinkedTicketCollaborator(request, employeeId, active) {
  const ticket = linkedStudioTicket(request);
  if (!ticket) return null;
  const participants = new Set((ticket.participants || []).map(String));
  if (active) participants.add(String(employeeId));
  else if (!same(employeeId, request.assignedEmployeeId)) participants.delete(String(employeeId));
  return updateRows('studio_tickets', [{ column: 'id', value: ticket.id }], { participants: [...participants], updatedAt: nowIso() }).data[0] || ticket;
}
function memberRoleForUser(user, request) {
  if (same(user?.id, request.createdBy ?? request.requestedByUserId)) return 'account_manager';
  if (same(user?.id, request.assignedStudioAdminId)) return 'studio_admin';
  if (same(user?.id, request.assignedEmployeeId)) return 'assigned_employee';
  return user?.role === 'studio' ? 'collaborator' : user?.role || 'participant';
}
function resolveStudioAdmin(request) {
  const event = listRows('events').data.find((item) => same(item.id, request.eventId));
  const preferredId = request.assignedStudioAdminId || event?.studioAdminId;
  const preferred = preferredId ? userById(preferredId) : null;
  if (preferred && preferred.role === 'studio_admin' && !preferred.disabled) return preferred;
  return listRows('users').data.find((user) => user.role === 'studio_admin' && !user.disabled) || null;
}
function addMember(conversation, userId, memberRole, joinedBy = null) {
  if (!userId) return null;
  const current = activeMembership(conversation.id, userId);
  if (current) {
    if (current.memberRole !== memberRole) return updateRows('request_conversation_members', [{ column: 'id', value: current.id }], { memberRole }).data[0];
    return current;
  }
  const previous = listRows('request_conversation_members').data.find((member) => same(member.conversationId, conversation.id) && same(member.userId, userId));
  if (previous) return updateRows('request_conversation_members', [{ column: 'id', value: previous.id }], { memberRole, joinedAt: nowIso(), joinedBy, leftAt: null }).data[0];
  return insertRows('request_conversation_members', { conversationId: conversation.id, userId, memberRole, joinedAt: nowIso(), joinedBy, leftAt: null, lastReadMessageId: null, lastReadAt: null }).data[0];
}

export function ensureRequestConversation(requestOrId, actor = null) {
  let request = typeof requestOrId === 'object' ? requestOrId : requestOrThrow(requestOrId);
  let conversation = listRows('request_conversations').data.find((row) => same(row.requestId, request.id));
  if (!conversation) conversation = insertRows('request_conversations', { requestId: request.id, createdAt: request.submittedAt || request.createdAt || nowIso(), updatedAt: nowIso(), closedAt: TERMINAL_STATUSES.has(canonicalStatus(request.status)) ? nowIso() : null }).data[0];
  const accountManagerId = request.createdBy ?? request.requestedByUserId;
  addMember(conversation, accountManagerId, 'account_manager', actor?.id || accountManagerId);
  const admin = resolveStudioAdmin(request);
  if (admin) {
    addMember(conversation, admin.id, 'studio_admin', actor?.id || accountManagerId);
    if (!request.assignedStudioAdminId) request = updateRows('studio_requests', [{ column: 'id', value: request.id }], { assignedStudioAdminId: admin.id }).data[0] || request;
  }
  if (request.assignedEmployeeId) addMember(conversation, request.assignedEmployeeId, 'assigned_employee', actor?.id || null);
  for (const id of request.collaboratorEmployeeIds || []) addMember(conversation, id, 'collaborator', actor?.id || null);

  const legacy = listRows('shared_request_messages').data.filter((message) => same(message.requestId, request.id) && message.visibility === 'shared_with_account_manager');
  for (const message of legacy) {
    const exists = listRows('request_messages').data.some((candidate) => same(candidate.legacyMessageId, message.id));
    if (!exists) insertRows('request_messages', {
      conversationId: conversation.id, senderId: message.senderId, messageType: message.messageType || 'text', body: message.content || '',
      replyToMessageId: null, legacyReplyToMessageId: message.replyToMessageId || null, clientMessageId: `legacy:${message.id}`, legacyMessageId: message.id, readBy: message.readBy || [], createdAt: message.createdAt || message.created_at || nowIso(), editedAt: message.editedAt || null, deletedAt: null
    });
  }
  const migrated = listRows('request_messages').data.filter((message) => same(message.conversationId, conversation.id) && message.legacyMessageId);
  for (const message of migrated.filter((item) => item.legacyReplyToMessageId && !item.replyToMessageId)) {
    const reply = migrated.find((candidate) => same(candidate.legacyMessageId, message.legacyReplyToMessageId));
    if (reply) updateRows('request_messages', [{ column: 'id', value: message.id }], { replyToMessageId: reply.id });
  }
  return { request, conversation };
}

export function recordRequestSubmission(requestOrId, actor, previousStatus = 'draft') {
  const { request, conversation } = ensureRequestConversation(requestOrId, actor);
  const eventKey = `submission:${request.id}`;
  const existing = listRows('request_messages').data.find((message) => same(message.conversationId, conversation.id) && message.clientMessageId === eventKey);
  if (existing) return { request, conversation, message: existing };
  const timestamp = request.submittedAt || nowIso();
  insertRows('request_status_history', { requestId: request.id, previousStatus: canonicalStatus(previousStatus) === 'new' ? 'draft' : canonicalStatus(previousStatus), newStatus: 'new', changedBy: actor.id, reason: 'Studio request submitted.', createdAt: timestamp });
  const message = insertRows('request_messages', { conversationId: conversation.id, senderId: null, messageType: 'status_change', body: `${actorLabel(actor)} submitted the request. Status changed from Draft to New at ${new Date(timestamp).toLocaleString('en')}.`, replyToMessageId: null, clientMessageId: eventKey, readBy: [actor.id], metadata: { previousStatus: 'draft', newStatus: 'new', changedBy: actor.id, at: timestamp }, createdAt: timestamp, editedAt: null, deletedAt: null }).data[0];
  publishRequestConversationEvent(request.id, 'request.status_changed', { message: messageDto(message, request.id, actor), metadata: message.metadata });
  return { request, conversation, message };
}

export function assertRequestConversationAccess(actor, requestId, { write = false } = {}) {
  if (!actor) throw failure('AUTH_REQUIRED', 'Authentication is required.', 401);
  const request = requestOrThrow(requestId);
  const { conversation } = ensureRequestConversation(request, actor);
  const role = normalize(actor.role);
  const managerAccess = ['super_admin', 'manager'].includes(role);
  const accountManagerAdminAccess = role === 'account_manager_admin';
  const studioAdminAccess = role === 'studio_admin' && normalize(actor.department) === 'studio';
  const membership = activeMembership(conversation.id, actor.id);
  if (!managerAccess && !accountManagerAdminAccess && !studioAdminAccess && !membership) throw failure('STUDIO_REQUEST_NOT_FOUND', 'Studio request not found.', 404);
  if (write && TERMINAL_STATUSES.has(canonicalStatus(request.status))) throw failure('CONVERSATION_READ_ONLY', 'This request conversation is read-only.', 409);
  return { request, conversation, membership };
}

function attachmentDto(attachment, requestId) {
  const base = `/api/studio-requests/${encodeURIComponent(requestId)}/attachments/${encodeURIComponent(attachment.id)}`;
  return {
    id: attachment.id, originalName: attachment.originalName, fileName: attachment.originalName,
    mimeType: attachment.mimeType, sizeBytes: Number(attachment.sizeBytes || 0), size: Number(attachment.sizeBytes || 0),
    thumbnailReference: attachment.thumbnailReference || null, previewUrl: `${base}/preview`, downloadUrl: `${base}/download`, createdAt: attachment.createdAt || attachment.created_at
  };
}
function messageDto(message, requestId, actor) {
  const sender = message.senderId ? userById(message.senderId) : null;
  const reply = message.replyToMessageId ? listRows('request_messages').data.find((item) => same(item.id, message.replyToMessageId)) : null;
  const attachments = listRows('request_message_attachments').data.filter((item) => same(item.messageId, message.id)).map((item) => attachmentDto(item, requestId));
  const readBy = Array.isArray(message.readBy) ? message.readBy : [];
  return {
    id: message.id, conversationId: message.conversationId, senderId: message.senderId || null,
    senderName: sender?.name || sender?.email || 'System', senderRole: sender?.role || 'system', isMine: same(message.senderId, actor?.id),
    messageType: message.messageType || 'text', body: message.body || '', content: message.body || '',
    replyToMessageId: message.replyToMessageId || null,
    replyTo: reply ? { id: reply.id, body: String(reply.body || '').slice(0, 180), senderName: userById(reply.senderId)?.name || 'System' } : null,
    clientMessageId: message.clientMessageId || null, attachments, readBy, deliveryState: readBy.some((id) => !same(id, message.senderId)) ? 'read' : (message.deliveredAt ? 'delivered' : 'sent'),
    createdAt: message.createdAt || message.created_at, editedAt: message.editedAt || null
  };
}

function participants(conversation) {
  return listRows('request_conversation_members').data
    .filter((member) => same(member.conversationId, conversation.id) && !member.leftAt)
    .map((member) => safeUser(userById(member.userId), member.memberRole)).filter(Boolean);
}

export function getRequestConversation(actor, requestId) {
  const { request, conversation, membership } = assertRequestConversationAccess(actor, requestId);
  const client = listRows('clients').data.find((item) => same(item.id, request.clientId));
  const status = canonicalStatus(request.status);
  const unreadCount = listRows('request_messages').data.filter((message) => same(message.conversationId, conversation.id) && !message.deletedAt && !same(message.senderId, actor.id) && !(message.readBy || []).some((id) => same(id, actor.id))).length;
  const allowedStatusTransitions = (TRANSITIONS[status] || []).filter((next) => actorCanChangeStatus(actor, status, next));
  return {
    id: conversation.id, requestId: request.id, room: `request-conversation:${request.id}`,
    request: { id: request.id, title: request.title, requestNumber: request.requestNumber || `SR-${request.id}`, clientName: client?.name || request.clientName || '', status, statusLabel: statusLabel(status), priority: normalize(request.priority || 'normal'), dueDate: request.deadline || null, assignedEmployeeId: request.assignedEmployeeId || null },
    participants: participants(conversation), unreadCount, lastReadMessageId: membership?.lastReadMessageId || null,
    canManage: ['studio_admin', 'super_admin', 'manager'].includes(normalize(actor.role)),
    allowedStatusTransitions,
    canSend: !TERMINAL_STATUSES.has(status), readOnly: TERMINAL_STATUSES.has(status), closedAt: conversation.closedAt || null
  };
}

export function listRequestMessages(actor, requestId, query = {}) {
  const { conversation } = assertRequestConversationAccess(actor, requestId);
  const limit = Math.min(50, Math.max(1, Number(query.limit) || 30));
  let messages = listRows('request_messages').data.filter((message) => same(message.conversationId, conversation.id) && !message.deletedAt)
    .sort((left, right) => String(right.createdAt || right.created_at).localeCompare(String(left.createdAt || left.created_at)) || String(right.id).localeCompare(String(left.id)));
  if (query.cursor) {
    const cursorIndex = messages.findIndex((message) => same(message.id, query.cursor));
    if (cursorIndex >= 0) messages = messages.slice(cursorIndex + 1);
  }
  const page = messages.slice(0, limit);
  return { items: page.reverse().map((message) => messageDto(message, requestId, actor)), nextCursor: messages.length > limit ? page[0]?.id || null : null, hasMore: messages.length > limit };
}

function insertSystemMessage(request, conversation, actor, messageType, body, metadata = {}) {
  const message = insertRows('request_messages', { conversationId: conversation.id, senderId: null, messageType, body, replyToMessageId: null, clientMessageId: `system:${randomUUID()}`, readBy: actor?.id ? [actor.id] : [], metadata, createdAt: nowIso(), editedAt: null, deletedAt: null }).data[0];
  publishRequestConversationEvent(request.id, messageType === 'status_change' ? 'request.status_changed' : 'conversation.system_message', { message: messageDto(message, request.id, actor), metadata });
  return message;
}

function notifyMembers(request, conversation, actor, type, title, message, messageId = null) {
  const actionUrl = `/account-manager/studio-requests/${encodeURIComponent(request.id)}?tab=conversation${messageId ? `&message=${encodeURIComponent(messageId)}` : ''}`;
  for (const member of listRows('request_conversation_members').data.filter((item) => same(item.conversationId, conversation.id) && !item.leftAt && !same(item.userId, actor?.id))) {
    createNotification({ userId: member.userId, actorUserId: actor?.id || null, type, title, message, resourceType: 'studio_request', resourceId: request.id, actionUrl, metadata: { messageId }, eventKey: `${type}:${request.id}:${messageId || Date.now()}:${member.userId}` });
  }
}

export function createRequestMessage(actor, requestId, payload = {}) {
  const { request, conversation } = assertRequestConversationAccess(actor, requestId, { write: true });
  const body = cleanText(payload.body ?? payload.content);
  const attachmentIds = [...new Set((payload.attachmentIds || []).map(String))];
  if (!body && !attachmentIds.length) throw failure('MESSAGE_REQUIRED', 'Enter a message or attach a file.', 400);
  const clientMessageId = cleanText(payload.clientMessageId || payload.idempotencyKey, 120) || randomUUID();
  const existing = listRows('request_messages').data.find((message) => same(message.conversationId, conversation.id) && message.clientMessageId === clientMessageId);
  if (existing) return messageDto(existing, request.id, actor);
  let reply = null;
  if (payload.replyToMessageId) {
    reply = listRows('request_messages').data.find((message) => same(message.id, payload.replyToMessageId) && same(message.conversationId, conversation.id) && !message.deletedAt);
    if (!reply) throw failure('MESSAGE_NOT_FOUND', 'Reply message not found.', 404);
  }
  const pendingAttachments = attachmentIds.map((id) => listRows('request_message_attachments').data.find((item) => same(item.id, id) && same(item.conversationId, conversation.id) && !item.messageId));
  if (pendingAttachments.some((item) => !item)) throw failure('ATTACHMENT_NOT_FOUND', 'One or more attachments are unavailable.', 404);
  const message = insertRows('request_messages', { conversationId: conversation.id, senderId: actor.id, messageType: pendingAttachments.length && !body ? 'attachment' : 'text', body, replyToMessageId: reply?.id || null, clientMessageId, readBy: [actor.id], createdAt: nowIso(), editedAt: null, deletedAt: null }).data[0];
  for (const attachment of pendingAttachments) updateRows('request_message_attachments', [{ column: 'id', value: attachment.id }], { messageId: message.id });
  updateRows('request_conversations', [{ column: 'id', value: conversation.id }], { updatedAt: message.createdAt });
  const deliveredConnections = publishRequestConversationEvent(request.id, 'message.created', { message: messageDto(message, request.id, actor) });
  if (deliveredConnections > 1) {
    const deliveredAt = nowIso();
    updateRows('request_messages', [{ column: 'id', value: message.id }], { deliveredAt });
    publishRequestConversationEvent(request.id, 'message.delivered', { messageId: message.id, deliveredAt });
  }
  notifyMembers(request, conversation, actor, 'STUDIO_REQUEST_MESSAGE', `New message in ${request.requestNumber || 'Studio request'}`, `${actor.name || actor.email}: ${body || 'Shared an attachment'}`, message.id);
  if (body.includes('@')) {
    for (const member of listRows('request_conversation_members').data.filter((item) => same(item.conversationId, conversation.id) && !item.leftAt && !same(item.userId, actor.id))) {
      const mentioned = userById(member.userId);
      const handles = [mentioned?.username, mentioned?.email, String(mentioned?.email || '').split('@')[0]].filter(Boolean).map((value) => `@${String(value).toLowerCase()}`);
      if (handles.some((handle) => body.toLowerCase().includes(handle))) createNotification({ userId: member.userId, actorUserId: actor.id, type: 'STUDIO_REQUEST_MENTION', title: `You were mentioned in ${request.requestNumber || 'a Studio request'}`, message: `${actor.name || actor.email}: ${body}`, resourceType: 'studio_request', resourceId: request.id, actionUrl: `/account-manager/studio-requests/${encodeURIComponent(request.id)}?tab=conversation&message=${encodeURIComponent(message.id)}`, metadata: { messageId: message.id }, eventKey: `STUDIO_REQUEST_MENTION:${request.id}:${message.id}:${member.userId}` });
    }
  }
  writeAuditLog({ actorUserId: actor.id, action: 'studio_request.message.create', resource: `studio_requests/${request.id}`, detail: 'Created a private request conversation message.', metadata: { messageId: message.id, attachmentCount: pendingAttachments.length } });
  return messageDto(listRows('request_messages').data.find((item) => same(item.id, message.id)), request.id, actor);
}

export function markRequestMessageRead(actor, requestId, messageId) {
  const { request, conversation, membership } = assertRequestConversationAccess(actor, requestId);
  const message = listRows('request_messages').data.find((item) => same(item.id, messageId) && same(item.conversationId, conversation.id) && !item.deletedAt);
  if (!message) throw failure('MESSAGE_NOT_FOUND', 'Message not found.', 404);
  const readBy = [...new Set([...(message.readBy || []).map(String), String(actor.id)])];
  const updated = updateRows('request_messages', [{ column: 'id', value: message.id }], { readBy }).data[0];
  if (membership) updateRows('request_conversation_members', [{ column: 'id', value: membership.id }], { lastReadMessageId: message.id, lastReadAt: nowIso() });
  publishRequestConversationEvent(request.id, 'message.read', { messageId: message.id, userId: actor.id, readAt: nowIso() });
  return messageDto(updated, request.id, actor);
}

function validateEmployee(employeeId) {
  const employee = userById(employeeId);
  const accountStatus = normalize(employee?.status);
  if (!employee || employee.disabled || (accountStatus && !['active', 'enabled'].includes(accountStatus)) || employee.role !== 'studio' || (employee.department && normalize(employee.department) !== 'studio')) {
    throw failure('INVALID_STUDIO_EMPLOYEE', 'Choose an active employee from the Studio Department.', 400);
  }
  return employee;
}

export function assignRequestEmployee(actor, requestId, payload = {}, { reassign = false } = {}) {
  if (!['studio_admin', 'super_admin'].includes(normalize(actor.role))) throw failure('ASSIGNMENT_FORBIDDEN', 'Only a Studio Admin can assign Studio employees.', 403);
  const { request, conversation } = assertRequestConversationAccess(actor, requestId, { write: true });
  const employee = validateEmployee(payload.employeeId ?? payload.assignedEmployeeId);
  const previousId = request.assignedEmployeeId || null;
  if (reassign && !previousId) throw failure('REQUEST_NOT_ASSIGNED', 'This request has no employee to reassign.', 409);
  if (previousId && same(previousId, employee.id)) return getRequestConversation(actor, request.id);
  const previousStatus = canonicalStatus(request.status);
  if (!['new', 'assigned', 'in_progress', 'waiting_for_information', 'changes_requested'].includes(previousStatus)) {
    throw failure('ASSIGNMENT_NOT_ALLOWED', `An employee cannot be assigned while this request is ${statusLabel(previousStatus)}.`, 409);
  }
  const timestamp = nowIso();
  if (previousId && !(request.collaboratorEmployeeIds || []).some((id) => same(id, previousId))) {
    const previousMember = activeMembership(conversation.id, previousId);
    if (previousMember) updateRows('request_conversation_members', [{ column: 'id', value: previousMember.id }], { leftAt: timestamp });
  }
  addMember(conversation, employee.id, 'assigned_employee', actor.id);
  for (const collaboratorId of payload.collaboratorIds || []) addMember(conversation, validateEmployee(collaboratorId).id, 'collaborator', actor.id);
  const nextStatus = previousStatus === 'new' ? 'assigned' : previousStatus;
  const updated = updateRows('studio_requests', [{ column: 'id', value: request.id }], { assignedEmployeeId: employee.id, status: nextStatus, updatedAt: timestamp }).data[0];
  syncLinkedTicketAssignment(updated, employee.id, previousId);
  if (previousStatus !== nextStatus) {
    insertRows('request_status_history', { requestId: request.id, previousStatus, newStatus: nextStatus, changedBy: actor.id, reason: `Assigned to ${employee.name || employee.email}.`, createdAt: timestamp });
    insertSystemMessage(updated, conversation, actor, 'status_change', `${actorLabel(actor)} changed the request status from ${statusLabel(previousStatus)} to ${statusLabel(nextStatus)} at ${new Date(timestamp).toLocaleString('en')}.`, { previousStatus, newStatus: nextStatus, changedBy: actor.id, at: timestamp });
  }
  const previous = previousId ? userById(previousId) : null;
  const body = previous
    ? `${previous?.name || 'The previous employee'} was replaced by ${employee.name || employee.email}. Reassigned by ${actorLabel(actor)} at ${new Date(timestamp).toLocaleString('en')}.`
    : `Request assigned to ${employee.name || employee.email} by ${actorLabel(actor)} at ${new Date(timestamp).toLocaleString('en')}.`;
  const system = insertSystemMessage(updated, conversation, actor, 'assignment', body, { previousEmployeeId: previousId, employeeId: employee.id, assignedBy: actor.id, at: timestamp });
  notifyMembers(updated, conversation, actor, previousId ? 'STUDIO_REQUEST_REASSIGNED' : 'STUDIO_REQUEST_ASSIGNED', previousId ? 'Studio request reassigned' : 'Studio request assigned', body, system.id);
  if (previousId && !same(previousId, actor.id)) createNotification({ userId: previousId, actorUserId: actor.id, type: 'STUDIO_REQUEST_REASSIGNED', title: 'Studio request reassigned', message: body, resourceType: 'studio_request', resourceId: request.id, actionUrl: `/studio/tasks`, metadata: { messageId: system.id }, eventKey: `STUDIO_REQUEST_REASSIGNED:${request.id}:${system.id}:${previousId}` });
  writeAuditLog({ actorUserId: actor.id, action: previousId ? 'studio_request.reassign' : 'studio_request.assign', resource: `studio_requests/${request.id}`, detail: body, previousValue: { assignedEmployeeId: previousId }, newValue: { assignedEmployeeId: employee.id } });
  const client = listRows('clients').data.find((item) => same(item.id, request.clientId));
  const event = listRows('events').data.find((item) => same(item.id, request.eventId));
  void dispatchStudioRequestAssignmentEmail({ request: updated, assignee: employee, actor, mode: previousId ? 'reassigned' : 'assigned', client, event }).catch(() => {});
  void scheduleStudioRequestReminders({ request: updated, assignee: employee }).catch(() => {});
  publishRequestConversationEvent(request.id, previousId ? 'request.reassigned' : 'request.assigned', { employee: safeUser(employee, 'assigned_employee'), previousEmployeeId: previousId, conversation: getRequestConversation(actor, request.id) });
  return getRequestConversation(actor, request.id);
}

function actorCanChangeStatus(actor, current, next) {
  const role = normalize(actor.role);
  if (['super_admin', 'manager'].includes(role)) return true;
  if (role === 'studio_admin') return !['approved', 'changes_requested'].includes(next);
  if (['account_manager', 'account_manager_admin'].includes(role)) return (current === 'ready_for_account_manager_review' && ['changes_requested', 'approved'].includes(next)) || next === 'cancelled';
  if (role === 'studio') return ['in_progress', 'waiting_for_information', 'ready_for_account_manager_review'].includes(next);
  return false;
}

export function changeRequestStatus(actor, requestId, nextValue, note = '') {
  const { request, conversation } = assertRequestConversationAccess(actor, requestId);
  const previous = canonicalStatus(request.status);
  const next = canonicalStatus(nextValue);
  if (!REQUEST_STATUSES.includes(next)) throw failure('INVALID_STATUS', 'Invalid Studio request status.', 400);
  if (previous !== next && !(TRANSITIONS[previous] || []).includes(next)) throw failure('INVALID_STATUS_TRANSITION', `Cannot move this request from ${statusLabel(previous)} to ${statusLabel(next)}.`, 409);
  if (!actorCanChangeStatus(actor, previous, next)) throw failure('STATUS_CHANGE_FORBIDDEN', 'You cannot make this request status change.', 403);
  const timestamp = nowIso();
  const reason = cleanText(note, 1000);
  const updated = updateRows('studio_requests', [{ column: 'id', value: request.id }], { status: next, updatedAt: timestamp, ...(next === 'approved' ? { approvedAt: timestamp, approvedBy: actor.id } : {}), ...(next === 'closed' ? { completedAt: timestamp } : {}) }).data[0];
  updateRows('request_conversations', [{ column: 'id', value: conversation.id }], { updatedAt: timestamp, closedAt: TERMINAL_STATUSES.has(next) ? timestamp : null });
  insertRows('request_status_history', { requestId: request.id, previousStatus: previous, newStatus: next, changedBy: actor.id, reason, createdAt: timestamp });
  const body = `${actorLabel(actor)} changed the request status from ${statusLabel(previous)} to ${statusLabel(next)} at ${new Date(timestamp).toLocaleString('en')}.${reason ? ` Note: ${reason}` : ''}`;
  const system = insertSystemMessage(updated, conversation, actor, 'status_change', body, { previousStatus: previous, newStatus: next, changedBy: actor.id, reason, at: timestamp });
  if (next === 'closed') publishRequestConversationEvent(request.id, 'request.closed', { messageId: system.id, closedAt: timestamp });
  if (previous === 'closed' && next !== 'closed') publishRequestConversationEvent(request.id, 'request.reopened', { messageId: system.id, reopenedAt: timestamp });
  notifyMembers(updated, conversation, actor, `STUDIO_REQUEST_${next.toUpperCase()}`, `${updated.requestNumber || 'Studio request'}: ${statusLabel(next)}`, body, system.id);
  writeAuditLog({ actorUserId: actor.id, action: 'studio_request.status.change', resource: `studio_requests/${request.id}`, detail: body, previousValue: { status: previous }, newValue: { status: next }, metadata: { reason } });
  return getRequestConversation(actor, request.id);
}

export function closeRequest(actor, requestId, note = '') {
  if (!['studio_admin', 'manager', 'super_admin'].includes(normalize(actor.role))) throw failure('CLOSE_FORBIDDEN', 'Only an authorized manager can close this request.', 403);
  return changeRequestStatus(actor, requestId, 'closed', note);
}
export function reopenRequest(actor, requestId, note = '') {
  if (!['studio_admin', 'manager', 'super_admin'].includes(normalize(actor.role))) throw failure('REOPEN_FORBIDDEN', 'Only an authorized manager can reopen this request.', 403);
  return changeRequestStatus(actor, requestId, 'in_progress', note);
}

function extension(name) { return String(name || '').toLowerCase().match(/\.[^.]+$/)?.[0] || ''; }
function safeFileName(name) { return cleanText(name, 180).replace(/[\\/:*?"<>|]+/g, '_') || 'attachment'; }
function decodeBase64(value) {
  const source = String(value || '');
  const encoded = source.includes(',') ? source.slice(source.indexOf(',') + 1) : source;
  if (!encoded || !/^[A-Za-z0-9+/=\r\n]+$/.test(encoded)) throw failure('INVALID_FILE_CONTENT', 'Attachment content is invalid.', 400);
  return Buffer.from(encoded, 'base64');
}
function contentMatchesMime(body, mimeType) {
  if (!Buffer.isBuffer(body) || body.length < 4) return false;
  if (mimeType === 'image/jpeg') return body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff;
  if (mimeType === 'image/png') return body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mimeType === 'image/webp') return body.length >= 12 && body.toString('ascii', 0, 4) === 'RIFF' && body.toString('ascii', 8, 12) === 'WEBP';
  if (mimeType === 'application/pdf') return body.toString('ascii', 0, 5) === '%PDF-';
  if (mimeType === 'video/mp4') return body.length >= 12 && body.toString('ascii', 4, 8) === 'ftyp';
  if (mimeType === 'application/zip' || mimeType === 'application/x-zip-compressed' || mimeType.includes('openxmlformats-officedocument')) {
    return body[0] === 0x50 && body[1] === 0x4b && [[0x03, 0x04], [0x05, 0x06], [0x07, 0x08]].some(([left, right]) => body[2] === left && body[3] === right);
  }
  return false;
}

export async function uploadRequestAttachment(actor, requestId, payload = {}, { storageService = new OneDriveStorageService() } = {}) {
  const { request, conversation } = assertRequestConversationAccess(actor, requestId, { write: true });
  const originalName = safeFileName(payload.fileName || payload.name);
  const suppliedMimeType = cleanText(payload.mimeType || payload.contentType, 120).toLowerCase();
  const ext = extension(originalName);
  const expectedMimeTypes = MIME_TYPES_BY_EXTENSION[ext] || [];
  const mimeType = !suppliedMimeType || suppliedMimeType === 'application/octet-stream' ? expectedMimeTypes[0] : suppliedMimeType;
  if (!ALLOWED_EXTENSIONS.has(ext) || !expectedMimeTypes.includes(mimeType) || (!ALLOWED_MIME_TYPES.has(mimeType) && mimeType !== 'application/x-zip-compressed')) throw failure('FILE_TYPE_NOT_ALLOWED', 'This file type is not allowed or does not match its extension.', 400);
  const body = decodeBase64(payload.contentBase64 || payload.dataUrl);
  if (!body.byteLength || body.byteLength > MAX_ATTACHMENT_BYTES) throw failure('FILE_SIZE_INVALID', `Attachments must be no larger than ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB.`, 400);
  if (!contentMatchesMime(body, mimeType)) throw failure('FILE_CONTENT_MISMATCH', 'The file content does not match its declared type.', 400);
  const inspection = await storageService.ensureRootFolder({ dryRun: false });
  const driveId = inspection.drive?.id || inspection.driveId;
  const rootId = inspection.targetRoot?.id || inspection.rootItem?.id || inspection.rootItemId;
  if (!driveId || !rootId) throw failure('STORAGE_UNAVAILABLE', 'OneDrive storage is unavailable.', 503);
  const baseFolder = await storageService.ensureFolder(driveId, rootId, 'Studio_Request_Conversations', { conflictBehavior: 'fail' });
  const requestFolder = await storageService.ensureFolder(driveId, baseFolder.id, safeFileName(request.requestNumber || `SR-${request.id}`), { conflictBehavior: 'fail' });
  const storedName = `${randomUUID()}-${originalName}`;
  const item = body.byteLength <= 4 * 1024 * 1024
    ? await storageService.uploadSmallFile(driveId, requestFolder.id, storedName, body, { contentType: mimeType, conflictBehavior: 'fail' })
    : await storageService.uploadLargeFile(driveId, requestFolder.id, storedName, body, { contentType: mimeType, conflictBehavior: 'fail' });
  if (item?.malware) {
    if (storageService.deleteItem) {
      try { await storageService.deleteItem(driveId, item.id); } catch { /* quarantine metadata is not persisted */ }
    }
    throw failure('MALWARE_DETECTED', 'The storage provider rejected this attachment as unsafe.', 422);
  }
  const attachment = insertRows('request_message_attachments', { id: randomUUID(), conversationId: conversation.id, messageId: null, uploadedBy: actor.id, storageProvider: 'onedrive', storageFileId: item.id, storageDriveId: driveId, originalName, mimeType, sizeBytes: body.byteLength, thumbnailReference: null, createdAt: nowIso() }).data[0];
  writeAuditLog({ actorUserId: actor.id, action: 'studio_request.attachment.upload', resource: `studio_requests/${request.id}`, detail: `Uploaded ${originalName} to the private request conversation.`, metadata: { attachmentId: attachment.id, sizeBytes: body.byteLength } });
  publishRequestConversationEvent(request.id, 'attachment.uploaded', { attachment: attachmentDto(attachment, request.id), uploadedBy: actor.id });
  return attachmentDto(attachment, request.id);
}

export async function getRequestAttachmentContent(actor, requestId, attachmentId, mode = 'download') {
  const { conversation } = assertRequestConversationAccess(actor, requestId);
  const attachment = listRows('request_message_attachments').data.find((item) => same(item.id, attachmentId) && same(item.conversationId, conversation.id));
  if (!attachment) throw failure('ATTACHMENT_NOT_FOUND', 'Attachment not found.', 404);
  if (!attachment.storageDriveId || !attachment.storageFileId) throw failure('ATTACHMENT_UNAVAILABLE', 'Attachment storage reference is unavailable.', 409);
  return { body: await getItemContentBuffer(attachment.storageDriveId, attachment.storageFileId), contentType: attachment.mimeType || 'application/octet-stream', fileName: safeFileName(attachment.originalName), disposition: mode === 'preview' ? 'inline' : 'attachment' };
}

export function addRequestCollaborator(actor, requestId, employeeId) {
  if (!['studio_admin', 'super_admin'].includes(normalize(actor.role))) throw failure('PARTICIPANT_FORBIDDEN', 'Only a Studio Admin can manage participants.', 403);
  const { request, conversation } = assertRequestConversationAccess(actor, requestId, { write: true });
  const employee = validateEmployee(employeeId);
  addMember(conversation, employee.id, 'collaborator', actor.id);
  const collaborators = [...new Set([...(request.collaboratorEmployeeIds || []).map(String), String(employee.id)])];
  const updated = updateRows('studio_requests', [{ column: 'id', value: request.id }], { collaboratorEmployeeIds: collaborators, updatedAt: nowIso() }).data[0] || request;
  syncLinkedTicketCollaborator(updated, employee.id, true);
  const system = insertSystemMessage(request, conversation, actor, 'system', `${employee.name || employee.email} was added to the request conversation by ${actor.name || actor.email}.`, { employeeId: employee.id, addedBy: actor.id });
  notifyMembers(request, conversation, actor, 'STUDIO_REQUEST_PARTICIPANT_ADDED', 'Request collaborator added', system.body, system.id);
  writeAuditLog({ actorUserId: actor.id, action: 'studio_request.participant.add', resource: `studio_requests/${request.id}`, detail: system.body, newValue: { employeeId: employee.id, memberRole: 'collaborator' } });
  publishRequestConversationEvent(request.id, 'conversation.member_added', { participant: safeUser(employee, 'collaborator') });
  return getRequestConversation(actor, request.id);
}

export function removeRequestCollaborator(actor, requestId, employeeId) {
  if (!['studio_admin', 'super_admin'].includes(normalize(actor.role))) throw failure('PARTICIPANT_FORBIDDEN', 'Only a Studio Admin can manage participants.', 403);
  const { request, conversation } = assertRequestConversationAccess(actor, requestId, { write: true });
  if (same(employeeId, request.createdBy) || same(employeeId, request.assignedStudioAdminId)) throw failure('PARTICIPANT_REQUIRED', 'The Account Manager and responsible Studio Admin cannot be removed.', 409);
  if (same(employeeId, request.assignedEmployeeId)) throw failure('ASSIGNED_EMPLOYEE_REQUIRED', 'Reassign the request before removing its assigned employee.', 409);
  const membership = activeMembership(conversation.id, employeeId);
  if (!membership) throw failure('PARTICIPANT_NOT_FOUND', 'Conversation participant not found.', 404);
  updateRows('request_conversation_members', [{ column: 'id', value: membership.id }], { leftAt: nowIso() });
  const updated = updateRows('studio_requests', [{ column: 'id', value: request.id }], { collaboratorEmployeeIds: (request.collaboratorEmployeeIds || []).filter((id) => !same(id, employeeId)), updatedAt: nowIso() }).data[0] || request;
  syncLinkedTicketCollaborator(updated, employeeId, false);
  const employee = userById(employeeId);
  const system = insertSystemMessage(request, conversation, actor, 'system', `${employee?.name || 'A collaborator'} was removed from the request conversation by ${actor.name || actor.email}.`, { employeeId, removedBy: actor.id });
  writeAuditLog({ actorUserId: actor.id, action: 'studio_request.participant.remove', resource: `studio_requests/${request.id}`, detail: system.body, previousValue: { employeeId, memberRole: membership.memberRole } });
  publishRequestConversationEvent(request.id, 'conversation.member_removed', { userId: employeeId });
  return getRequestConversation(actor, request.id);
}
