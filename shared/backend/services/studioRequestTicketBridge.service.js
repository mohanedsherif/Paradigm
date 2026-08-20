import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { createNotification } from './notification.service.js';
import { findWorkflowTransitionPath, normalizeStatusCode } from './accountManagerWorkflow.service.js';

const SHARED_VISIBILITY = 'shared_with_account_manager';
const INTERNAL_VISIBILITY = 'studio_internal';
const STUDIO_ROLES = new Set(['studio', 'studio_admin']);
const TICKET_ELIGIBLE_REQUEST_STATUSES = new Set([
  'new', 'submitted', 'received_by_studio', 'assigned', 'in_progress',
  'waiting_for_account_manager', 'waiting_for_information', 'waiting_for_review',
  'ready_for_account_manager_review', 'changes_requested', 'approved', 'completed', 'closed'
]);

function nowIso() { return new Date().toISOString(); }
function ids(value) { return Array.isArray(value) ? [...new Set(value.filter(Boolean).map(String))] : []; }

function getUser(userId) {
  return listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
}

function isActiveStudioUser(user) {
  return Boolean(user && !user.disabled && STUDIO_ROLES.has(user.role));
}

function getStudioRequest(requestOrId) {
  if (requestOrId && typeof requestOrId === 'object') return requestOrId;
  return listRows('studio_requests', { filters: [{ column: 'id', value: requestOrId }], single: true }).data;
}

function getLinkedRequestForTicket(ticket) {
  const requestId = ticket?.accountManagerRequestId;
  if (!requestId) return null;
  const request = getStudioRequest(requestId);
  if (!request) return null;
  const exactLink = ticket.bridgeSource === 'account_manager_studio_request'
    && String(request.studioTicketId || '') === String(ticket.id)
    && String(ticket.accountManagerRequestId || '') === String(request.id)
    && normalizeStatusCode(ticket.relatedResourceType) === 'studio_request'
    && String(ticket.relatedResourceId || '') === String(request.id);
  if (!exactLink) return null;
  return request;
}

function safeAttachments(value) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => ({
    id: item?.id || null,
    name: String(item?.name || '').trim().slice(0, 255),
    mediaType: String(item?.mediaType || item?.type || '').trim().slice(0, 80),
    size: Math.max(0, Number(item?.size || 0))
  }));
}

function ticketCategory(requestType) {
  const type = normalizeStatusCode(requestType);
  if (type.includes('pricing')) return 'Pricing';
  if (type.includes('design')) return 'Design';
  if (type.includes('proposal')) return 'Proposal';
  if (type.includes('revision') || type.includes('update')) return 'Revision Request';
  if (type.includes('metadata')) return 'Metadata';
  if (type.includes('upload')) return 'Media Upload';
  if (type.includes('edit') || type.includes('retouch')) return 'Media Editing';
  if (type.includes('pr') || type.includes('package')) return 'PR Preparation';
  return 'Internal Request';
}

function ticketPriority(priority) {
  const normalized = normalizeStatusCode(priority || 'normal');
  if (normalized === 'urgent') return 'Urgent';
  if (normalized === 'high') return 'High';
  if (normalized === 'low') return 'Low';
  return 'Normal';
}

function studioParticipants(request) {
  const requested = ids([request.assignedStudioAdminId, request.assignedEmployeeId, ...(request.collaboratorEmployeeIds || [])]);
  let users = requested.map(getUser).filter(isActiveStudioUser);
  if (!users.length) {
    users = listRows('users').data.filter((user) => isActiveStudioUser(user) && user.role === 'studio_admin');
  }
  if (!users.length) users = listRows('users').data.filter(isActiveStudioUser);
  return [...new Map(users.map((user) => [String(user.id), user])).values()];
}

function findLinkedTicket(request) {
  if (request.studioTicketId) {
    const byId = listRows('studio_tickets', { filters: [{ column: 'id', value: request.studioTicketId }], single: true }).data;
    if (byId) return byId;
  }
  return listRows('studio_tickets').data.find((ticket) => (
    ticket.bridgeSource === 'account_manager_studio_request'
    && String(ticket.accountManagerRequestId || '') === String(request.id)
  )) || null;
}

export function isAccountManagerSharedTicket(ticket) {
  return Boolean(ticket?.sharedWithAccountManager && getLinkedRequestForTicket(ticket));
}

export function getStudioTicketNotificationRecipientIds(ticket) {
  const candidateIds = ids([ticket?.createdByUserId, ticket?.assignedEmployeeId, ...(ticket?.participants || [])]);
  let recipients = candidateIds.map(getUser).filter(isActiveStudioUser);
  if (!recipients.length) {
    recipients = listRows('users').data.filter((user) => isActiveStudioUser(user) && user.role === 'studio_admin');
  }
  return [...new Set(recipients.map((user) => user.id))];
}

export function mirrorAccountManagerSharedMessageToTicket(requestOrId, message, ticketOverride = null) {
  const request = getStudioRequest(requestOrId);
  const ticket = ticketOverride || (request ? findLinkedTicket(request) : null);
  if (!request || !ticket || message?.visibility !== SHARED_VISIBILITY) return null;
  const existing = listRows('studio_ticket_messages').data.find((item) => (
    String(item.ticketId) === String(ticket.id)
    && String(item.sharedRequestMessageId || '') === String(message.id)
  ));
  if (existing) return existing;
  let replyToMessageId = null;
  if (message.replyToMessageId) {
    replyToMessageId = listRows('studio_ticket_messages').data.find((item) => (
      String(item.ticketId) === String(ticket.id)
      && String(item.sharedRequestMessageId || '') === String(message.replyToMessageId)
    ))?.id || null;
  }
  const mirrored = insertRows('studio_ticket_messages', {
    ticketId: ticket.id,
    senderUserId: message.senderId,
    body: String(message.content || '').trim(),
    messageType: 'account_manager',
    visibility: SHARED_VISIBILITY,
    sharedRequestMessageId: message.id,
    attachments: safeAttachments(message.attachments),
    replyToMessageId,
    editedAt: null,
    readBy: [message.senderId],
    createdAt: message.createdAt || message.created_at || nowIso()
  }).data[0];
  updateRows('studio_tickets', [{ column: 'id', value: ticket.id }], { updatedAt: mirrored.createdAt || nowIso() });
  return mirrored;
}

function synchronizeExistingSharedMessages(request, ticket) {
  for (const message of listRows('shared_request_messages').data.filter((item) => (
    String(item.requestId) === String(request.id) && item.visibility === SHARED_VISIBILITY
  ))) {
    mirrorAccountManagerSharedMessageToTicket(request, message, ticket);
  }
}

export function ensureStudioRequestTicket(requestOrId, actor = null) {
  let request = getStudioRequest(requestOrId);
  if (!request) {
    const error = new Error('Studio request not found.');
    error.status = 404;
    error.code = 'STUDIO_REQUEST_NOT_FOUND';
    throw error;
  }
  if (!TICKET_ELIGIBLE_REQUEST_STATUSES.has(normalizeStatusCode(request.status))) return { request, ticket: null };

  let ticket = findLinkedTicket(request);
  if (!ticket) {
    const participants = studioParticipants(request);
    const assignedUser = request.assignedStudioAdminId
      ? participants.find((user) => String(user.id) === String(request.assignedStudioAdminId))
      : null;
    const ticketOwner = assignedUser || participants.find((user) => user.role === 'studio_admin') || participants[0] || null;
    const timestamp = nowIso();
    ticket = insertRows('studio_tickets', {
      id: `studio-request-${request.id}`,
      ticketNumber: `ST-${1001 + listRows('studio_tickets').data.length}`,
      title: String(request.title || request.requestNumber || 'Account Manager Studio request').trim(),
      description: String(request.instructions || '').trim(),
      category: ticketCategory(request.requestType),
      priority: ticketPriority(request.priority),
      status: 'Open',
      createdByUserId: ticketOwner?.id || null,
      requestedByAccountManagerId: request.createdBy ?? request.requestedByUserId ?? actor?.id ?? null,
      assignedEmployeeId: assignedUser?.id || null,
      assignedTeam: 'Studio',
      participants: participants.map((user) => user.id),
      relatedResourceType: 'studio_request',
      relatedResourceId: request.id,
      accountManagerRequestId: request.id,
      bridgeSource: 'account_manager_studio_request',
      eventId: request.eventId || null,
      clientId: request.clientId || null,
      sharedWithAccountManager: true,
      dueDate: request.deadline || '',
      createdAt: timestamp,
      updatedAt: timestamp,
      resolvedAt: null,
      closedAt: null
    }).data[0];
    insertRows('studio_ticket_messages', {
      ticketId: ticket.id,
      senderUserId: ticketOwner?.id || null,
      body: `Studio request ${request.requestNumber || request.id} was submitted.`,
      messageType: 'system',
      visibility: INTERNAL_VISIBILITY,
      attachments: [],
      replyToMessageId: null,
      editedAt: null,
      readBy: ticketOwner ? [ticketOwner.id] : [],
      createdAt: timestamp
    });
  } else {
    const participants = studioParticipants(request).map((user) => user.id);
    const existingStudioParticipants = (ticket.participants || [])
      .map(getUser)
      .filter(isActiveStudioUser)
      .map((user) => user.id);
    ticket = updateRows('studio_tickets', [{ column: 'id', value: ticket.id }], {
      accountManagerRequestId: request.id,
      bridgeSource: 'account_manager_studio_request',
      relatedResourceType: 'studio_request',
      relatedResourceId: request.id,
      eventId: request.eventId || ticket.eventId || null,
      clientId: request.clientId || ticket.clientId || null,
      sharedWithAccountManager: true,
      participants: [...new Set([...existingStudioParticipants, ...participants])]
    }).data[0] || ticket;
  }

  request = updateRows('studio_requests', [{ column: 'id', value: request.id }], {
    studioTicketId: ticket.id,
    relatedResourceType: 'studio_ticket',
    relatedResourceId: ticket.id,
    updatedAt: nowIso()
  }).data[0] || request;
  synchronizeExistingSharedMessages(request, ticket);
  return { request, ticket };
}

export function mirrorStudioTicketMessageToAccountManager(ticket, ticketMessage, payload, actor) {
  if (payload?.visibility !== SHARED_VISIBILITY) return null;
  const request = getLinkedRequestForTicket(ticket);
  if (!ticket?.sharedWithAccountManager || !request) {
    const error = new Error('This ticket is not linked to an Account Manager Studio request.');
    error.status = 409;
    error.code = 'TICKET_NOT_SHARED_WITH_ACCOUNT_MANAGER';
    throw error;
  }
  const existing = listRows('shared_request_messages').data.find((item) => (
    String(item.studioTicketMessageId || '') === String(ticketMessage.id)
  ));
  if (existing) return existing;

  let replyToMessageId = null;
  if (ticketMessage.replyToMessageId) {
    const repliedTicketMessage = listRows('studio_ticket_messages', { filters: [{ column: 'id', value: ticketMessage.replyToMessageId }], single: true }).data;
    replyToMessageId = repliedTicketMessage?.sharedRequestMessageId || null;
  }
  const sharedMessage = insertRows('shared_request_messages', {
    requestId: request.id,
    senderId: actor.id,
    content: String(ticketMessage.body || '').trim(),
    visibility: SHARED_VISIBILITY,
    studioTicketMessageId: ticketMessage.id,
    replyToMessageId,
    attachments: safeAttachments(ticketMessage.attachments),
    mediaReferences: [],
    messageType: 'text',
    readBy: [actor.id],
    createdAt: ticketMessage.createdAt || ticketMessage.created_at || nowIso(),
    editedAt: null
  }).data[0];
  updateRows('studio_ticket_messages', [{ column: 'id', value: ticketMessage.id }], { sharedRequestMessageId: sharedMessage.id });
  updateRows('studio_requests', [{ column: 'id', value: request.id }], { updatedAt: nowIso() });

  const accountManagerRecipients = ids([
    request.createdBy ?? request.requestedByUserId,
    ...(request.delegatedAccountManagerIds || [])
  ]).map(getUser).filter((user) => user && !user.disabled && ['account_manager', 'account_manager_admin'].includes(user.role));
  for (const recipient of accountManagerRecipients) {
    createNotification({
      userId: recipient.id,
      type: 'STUDIO_REQUEST_MESSAGE',
      translationKey: 'notifications.studioRequestMessage',
      translationParamsJson: { requestNumber: request.requestNumber, title: request.title },
      resourceType: 'studio_request',
      resourceId: request.id,
      priority: 'NORMAL',
      eventKey: `studio-ticket-shared-message:${ticketMessage.id}:${recipient.id}`
    });
  }
  return sharedMessage;
}

const TICKET_STATUS_TO_REQUEST_STATUS = new Map([
  ['assigned', 'assigned'],
  ['in_progress', 'in_progress'],
  ['waiting_for_employee', 'in_progress'],
  ['waiting_for_manager', 'waiting_for_review'],
  ['waiting_for_account_manager', 'waiting_for_account_manager'],
  ['resolved', 'completed'],
  ['closed', 'completed'],
  ['reopened', 'in_progress'],
  ['cancelled', 'cancelled']
]);

// Once Studio finishes the auto-created video-production request for an
// approved photography delivery, the event's media collection closes:
// no more photographer uploads or Account Manager category edits (enforced
// in photographerUpload.service.js and accountManagerCommercial.service.js's
// assertReviewableTask). Idempotent via the event's own mediaClosed flag —
// safe to call on every ticket sync, not just the first time it completes.
function closeEventMediaIfVideoRequestCompleted(request) {
  if (!request || request.requestType !== 'video_production' || request.status !== 'completed') return;
  const event = listRows('events', { filters: [{ column: 'id', value: request.eventId }], single: true }).data;
  if (!event || event.mediaClosed) return;
  updateRows('events', [{ column: 'id', value: request.eventId }], {
    mediaClosed: true,
    mediaClosedAt: nowIso(),
    mediaClosedBy: `studio_request:${request.id}`,
    updatedAt: nowIso()
  });
}

export function syncStudioRequestStatusFromTicket(ticket, actor = null) {
  let request = getLinkedRequestForTicket(ticket);
  const target = TICKET_STATUS_TO_REQUEST_STATUS.get(normalizeStatusCode(ticket?.status));
  if (!request || !target) return request;
  const current = normalizeStatusCode(request.status);
  if (['cancelled', 'archived'].includes(current) || (current === 'completed' && target !== 'completed')) return request;
  const path = findWorkflowTransitionPath('studio_request', request.status, target);
  if (!path || path.slice(0, -1).some((status) => ['draft', 'cancelled', 'archived'].includes(status))) return request;
  for (const nextStatus of path) {
    const timestamp = nowIso();
    request = updateRows('studio_requests', [{ column: 'id', value: request.id }], {
      status: nextStatus,
      updatedAt: timestamp,
      statusUpdatedBy: actor?.id || null,
      ...(nextStatus === 'completed' ? { completedAt: timestamp } : {})
    }).data[0] || request;
  }
  closeEventMediaIfVideoRequestCompleted(request);
  return request;
}

export const studioTicketMessageVisibility = {
  internal: INTERNAL_VISIBILITY,
  sharedWithAccountManager: SHARED_VISIBILITY
};
