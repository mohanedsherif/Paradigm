import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { assertWorkflowStatus, assertWorkflowTransition, normalizeStatusCode, workflowInitial } from './accountManagerWorkflow.service.js';
import {
  accountManagerError,
  assertAssignedEvent,
  assertAuthorizedMediaVersion,
  assertAuthorizedPackageItem,
  assertOwnedFeedback,
  assertOwnedPhotoUpdate,
  assertPublishedPackageRecipient,
  isAccountManagerSupervisor
} from './accountManagerPolicy.service.js';
import { notifyAccountManagerResource, recordAccountManagerAction } from './accountManagerActivity.service.js';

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
  const photoUpdates = accessiblePhotoUpdates(actor).map((request) => ({ id: request.id, requestNumber: request.requestNumber || `PUR-${request.id}`, kind: 'photo_update', title: request.reason || 'Photo update request', eventId: request.eventId, status: code(request.status), priority: request.priority || 'normal', updatedAt: request.updatedAt || request.createdAt || request.created_at, href: `/account-manager/photo-updates/${request.id}` }));
  let items = [...photoUpdates];
  if (query.status) items = items.filter((item) => item.status === code(query.status));
  if (query.kind) items = items.filter((item) => item.kind === code(query.kind));
  items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  return paginate(items, query);
}
