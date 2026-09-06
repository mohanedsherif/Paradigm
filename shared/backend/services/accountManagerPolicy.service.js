import { hasPermission } from '../config/permissions.js';
import { listRows } from './dataStore.service.js';

const PUBLISHED_PACKAGE_STATUSES = new Set([
  'published_to_account_manager',
  'viewed_by_account_manager',
  'changes_requested_by_account_manager',
  'republished',
  'approved_by_account_manager',
  'delivered'
]);
const ACCOUNT_MANAGEMENT_DEPARTMENT = 'account_management';

export function accountManagerError(code, message, status = 403) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

export function isAccountManagerSupervisor(actor) {
  return actor?.role === 'super_admin'
    || (actor?.role === 'account_manager_admin' && hasPermission(actor.role, 'account_manager.team.view'));
}

function ids(value) {
  return new Set((Array.isArray(value) ? value : []).map(String));
}

function activeAssignmentsFor(actor) {
  return listRows('account_manager_assignments').data.filter((assignment) => (
    String(assignment.accountManagerId) === String(actor?.id) && !assignment.removedAt
  ));
}

export function assignedClientIdSet(actor) {
  if (isAccountManagerSupervisor(actor)) return new Set(listRows('clients').data.map((client) => String(client.id)));
  const result = ids(actor?.assignedClientIds);
  for (const client of listRows('clients').data) {
    if (String(client.accountManagerUserId) === String(actor?.id)) result.add(String(client.id));
  }
  for (const assignment of activeAssignmentsFor(actor)) {
    if (assignment.clientId) result.add(String(assignment.clientId));
  }
  return result;
}

export function assignedEventIdSet(actor) {
  if (isAccountManagerSupervisor(actor)) return new Set(listRows('events').data.map((event) => String(event.id)));
  const result = ids(actor?.assignedEventIds);
  for (const event of listRows('events').data) {
    if (String(event.accountManagerUserId) === String(actor?.id)) result.add(String(event.id));
  }
  for (const assignment of activeAssignmentsFor(actor)) {
    if (assignment.eventId) result.add(String(assignment.eventId));
  }
  return result;
}

export function accountManagementDepartmentScope() {
  const userIds = new Set(listRows('users').data
    .filter((user) => user.department === ACCOUNT_MANAGEMENT_DEPARTMENT && !user.disabled)
    .map((user) => String(user.id)));
  const clients = listRows('clients').data.filter((client) => (
    (!client.department || client.department === ACCOUNT_MANAGEMENT_DEPARTMENT)
    && (!client.accountManagerUserId || userIds.has(String(client.accountManagerUserId)))
  ));
  const clientIds = new Set(clients.map((client) => String(client.id)));
  const events = listRows('events').data.filter((event) => (
    (!event.department || event.department === ACCOUNT_MANAGEMENT_DEPARTMENT)
    && clientIds.has(String(event.clientId))
    && (!event.accountManagerUserId || userIds.has(String(event.accountManagerUserId)))
  ));
  return { userIds, clientIds, eventIds: new Set(events.map((event) => String(event.id))) };
}

export function assertAssignedClient(actor, clientId) {
  const client = listRows('clients', { filters: [{ column: 'id', value: clientId }], single: true }).data;
  if (!client || !assignedClientIdSet(actor).has(String(client.id))) {
    throw accountManagerError('CLIENT_NOT_FOUND', 'Client not found.', 404);
  }
  return client;
}

export function assertAssignedEvent(actor, eventId) {
  const event = listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data;
  if (!event || !assignedEventIdSet(actor).has(String(event.id))) {
    throw accountManagerError('EVENT_NOT_FOUND', 'Event not found.', 404);
  }
  return event;
}

export function assertOwnedTask(actor, taskId) {
  const task = listRows('tasks', { filters: [{ column: 'id', value: taskId }], single: true }).data;
  const ownerId = task?.accountManagerId ?? task?.assigneeUserId ?? task?.assignedTo;
  const createdBy = task?.createdByUserId ?? task?.createdBy;
  if (!task || (!isAccountManagerSupervisor(actor) && String(ownerId || createdBy) !== String(actor?.id))) {
    throw accountManagerError('TASK_NOT_FOUND', 'Task not found.', 404);
  }
  return task;
}

export function assertStudioRequestParticipant(actor, requestId) {
  const request = listRows('studio_requests', { filters: [{ column: 'id', value: requestId }], single: true }).data;
  const delegatedManagers = ids(request?.delegatedAccountManagerIds);
  const creatorId = request?.createdBy ?? request?.requestedByUserId;
  const allowed = request && (
    isAccountManagerSupervisor(actor)
    || String(creatorId) === String(actor?.id)
    || delegatedManagers.has(String(actor?.id))
  );
  if (!allowed) throw accountManagerError('STUDIO_REQUEST_NOT_FOUND', 'Studio request not found.', 404);
  return request;
}

export function canAccessPublishedPackage(actor, prPackage) {
  if (!prPackage || !PUBLISHED_PACKAGE_STATUSES.has(String(prPackage.status))) return false;
  if (isAccountManagerSupervisor(actor)) return true;
  if (String(prPackage.accountManagerId) === String(actor?.id)) return true;
  return ids(prPackage.delegatedAccountManagerIds).has(String(actor?.id));
}

export function assertPublishedPackageRecipient(actor, packageId) {
  const prPackage = listRows('studio_pr_packages', { filters: [{ column: 'id', value: packageId }], single: true }).data;
  if (!canAccessPublishedPackage(actor, prPackage)) {
    throw accountManagerError('PACKAGE_NOT_FOUND', 'Package not found.', 404);
  }
  return prPackage;
}

export function listAccessiblePublishedPackages(actor) {
  return listRows('studio_pr_packages').data.filter((prPackage) => canAccessPublishedPackage(actor, prPackage));
}

export function assertAuthorizedPackageItem(actor, itemId, { requireCurrent = false, requireNotExpired = false } = {}) {
  const item = listRows('studio_pr_package_items', { filters: [{ column: 'id', value: itemId }], single: true }).data;
  const version = item
    ? listRows('studio_pr_package_versions', { filters: [{ column: 'id', value: item.packageVersionId }], single: true }).data
    : null;
  const prPackage = version
    ? listRows('studio_pr_packages', { filters: [{ column: 'id', value: version.packageId }], single: true }).data
    : null;
  const isCurrent = prPackage?.currentVersionId && String(version?.id) === String(prPackage.currentVersionId);
  const expiresAt = Date.parse(prPackage?.expiresAt || '');
  const expired = Number.isFinite(expiresAt) && expiresAt <= Date.now();
  if (
    !item
    || !version?.immutable
    || !canAccessPublishedPackage(actor, prPackage)
    || (requireCurrent && !isCurrent)
    || (requireNotExpired && expired)
  ) {
    throw accountManagerError('PACKAGE_ITEM_NOT_FOUND', 'Package item not found.', 404);
  }
  return { item, version, package: prPackage };
}

export function assertAuthorizedMediaVersion(actor, mediaVersionId, { forProposal = false, requireCurrent = false, requireNotExpired = false } = {}) {
  const mediaVersion = listRows('studio_media_versions', { filters: [{ column: 'id', value: mediaVersionId }], single: true }).data;
  if (!mediaVersion?.mediaAssetId) {
    throw accountManagerError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
  }
  const packageItems = listRows('studio_pr_package_items').data.filter((item) => String(item.mediaVersionId) === String(mediaVersionId));
  for (const item of packageItems) {
    try {
      const access = assertAuthorizedPackageItem(actor, item.id, { requireCurrent: requireCurrent || forProposal, requireNotExpired });
      const approvedMedia = ['approved', 'final'].includes(String(mediaVersion?.approvalStatus || '').toLowerCase())
        || String(item.approvalStatus || '').toLowerCase() === 'approved';
      const approvedPackage = ['approved_by_account_manager', 'delivered'].includes(access.package.status);
      const isCurrentPublishedVersion = Boolean(access.package.currentVersionId)
        && String(access.version.id) === String(access.package.currentVersionId)
        && access.version.immutable === true
        && Boolean(access.version.publishedAt);
      if (!forProposal || (approvedMedia && approvedPackage && isCurrentPublishedVersion)) {
        return { mediaVersion, ...access };
      }
    } catch (_error) {
      // Try the next publication containing this media version.
    }
  }
  throw accountManagerError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
}

export function assertOwnedFeedback(actor, feedbackId) {
  const feedback = listRows('package_feedback', { filters: [{ column: 'id', value: feedbackId }], single: true }).data;
  if (!feedback) throw accountManagerError('FEEDBACK_NOT_FOUND', 'Feedback not found.', 404);
  assertPublishedPackageRecipient(actor, feedback.publishedPackageId);
  if (!isAccountManagerSupervisor(actor) && String(feedback.authorId) !== String(actor.id)) {
    throw accountManagerError('FEEDBACK_NOT_FOUND', 'Feedback not found.', 404);
  }
  return feedback;
}

export function assertOwnedPhotoUpdate(actor, requestId) {
  const request = listRows('photo_update_requests', { filters: [{ column: 'id', value: requestId }], single: true }).data;
  if (!request || (!isAccountManagerSupervisor(actor) && String(request.createdBy ?? request.requestedByUserId) !== String(actor.id))) {
    throw accountManagerError('PHOTO_UPDATE_NOT_FOUND', 'Photo update request not found.', 404);
  }
  if (request.publishedPackageId) assertPublishedPackageRecipient(actor, request.publishedPackageId);
  return request;
}

export function assertOwnedPhotographerTask(actor, taskId) {
  const task = listRows('photographer_tasks', { filters: [{ column: 'id', value: taskId }], single: true }).data;
  const assignedEvents = assignedEventIdSet(actor);
  if (!task || (!isAccountManagerSupervisor(actor)
    && String(task.assignedBy ?? task.createdBy) !== String(actor.id)
    && !assignedEvents.has(String(task.eventId)))) {
    throw accountManagerError('PHOTOGRAPHER_TASK_NOT_FOUND', 'Photographer task not found.', 404);
  }
  return task;
}

export function assertOwnedProposal(actor, proposalId) {
  const proposal = listRows('proposals', { filters: [{ column: 'id', value: proposalId }], single: true }).data;
  if (!proposal || (!isAccountManagerSupervisor(actor) && String(proposal.ownerId) !== String(actor.id))) {
    throw accountManagerError('PROPOSAL_NOT_FOUND', 'Proposal not found.', 404);
  }
  return proposal;
}

export function safeClientDto(client) {
  return client && {
    id: client.id,
    clientCode: client.clientCode || client.code || String(client.id),
    name: client.name,
    logoUrl: client.logoUrl || client.logo || '',
    logo: client.logoUrl || client.logo || '',
    primaryContact: client.primaryContact || '',
    contactEmail: client.contactEmail || '',
    contactPhone: client.contactPhone || '',
    accountManagerUserId: client.accountManagerUserId || null,
    status: client.status || 'active',
    createdAt: client.createdAt || client.created_at || null,
    updatedAt: client.updatedAt || client.updated_at || null
  };
}

export function safeEventDto(event) {
  return event && {
    id: event.id,
    eventCode: event.eventCode || event.code || String(event.id),
    name: event.eventName || event.name,
    clientId: event.clientId,
    eventDate: event.eventDate || event.date || null,
    endDate: event.endDate || null,
    location: event.location || '',
    venue: event.venue || '',
    description: event.description || '',
    accountManagerUserId: event.accountManagerUserId || null,
    studioAdminId: event.studioAdminId || null,
    photographerId: event.photographerId || null,
    deliveryDeadline: event.deliveryDeadline || '',
    priority: event.priority || 'normal',
    status: event.status || 'draft',
    oneDriveFolderProvisionStatus: event.oneDriveFolderProvisionStatus || event.oneDriveStatus || 'not_provisioned',
    createdAt: event.createdAt || event.created_at || null,
    updatedAt: event.updatedAt || event.updated_at || null
  };
}

export function safeStudioRequestDto(request) {
  const rawStatus = String(request?.status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  const status = ({ submitted: 'new', received_by_studio: 'new', waiting_for_account_manager: 'waiting_for_information', waiting_for_review: 'ready_for_account_manager_review', ready_for_review: 'ready_for_account_manager_review', completed: 'closed', archived: 'closed' })[rawStatus] || rawStatus;
  return request && {
    id: request.id,
    requestNumber: request.requestNumber,
    clientId: request.clientId,
    eventId: request.eventId,
    createdBy: request.createdBy,
    assignedStudioAdminId: request.assignedStudioAdminId || null,
    assignedEmployeeId: request.assignedEmployeeId || null,
    assignedEmployeeName: request.assignedEmployeeId ? (listRows('users').data.find((user) => String(user.id) === String(request.assignedEmployeeId))?.name || '') : '',
    title: request.title,
    requestType: request.requestType,
    instructions: request.instructions || '',
    priority: request.priority || 'normal',
    deadline: request.deadline || '',
    status,
    studioTicketId: request.studioTicketId || null,
    selectedMediaVersionIds: Array.isArray(request.selectedMediaVersionIds) ? request.selectedMediaVersionIds : [],
    createdAt: request.createdAt || request.created_at,
    updatedAt: request.updatedAt || request.updated_at,
    completedAt: request.completedAt || null
  };
}

export function safeSharedMessageDto(message) {
  if (!message || message.visibility !== 'shared_with_account_manager') return null;
  return {
    id: message.id,
    requestId: message.requestId,
    senderId: message.senderId,
    content: message.content,
    visibility: message.visibility,
    replyToMessageId: message.replyToMessageId || null,
    attachments: Array.isArray(message.attachments) ? message.attachments : [],
    mediaReferences: Array.isArray(message.mediaReferences) ? message.mediaReferences : [],
    readBy: Array.isArray(message.readBy) ? message.readBy : [],
    messageType: message.messageType || 'text',
    createdAt: message.createdAt || message.created_at,
    editedAt: message.editedAt || null
  };
}

export function safeMediaVersionDto(mediaVersion, mediaAsset = null) {
  return mediaVersion && {
    id: mediaVersion.id,
    mediaAssetId: mediaVersion.mediaAssetId,
    eventId: mediaAsset?.eventId || null,
    clientId: mediaAsset?.clientId || null,
    versionNumber: mediaVersion.versionNumber,
    fileName: mediaVersion.fileName || mediaAsset?.originalFileName || 'Media item',
    mediaType: mediaAsset?.mediaType || 'image',
    fileSize: mediaVersion.fileSize || mediaAsset?.fileSize || 0,
    width: mediaVersion.width || mediaAsset?.width || null,
    height: mediaVersion.height || mediaAsset?.height || null,
    duration: mediaVersion.duration || mediaAsset?.duration || null,
    approvalStatus: mediaVersion.approvalStatus || 'approved',
    isFinal: Boolean(mediaVersion.isFinal),
    createdAt: mediaVersion.createdAt || mediaVersion.created_at || null
  };
}
