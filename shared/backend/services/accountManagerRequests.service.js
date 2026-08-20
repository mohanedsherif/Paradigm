import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { assertWorkflowStatus, assertWorkflowTransition, normalizeStatusCode, workflowInitial } from './accountManagerWorkflow.service.js';
import { approveAccountManagerStudioPackage, listStudioPackagesForRequest, requestAccountManagerStudioChanges } from './studioPortal.service.js';
import {
  accountManagerError,
  assertAssignedClient,
  assertAssignedEvent,
  assertAuthorizedMediaVersion,
  assertAuthorizedPackageItem,
  assertOwnedFeedback,
  assertOwnedPhotoUpdate,
  assertPublishedPackageRecipient,
  assertStudioRequestParticipant,
  isAccountManagerSupervisor,
  safeSharedMessageDto,
  safeStudioRequestDto
} from './accountManagerPolicy.service.js';
import { notifyAccountManagerResource, recordAccountManagerAction } from './accountManagerActivity.service.js';
import {
  ensureStudioRequestTicket,
  getStudioTicketNotificationRecipientIds,
  mirrorAccountManagerSharedMessageToTicket
} from './studioRequestTicketBridge.service.js';
import { changeRequestStatus, recordRequestSubmission } from './requestConversation.service.js';

function nowIso() { return new Date().toISOString(); }
function text(value, max = 4000) { return String(value ?? '').trim().slice(0, max); }
function code(value) { return normalizeStatusCode(value); }
function requestLifecycleStatus(value) { const status = code(value); return ({ submitted: 'new', received_by_studio: 'new', waiting_for_account_manager: 'waiting_for_information', waiting_for_review: 'ready_for_account_manager_review', ready_for_review: 'ready_for_account_manager_review', completed: 'closed', archived: 'closed' })[status] || status; }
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw accountManagerError('VALIDATION_FAILED', `${field} must use YYYY-MM-DD.`, 400);
  }
  return String(value);
}

function requestCategories(requestId) {
  return listRows('studio_request_categories').data
    .filter((item) => String(item.requestId) === String(requestId) && !item.removedAt)
    .map((item) => ({ id: item.id, categoryId: item.categoryId, isRequired: Boolean(item.isRequired), notes: item.notes || '' }));
}

function requestDto(request, actor = null) {
  const statusHistory = listRows('request_status_history').data.filter((item) => String(item.requestId) === String(request.id)).sort((a, b) => String(a.createdAt || a.created_at).localeCompare(String(b.createdAt || b.created_at))).map((item) => ({ ...item, changedByName: listRows('users').data.find((user) => String(user.id) === String(item.changedBy))?.name || '' }));
  return {
    ...safeStudioRequestDto(request),
    categories: requestCategories(request.id),
    approvedAt: request.approvedAt || null,
    approvedBy: request.approvedBy || null,
    changeInstructions: request.changeInstructions || '',
    changesRequestedAt: request.changesRequestedAt || null,
    statusHistory,
    versions: actor ? listStudioPackagesForRequest(request.id) : []
  };
}

function accessibleStudioRequests(actor) {
  return listRows('studio_requests').data.filter((request) => {
    if (isAccountManagerSupervisor(actor)) return true;
    const delegatedManagers = new Set(list(request.delegatedAccountManagerIds).map(String));
    return String(request.createdBy) === String(actor.id) || delegatedManagers.has(String(actor.id));
  });
}

function resolveStudioParticipants(payload = {}) {
  if (list(payload.participantUserIds).length) {
    throw accountManagerError('PARTICIPANTS_MANAGED_BY_STUDIO', 'Studio employees and collaborators are managed by the Studio Admin.', 403);
  }
  const requestedIds = list([payload.assignedStudioAdminId]).filter(Boolean);
  const users = requestedIds.map((userId) => listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data);
  if (users.some((user) => !user || user.disabled || !['studio', 'studio_admin'].includes(user.role))) {
    throw accountManagerError('INVALID_STUDIO_PARTICIPANT', 'Studio request participants must be active Studio users.', 400);
  }
  if (payload.assignedStudioAdminId) {
    const assignedAdmin = users.find((user) => String(user.id) === String(payload.assignedStudioAdminId));
    if (assignedAdmin?.role !== 'studio_admin') throw accountManagerError('INVALID_STUDIO_ADMIN', 'Assigned Studio Admin must have the Studio Admin role.', 400);
  }
  return [...new Set(users.map((user) => user.id))];
}

function assertRequestMediaForEvent(actor, mediaVersionId, eventId) {
  const access = assertAuthorizedMediaVersion(actor, mediaVersionId, { requireCurrent: true, requireNotExpired: true });
  if (String(access.package.eventId) !== String(eventId)) {
    throw accountManagerError('MEDIA_NOT_FOUND', 'Media item was not published for this request event.', 404);
  }
  return access;
}

function replaceRequestCategories(requestId, categories) {
  const existing = listRows('studio_request_categories').data.filter((item) => String(item.requestId) === String(requestId));
  for (const item of existing) updateRows('studio_request_categories', [{ column: 'id', value: item.id }], { removedAt: nowIso() });
  return list(categories).map((entry) => insertRows('studio_request_categories', {
    requestId,
    categoryId: text(typeof entry === 'object' ? entry.categoryId || entry.id || entry.key : entry, 80),
    isRequired: typeof entry === 'object' ? entry.isRequired !== false : true,
    notes: typeof entry === 'object' ? text(entry.notes, 1000) : '',
    removedAt: null
  }).data[0]);
}

export function listAccountManagerStudioRequests(actor, query = {}) {
  let requests = accessibleStudioRequests(actor);
  if (query.eventId) { assertAssignedEvent(actor, query.eventId); requests = requests.filter((item) => String(item.eventId) === String(query.eventId)); }
  if (query.clientId) { assertAssignedClient(actor, query.clientId); requests = requests.filter((item) => String(item.clientId) === String(query.clientId)); }
  if (query.status) requests = requests.filter((item) => requestLifecycleStatus(item.status) === requestLifecycleStatus(query.status));
  requests.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  return paginate(requests.map(requestDto), query);
}

export function createAccountManagerStudioRequest(actor, payload = {}) {
  const event = assertAssignedEvent(actor, payload.eventId);
  const client = assertAssignedClient(actor, payload.clientId || event.clientId);
  if (String(event.clientId) !== String(client.id)) throw accountManagerError('EVENT_CLIENT_MISMATCH', 'Event does not belong to the selected client.', 400);
  const title = text(payload.title, 180);
  if (!title) throw accountManagerError('VALIDATION_FAILED', 'Request title is required.', 400);
  const selectedMediaVersionIds = list(payload.selectedMediaVersionIds || payload.selectedMedia);
  for (const mediaVersionId of selectedMediaVersionIds) assertRequestMediaForEvent(actor, mediaVersionId, event.id);
  const timestamp = nowIso();
  const requestedStatus = assertWorkflowStatus('studio_request', payload.status || workflowInitial('studio_request'));
  if (!['draft', 'submitted'].includes(requestedStatus)) throw accountManagerError('INVALID_STATUS', 'A new Studio request must be draft or submitted.', 400);
  const categoryInputs = payload.categories || payload.requiredCategories || [];
  const instructions = text(payload.instructions || payload.detail, 8000);
  const deadline = date(payload.deadline || payload.deliveryDeadline, 'deadline');
  const requestType = code(payload.requestType || 'other');
  const studioParticipants = resolveStudioParticipants(payload);
  if (requestedStatus === 'submitted' && (!instructions || !deadline || !requestType || !list(categoryInputs).length)) {
    throw accountManagerError('REQUEST_REQUIRED_FIELDS_MISSING', 'Submitted Studio requests require type, categories, instructions, and deadline.', 400);
  }
  let request = insertRows('studio_requests', {
    requestNumber: sequence('SR', 'studio_requests', 'requestNumber'),
    clientId: client.id,
    eventId: event.id,
    createdBy: actor.id,
    assignedStudioAdminId: payload.assignedStudioAdminId || null,
    participantUserIds: studioParticipants,
    delegatedAccountManagerIds: [],
    title,
    requestType,
    instructions,
    priority: code(payload.priority || 'normal'),
    deadline,
    selectedMediaVersionIds,
    referenceDocuments: list(payload.referenceDocuments),
    referenceImages: list(payload.referenceImages),
    outputPresets: list(payload.outputPresets),
    status: requestedStatus === 'submitted' ? 'new' : requestedStatus,
    submittedAt: requestedStatus === 'submitted' ? timestamp : null,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null
  }).data[0];
  replaceRequestCategories(request.id, categoryInputs);
  if (requestedStatus === 'submitted') recordRequestSubmission(request, actor);
  if (requestedStatus === 'submitted') request = notifyStudioRequestParticipants(request, actor, 'STUDIO_REQUEST_SUBMITTED', 'notifications.studioRequestSubmitted');
  recordAccountManagerAction({ actor, action: 'account_manager.studio_request.create', resourceType: 'studio_requests', resourceId: request.id, next: requestDto(request), detail: `Created Studio request ${request.requestNumber}.` });
  return requestDto(request);
}

export function getAccountManagerStudioRequest(actor, requestId) {
  return requestDto(assertStudioRequestParticipant(actor, requestId), actor);
}

export function updateAccountManagerStudioRequest(actor, requestId, payload = {}) {
  const current = assertStudioRequestParticipant(actor, requestId);
  const canEditContent = current.status === 'draft' || current.status === 'waiting_for_account_manager';
  const contentFields = ['title', 'requestType', 'instructions', 'priority', 'deadline', 'categories', 'requiredCategories', 'selectedMediaVersionIds'];
  if (!canEditContent && contentFields.some((field) => payload[field] !== undefined)) {
    throw accountManagerError('REQUEST_FIELDS_LOCKED', 'Request details are locked while Studio is processing it.', 409);
  }
  const patch = {};
  let conversationStatus = null;
  if (payload.title !== undefined) patch.title = text(payload.title, 180);
  if (payload.requestType !== undefined) patch.requestType = code(payload.requestType);
  if (payload.instructions !== undefined) patch.instructions = text(payload.instructions, 8000);
  if (payload.priority !== undefined) patch.priority = code(payload.priority);
  if (payload.deadline !== undefined) patch.deadline = date(payload.deadline, 'deadline');
  if (payload.selectedMediaVersionIds !== undefined) {
    patch.selectedMediaVersionIds = list(payload.selectedMediaVersionIds);
    patch.selectedMediaVersionIds.forEach((id) => assertRequestMediaForEvent(actor, id, current.eventId));
  }
  if (payload.status !== undefined) {
    const next = assertWorkflowTransition('studio_request', current.status, payload.status);
    const allowedForAccountManager = new Set(['draft', 'submitted', 'cancelled']);
    if (actor.role !== 'super_admin' && !allowedForAccountManager.has(next)) throw accountManagerError('STATUS_MANAGED_BY_STUDIO', 'This request status is managed by Studio.', 403);
    if (next === 'cancelled' && current.status !== 'draft') conversationStatus = next;
    else patch.status = next;
    if (next === 'submitted') patch.submittedAt = nowIso();
  }
  const isSubmitting = patch.status === 'submitted';
  if (isSubmitting) {
    const submittedCategories = payload.categories !== undefined || payload.requiredCategories !== undefined
      ? list(payload.categories || payload.requiredCategories)
      : requestCategories(current.id);
    if (!text(patch.instructions ?? current.instructions) || !(patch.deadline ?? current.deadline) || !(patch.requestType ?? current.requestType) || !submittedCategories.length) {
      throw accountManagerError('REQUEST_REQUIRED_FIELDS_MISSING', 'Submitted Studio requests require type, categories, instructions, and deadline.', 400);
    }
  }
  if (!Object.keys(patch).length && !conversationStatus && payload.categories === undefined && payload.requiredCategories === undefined) throw accountManagerError('VALIDATION_FAILED', 'No supported request changes were provided.', 400);
  if (isSubmitting) patch.status = 'new';
  patch.updatedAt = nowIso();
  let updated = updateRows('studio_requests', [{ column: 'id', value: current.id }], patch).data[0] || current;
  if (payload.categories !== undefined || payload.requiredCategories !== undefined) replaceRequestCategories(current.id, payload.categories || payload.requiredCategories || []);
  if (conversationStatus) {
    changeRequestStatus(actor, current.id, conversationStatus, payload.reason || payload.note || 'Request cancelled by Account Manager.');
    updated = listRows('studio_requests', { filters: [{ column: 'id', value: current.id }], single: true }).data || updated;
  }
  if (isSubmitting) {
    recordRequestSubmission(updated, actor, current.status);
    updated = notifyStudioRequestParticipants(updated, actor, 'STUDIO_REQUEST_SUBMITTED', 'notifications.studioRequestSubmitted');
  }
  recordAccountManagerAction({ actor, action: 'account_manager.studio_request.update', resourceType: 'studio_requests', resourceId: current.id, previous: requestDto(current), next: requestDto(updated), detail: 'Updated Studio request.' });
  return requestDto(updated);
}

export function submitAccountManagerStudioRequest(actor, requestId) {
  const current = assertStudioRequestParticipant(actor, requestId);
  const status = assertWorkflowTransition('studio_request', current.status, 'submitted');
  if (!requestCategories(current.id).length || !text(current.instructions) || !current.deadline || !current.requestType) {
    throw accountManagerError('REQUEST_REQUIRED_FIELDS_MISSING', 'Submitted Studio requests require type, categories, instructions, and deadline.', 400);
  }
  const timestamp = nowIso();
  let updated = updateRows('studio_requests', [{ column: 'id', value: current.id }], { status: status === 'submitted' ? 'new' : status, submittedAt: timestamp, updatedAt: timestamp }).data[0];
  recordRequestSubmission(updated, actor, current.status);
  updated = notifyStudioRequestParticipants(updated, actor, 'STUDIO_REQUEST_SUBMITTED', 'notifications.studioRequestSubmitted');
  recordAccountManagerAction({ actor, action: 'account_manager.studio_request.submit', resourceType: 'studio_requests', resourceId: current.id, previous: requestDto(current), next: requestDto(updated), detail: 'Submitted Studio request.' });
  return requestDto(updated);
}

// "Waiting for review" is the request-level state Studio moves a request into when it
// sends a delivery version (see studioRequestWorkspace.service.js#sendStudioRequestVersion) -
// It is the only state that transitions to both approved and changes_requested,
// matching the Account Manager's two review decisions.
function assertRequestAwaitingApproval(request) {
  if (!['waiting_for_review', 'ready_for_account_manager_review'].includes(normalizeStatusCode(request.status))) {
    throw accountManagerError('REQUEST_NOT_AWAITING_APPROVAL', 'This request has no delivered version waiting for your approval.', 409);
  }
}

function currentRequestPackage(requestId) {
  const packages = listStudioPackagesForRequest(requestId);
  return packages.at(-1) || null;
}

export async function approveAccountManagerStudioRequest(actor, requestId, payload = {}) {
  const current = assertStudioRequestParticipant(actor, requestId);
  assertRequestAwaitingApproval(current);
  const timestamp = nowIso();

  const prPackage = currentRequestPackage(current.id);
  if (prPackage) {
    try { await approveAccountManagerStudioPackage(prPackage.id, actor); } catch { /* package may already be in a terminal state; the request is the source of truth */ }
  }

  changeRequestStatus(actor, current.id, 'approved', payload.note || 'Final delivery approved.');
  const updated = updateRows('studio_requests', [{ column: 'id', value: current.id }], { approvedVersionId: payload.versionId || prPackage?.id || null, updatedAt: timestamp }).data[0];
  notifyStudioRequestParticipants(updated, actor, 'STUDIO_REQUEST_APPROVED', 'notifications.studioRequestApproved');
  recordAccountManagerAction({ actor, action: 'account_manager.studio_request.approve', resourceType: 'studio_requests', resourceId: current.id, previous: requestDto(current), next: requestDto(updated), detail: 'Approved Studio request delivery.' });
  return requestDto(updated, actor);
}

export function requestAccountManagerStudioRequestChanges(actor, requestId, payload = {}) {
  const current = assertStudioRequestParticipant(actor, requestId);
  assertRequestAwaitingApproval(current);
  const instructions = text(payload.instructions || payload.comment, 4000);
  if (!instructions) throw accountManagerError('VALIDATION_FAILED', 'Change instructions are required.', 400);
  const timestamp = nowIso();

  const prPackage = currentRequestPackage(current.id);
  if (prPackage) {
    try { requestAccountManagerStudioChanges(prPackage.id, { comment: instructions }, actor); } catch { /* package may already be in a terminal state; the request is the source of truth */ }
  }

  changeRequestStatus(actor, current.id, 'changes_requested', instructions);
  const updated = updateRows('studio_requests', [{ column: 'id', value: current.id }], {
    changeInstructions: instructions,
    changesRequestedAt: timestamp,
    changesRequestedBy: actor.id,
    updatedAt: timestamp
  }).data[0];
  notifyStudioRequestParticipants(updated, actor, 'STUDIO_REQUEST_CHANGES_REQUESTED', 'notifications.studioRequestChangesRequested');
  recordAccountManagerAction({ actor, action: 'account_manager.studio_request.request_changes', resourceType: 'studio_requests', resourceId: current.id, previous: requestDto(current), next: requestDto(updated), detail: 'Requested changes on Studio request.' });
  return requestDto(updated, actor);
}

function notifyStudioRequestParticipants(request, actor, type, translationKey, eventDiscriminator = '') {
  const linked = ensureStudioRequestTicket(request, actor);
  if (!linked.ticket) return linked.request;
  const recipients = getStudioTicketNotificationRecipientIds(linked.ticket);
  for (const userId of recipients) {
    notifyAccountManagerResource({ userId, type, translationKey, translationParamsJson: { requestNumber: linked.request.requestNumber, title: linked.request.title }, resourceType: 'ticket', resourceId: linked.ticket.id, priority: linked.request.priority === 'urgent' ? 'URGENT' : 'IMPORTANT', eventKey: `${type}:${linked.ticket.id}:${eventDiscriminator || linked.request.id}:${userId}` });
  }
  return linked.request;
}

export function listAccountManagerStudioRequestMessages(actor, requestId, query = {}) {
  assertStudioRequestParticipant(actor, requestId);
  const visibleMessages = listRows('shared_request_messages').data
    .filter((message) => String(message.requestId) === String(requestId) && message.visibility === 'shared_with_account_manager');
  const messages = visibleMessages
    .map((message) => {
      const readBy = Array.isArray(message.readBy) ? message.readBy : [];
      if (readBy.map(String).includes(String(actor.id))) return message;
      return updateRows('shared_request_messages', [{ column: 'id', value: message.id }], { readBy: [...readBy, actor.id] }).data[0] || message;
    })
    .map(safeSharedMessageDto)
    .filter(Boolean)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return paginate(messages, query);
}

export function createAccountManagerStudioRequestMessage(actor, requestId, payload = {}) {
  const request = assertStudioRequestParticipant(actor, requestId);
  const content = text(payload.content || payload.body, 8000);
  const attachments = list(payload.attachments).map((attachment) => ({ id: attachment.id || null, name: text(attachment.name, 255), mediaType: text(attachment.mediaType || attachment.type, 80), size: Number(attachment.size || 0) }));
  const mediaReferences = list(payload.mediaReferences);
  mediaReferences.forEach((mediaVersionId) => assertRequestMediaForEvent(actor, mediaVersionId, request.eventId));
  if (!content && !attachments.length) throw accountManagerError('VALIDATION_FAILED', 'Message content or an attachment is required.', 400);
  if (payload.replyToMessageId) {
    const reply = listRows('shared_request_messages', { filters: [{ column: 'id', value: payload.replyToMessageId }], single: true }).data;
    if (!reply || String(reply.requestId) !== String(request.id) || reply.visibility !== 'shared_with_account_manager') throw accountManagerError('MESSAGE_NOT_FOUND', 'Reply message not found.', 404);
  }
  const message = insertRows('shared_request_messages', {
    requestId: request.id,
    senderId: actor.id,
    content,
    visibility: 'shared_with_account_manager',
    replyToMessageId: payload.replyToMessageId || null,
    attachments,
    mediaReferences,
    messageType: payload.messageType === 'system' ? 'text' : code(payload.messageType || 'text'),
    readBy: [actor.id],
    createdAt: nowIso(),
    editedAt: null
  }).data[0];
  const linked = ensureStudioRequestTicket(request, actor);
  if (linked.ticket) mirrorAccountManagerSharedMessageToTicket(linked.request, message, linked.ticket);
  recordAccountManagerAction({ actor, action: 'account_manager.studio_request.message', resourceType: 'studio_requests', resourceId: request.id, next: { messageId: message.id }, detail: 'Added a shared Studio request message.' });
  notifyStudioRequestParticipants(linked.request, actor, 'STUDIO_REQUEST_MESSAGE', 'notifications.studioRequestMessage', message.id);
  return safeSharedMessageDto(message);
}

function feedbackDto(feedback) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: feedback.publishedPackageId }], single: true }).data;
  const packageItem = feedback.packageItemId
    ? listRows('studio_pr_package_items', { filters: [{ column: 'id', value: feedback.packageItemId }], single: true }).data
    : null;
  const mediaVersionId = feedback.mediaVersionId || packageItem?.mediaVersionId || null;
  const mediaVersion = mediaVersionId
    ? listRows('studio_media_versions', { filters: [{ column: 'id', value: mediaVersionId }], single: true }).data
    : null;
  const mediaAsset = mediaVersion
    ? listRows('studio_media_assets', { filters: [{ column: 'id', value: mediaVersion.mediaAssetId }], single: true }).data
    : null;
  return {
    id: feedback.id,
    publishedPackageId: feedback.publishedPackageId,
    packageItemId: feedback.packageItemId || null,
    mediaVersionId,
    packageName: prPackage?.name || '',
    eventId: prPackage?.eventId || mediaAsset?.eventId || null,
    fileName: mediaVersion?.fileName || mediaAsset?.originalFileName || '',
    proposalId: feedback.proposalId || null,
    photoUpdateRequestId: feedback.photoUpdateRequestId || null,
    authorId: feedback.authorId,
    feedbackType: feedback.feedbackType,
    comment: feedback.comment,
    priority: feedback.priority,
    status: feedback.status,
    studioResponse: feedback.studioResponse || '',
    createdAt: feedback.createdAt || feedback.created_at,
    updatedAt: feedback.updatedAt || feedback.updated_at || null,
    resolvedAt: feedback.resolvedAt || null
  };
}

function accessibleFeedback(actor) {
  return listRows('package_feedback').data.filter((feedback) => {
    try { assertPublishedPackageRecipient(actor, feedback.publishedPackageId); return isAccountManagerSupervisor(actor) || String(feedback.authorId) === String(actor.id); } catch (_error) { return false; }
  });
}

export function listAccountManagerFeedback(actor, query = {}) {
  let items = accessibleFeedback(actor);
  if (query.status) items = items.filter((item) => item.status === code(query.status));
  if (query.packageId) { assertPublishedPackageRecipient(actor, query.packageId); items = items.filter((item) => String(item.publishedPackageId) === String(query.packageId)); }
  items.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return paginate(items.map(feedbackDto), query);
}

export function createAccountManagerFeedback(actor, payload = {}) {
  const prPackage = assertPublishedPackageRecipient(actor, payload.publishedPackageId || payload.packageId);
  const expiresAt = Date.parse(prPackage.expiresAt || '');
  if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) throw accountManagerError('PACKAGE_EXPIRED', 'This published package has expired.', 410);
  let packageItemId = payload.packageItemId || payload.itemId || null;
  let mediaVersionId = payload.mediaVersionId || null;
  if (packageItemId) {
    const access = assertAuthorizedPackageItem(actor, packageItemId, { requireCurrent: true, requireNotExpired: true });
    if (String(access.package.id) !== String(prPackage.id)) throw accountManagerError('PACKAGE_ITEM_NOT_FOUND', 'Package item not found.', 404);
    mediaVersionId = mediaVersionId || access.item.mediaVersionId;
  }
  if (mediaVersionId) {
    const access = assertAuthorizedMediaVersion(actor, mediaVersionId, { requireCurrent: true, requireNotExpired: true });
    if (String(access.package.id) !== String(prPackage.id)) throw accountManagerError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
  }
  const comment = text(payload.comment || payload.body, 8000);
  if (!comment && code(payload.feedbackType) !== 'approved') throw accountManagerError('VALIDATION_FAILED', 'Feedback comment is required.', 400);
  const timestamp = nowIso();
  const feedback = insertRows('package_feedback', {
    publishedPackageId: prPackage.id,
    packageItemId,
    mediaVersionId,
    proposalId: payload.proposalId || null,
    photoUpdateRequestId: payload.photoUpdateRequestId || null,
    authorId: actor.id,
    feedbackType: code(payload.feedbackType || 'general_comment'),
    comment,
    priority: code(payload.priority || 'normal'),
    status: workflowInitial('feedback'),
    studioResponse: '',
    createdAt: timestamp,
    updatedAt: timestamp,
    resolvedAt: null
  }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.feedback.create', resourceType: 'package_feedback', resourceId: feedback.id, next: feedbackDto(feedback), detail: 'Created published media feedback.' });
  notifyAccountManagerResource({ userId: prPackage.studioOwnerId || prPackage.publishedBy, type: 'PACKAGE_FEEDBACK_CREATED', translationKey: 'notifications.packageFeedbackCreated', translationParamsJson: { packageName: prPackage.name }, resourceType: 'package_feedback', resourceId: feedback.id, priority: feedback.priority === 'urgent' ? 'URGENT' : 'IMPORTANT', eventKey: `package-feedback:${feedback.id}` });
  return feedbackDto(feedback);
}

export function getAccountManagerFeedback(actor, feedbackId) {
  const current = assertOwnedFeedback(actor, feedbackId);
  const readBy = Array.isArray(current.readBy) ? current.readBy : [];
  if (normalizeStatusCode(current.status) === 'studio_responded' && !readBy.map(String).includes(String(actor.id))) {
    const updated = updateRows('package_feedback', [{ column: 'id', value: current.id }], { readBy: [...readBy, actor.id] }).data[0];
    return feedbackDto(updated || current);
  }
  return feedbackDto(current);
}

export function updateAccountManagerFeedback(actor, feedbackId, payload = {}) {
  const current = assertOwnedFeedback(actor, feedbackId);
  const patch = {};
  if (payload.comment !== undefined) patch.comment = text(payload.comment, 8000);
  if (payload.feedbackType !== undefined) patch.feedbackType = code(payload.feedbackType);
  if (payload.priority !== undefined) patch.priority = code(payload.priority);
  if (payload.status !== undefined) {
    const next = assertWorkflowTransition('feedback', current.status, payload.status);
    if (next === 'studio_responded') {
      throw accountManagerError('STATUS_MANAGED_BY_STUDIO', 'Studio response status can only be set by Studio.', 403);
    }
    patch.status = next;
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported feedback changes were provided.', 400);
  patch.updatedAt = nowIso();
  if (patch.status === 'resolved') patch.resolvedAt = patch.updatedAt;
  if (patch.status === 'reopened') patch.resolvedAt = null;
  const updated = updateRows('package_feedback', [{ column: 'id', value: current.id }], patch).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.feedback.update', resourceType: 'package_feedback', resourceId: current.id, previous: feedbackDto(current), next: feedbackDto(updated), detail: 'Updated published media feedback.' });
  return feedbackDto(updated);
}

export function reopenAccountManagerFeedback(actor, feedbackId) {
  return updateAccountManagerFeedback(actor, feedbackId, { status: 'reopened' });
}

function photoUpdateDto(request) {
  const items = listRows('photo_update_items').data.filter((item) => String(item.photoUpdateRequestId) === String(request.id));
  return {
    id: request.id,
    requestNumber: request.requestNumber || `PUR-${request.id}`,
    publishedPackageId: request.publishedPackageId || null,
    eventId: request.eventId || null,
    createdBy: request.createdBy ?? request.requestedByUserId,
    assignedStudioAdminId: request.assignedStudioAdminId || null,
    reason: request.reason || '',
    instructions: request.instructions || '',
    priority: request.priority || 'normal',
    deadline: request.deadline || '',
    status: code(request.status || 'draft'),
    items: items.map((item) => ({ id: item.id, mediaVersionId: item.mediaVersionId, reason: item.reason || '', annotationJson: item.annotationJson || null, status: item.status || 'open', replacementVersionId: item.replacementVersionId || null })),
    createdAt: request.createdAt || request.created_at,
    updatedAt: request.updatedAt || request.updated_at || null,
    completedAt: request.completedAt || null
  };
}

function accessiblePhotoUpdates(actor) {
  return listRows('photo_update_requests').data.filter((request) => isAccountManagerSupervisor(actor) || String(request.createdBy ?? request.requestedByUserId) === String(actor.id));
}

export function listAccountManagerPhotoUpdates(actor, query = {}) {
  let items = accessiblePhotoUpdates(actor);
  if (query.status) items = items.filter((item) => code(item.status) === code(query.status));
  if (query.eventId) { assertAssignedEvent(actor, query.eventId); items = items.filter((item) => String(item.eventId) === String(query.eventId)); }
  items.sort((a, b) => String(b.createdAt || b.created_at || '').localeCompare(String(a.createdAt || a.created_at || '')));
  return paginate(items.map(photoUpdateDto), query);
}

export function createAccountManagerPhotoUpdate(actor, payload = {}) {
  const requestedMediaVersionIds = list(payload.items?.map((item) => item.mediaVersionId || item.id) || payload.mediaVersionIds || (payload.mediaVersionId ? [payload.mediaVersionId] : []));
  if (!requestedMediaVersionIds.length) throw accountManagerError('PHOTO_UPDATE_ITEMS_REQUIRED', 'Select at least one published media item.', 400);
  const firstAccess = assertAuthorizedMediaVersion(actor, requestedMediaVersionIds[0], { requireCurrent: true, requireNotExpired: true });
  const suppliedPackageId = payload.publishedPackageId || payload.packageId;
  if (suppliedPackageId && String(firstAccess.package.id) !== String(suppliedPackageId)) throw accountManagerError('MEDIA_NOT_FOUND', 'Media item was not published in the selected package.', 404);
  const prPackage = assertPublishedPackageRecipient(actor, suppliedPackageId || firstAccess.package.id);
  const event = assertAssignedEvent(actor, prPackage.eventId);
  if (payload.eventId && String(payload.eventId) !== String(event.id)) throw accountManagerError('EVENT_PACKAGE_MISMATCH', 'Selected package does not belong to this event.', 400);
  const itemInputs = payload.items?.length ? payload.items : requestedMediaVersionIds.map((mediaVersionId) => ({ mediaVersionId }));
  const timestamp = nowIso();
  const status = assertWorkflowStatus('photo_update', payload.status || 'submitted');
  if (!['draft', 'submitted'].includes(status)) throw accountManagerError('INVALID_STATUS', 'A new photo update must be draft or submitted.', 400);
  const reason = text(payload.reason, 1000);
  const instructions = text(payload.instructions, 8000);
  const deadline = date(payload.deadline, 'deadline');
  if (status === 'submitted' && (!reason || !instructions || !deadline || !itemInputs.length)) {
    throw accountManagerError('PHOTO_UPDATE_REQUIRED_FIELDS_MISSING', 'Submitted photo updates require a reason, instructions, deadline, and at least one media item.', 400);
  }
  const authorizedItems = itemInputs.map((input) => {
    const mediaVersionId = input.mediaVersionId || input.id;
    const access = assertAuthorizedMediaVersion(actor, mediaVersionId, { requireCurrent: true, requireNotExpired: true });
    if (String(access.package.id) !== String(prPackage.id)) throw accountManagerError('MEDIA_NOT_FOUND', 'Media item not found in this package.', 404);
    return { input, mediaVersionId };
  });
  const request = insertRows('photo_update_requests', {
    requestNumber: sequence('PUR', 'photo_update_requests', 'requestNumber'),
    publishedPackageId: prPackage.id,
    eventId: event.id,
    createdBy: actor.id,
    requestedByUserId: actor.id,
    assignedStudioAdminId: payload.assignedStudioAdminId || prPackage.publishedBy || null,
    reason,
    instructions,
    priority: code(payload.priority || 'normal'),
    deadline,
    status,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null
  }).data[0];
  for (const { input, mediaVersionId } of authorizedItems) {
    insertRows('photo_update_items', { photoUpdateRequestId: request.id, mediaVersionId, reason: text(input.reason || payload.reason, 1000), annotationJson: input.annotationJson || null, status: 'open', replacementVersionId: null });
  }
  const dto = photoUpdateDto(request);
  recordAccountManagerAction({ actor, action: 'account_manager.photo_update.create', resourceType: 'photo_update_requests', resourceId: request.id, next: dto, detail: `Created photo update ${request.requestNumber}.` });
  notifyAccountManagerResource({ userId: request.assignedStudioAdminId, type: 'PHOTO_UPDATE_REQUESTED', translationKey: 'notifications.photoUpdateRequested', translationParamsJson: { requestNumber: request.requestNumber }, resourceType: 'photo_update', resourceId: request.id, priority: request.priority === 'urgent' ? 'URGENT' : 'IMPORTANT', eventKey: `photo-update:${request.id}` });
  return dto;
}

export function getAccountManagerPhotoUpdate(actor, requestId) {
  return photoUpdateDto(assertOwnedPhotoUpdate(actor, requestId));
}

export function updateAccountManagerPhotoUpdate(actor, requestId, payload = {}) {
  const current = assertOwnedPhotoUpdate(actor, requestId);
  const patch = {};
  if (current.status === 'draft') {
    if (payload.reason !== undefined) patch.reason = text(payload.reason, 1000);
    if (payload.instructions !== undefined) patch.instructions = text(payload.instructions, 8000);
    if (payload.priority !== undefined) patch.priority = code(payload.priority);
    if (payload.deadline !== undefined) patch.deadline = date(payload.deadline, 'deadline');
  }
  if (payload.status !== undefined) {
    const next = assertWorkflowTransition('photo_update', code(current.status), payload.status);
    const allowed = new Set(['submitted', 'changes_requested', 'completed', 'cancelled', 'archived']);
    if (!allowed.has(next)) throw accountManagerError('STATUS_MANAGED_BY_STUDIO', 'This photo update status is managed by Studio.', 403);
    const requestItems = listRows('photo_update_items').data.filter((item) => String(item.photoUpdateRequestId) === String(current.id));
    if (next === 'submitted') {
      const reason = patch.reason ?? current.reason;
      const instructions = patch.instructions ?? current.instructions;
      const deadline = patch.deadline ?? current.deadline;
      if (!reason || !instructions || !deadline || !requestItems.length) {
        throw accountManagerError('PHOTO_UPDATE_REQUIRED_FIELDS_MISSING', 'Submitted photo updates require a reason, instructions, deadline, and at least one media item.', 400);
      }
    }
    if (next === 'completed') {
      if (!requestItems.length || requestItems.some((item) => !item.replacementVersionId)) {
        throw accountManagerError('PHOTO_UPDATE_REPLACEMENT_REQUIRED', 'Every requested media item needs a replacement version before completion.', 409);
      }
      for (const item of requestItems) {
        const replacement = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.replacementVersionId }], single: true }).data;
        const source = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.mediaVersionId }], single: true }).data;
        if (!replacement || !source || String(replacement.mediaAssetId) !== String(source.mediaAssetId) || String(replacement.id) === String(source.id)) {
          throw accountManagerError('PHOTO_UPDATE_REPLACEMENT_INVALID', 'A replacement version is invalid.', 409);
        }
      }
    }
    patch.status = next;
    if (next === 'completed') patch.completedAt = nowIso();
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported photo update changes were provided.', 400);
  patch.updatedAt = nowIso();
  const updated = updateRows('photo_update_requests', [{ column: 'id', value: current.id }], patch).data[0];
  if (patch.status === 'changes_requested') {
    for (const item of listRows('photo_update_items').data.filter((candidate) => String(candidate.photoUpdateRequestId) === String(current.id))) {
      updateRows('photo_update_items', [{ column: 'id', value: item.id }], { status: 'changes_requested', updatedAt: patch.updatedAt });
    }
  }
  if (patch.status === 'completed') {
    for (const item of listRows('photo_update_items').data.filter((candidate) => String(candidate.photoUpdateRequestId) === String(current.id))) {
      updateRows('photo_update_items', [{ column: 'id', value: item.id }], { status: 'completed', updatedAt: patch.updatedAt });
      updateRows('studio_media_versions', [{ column: 'id', value: item.replacementVersionId }], { approvalStatus: 'approved', approvedAt: patch.updatedAt, approvedBy: actor.id });
    }
  }
  recordAccountManagerAction({ actor, action: 'account_manager.photo_update.update', resourceType: 'photo_update_requests', resourceId: current.id, previous: photoUpdateDto(current), next: photoUpdateDto(updated), detail: 'Updated photo update request.' });
  return photoUpdateDto(updated);
}

export function listAccountManagerRequests(actor, query = {}) {
  const studioRequests = accessibleStudioRequests(actor).map((request) => ({ id: request.id, requestNumber: request.requestNumber, kind: 'studio_request', title: request.title, eventId: request.eventId, status: request.status, priority: request.priority, updatedAt: request.updatedAt || request.createdAt, href: `/account-manager/studio-requests/${request.id}` }));
  const photoUpdates = accessiblePhotoUpdates(actor).map((request) => ({ id: request.id, requestNumber: request.requestNumber || `PUR-${request.id}`, kind: 'photo_update', title: request.reason || 'Photo update request', eventId: request.eventId, status: code(request.status), priority: request.priority || 'normal', updatedAt: request.updatedAt || request.createdAt || request.created_at, href: `/account-manager/photo-updates/${request.id}` }));
  let items = [...studioRequests, ...photoUpdates];
  if (query.status) items = items.filter((item) => item.status === code(query.status));
  if (query.kind) items = items.filter((item) => item.kind === code(query.kind));
  items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return paginate(items, query);
}
