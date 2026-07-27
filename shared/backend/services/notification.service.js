import { deleteRows, insertRows, listRows, updateRows } from './localDatabase.service.js';
import {
  accountManagerNotificationDestination,
  canAccessAccountManagerPackage
} from './workflowSecurity.policy.js';

function error(code, message, status = 404) {
  const value = new Error(message);
  value.code = code;
  value.status = status;
  return value;
}

function sameId(left, right) {
  return left !== undefined && left !== null
    && right !== undefined && right !== null
    && String(left) === String(right);
}

function isSupervisor(actor) {
  return ['super_admin', 'manager', 'studio_admin', 'account_manager_admin'].includes(actor?.role);
}

function isAccountManagerActor(actor) {
  return ['account_manager', 'account_manager_admin'].includes(actor?.role);
}

function findResource(tableNames, resourceId) {
  for (const table of tableNames) {
    try {
      const row = listRows(table, { filters: [{ column: 'id', value: resourceId }], single: true }).data;
      if (row) return row;
    } catch (lookupError) {
      // Optional workflow tables are introduced incrementally. Skip only a
      // genuinely unavailable table; other database failures must surface.
      if (!String(lookupError?.message || '').startsWith('Unknown table:')) throw lookupError;
    }
  }
  return null;
}

function actorIsParticipant(actor, resource) {
  const participantIds = [
    ...(Array.isArray(resource?.participants) ? resource.participants : []),
    ...(Array.isArray(resource?.participantUserIds) ? resource.participantUserIds : []),
    ...(Array.isArray(resource?.participant_user_ids) ? resource.participant_user_ids : []),
    ...(Array.isArray(resource?.explicitParticipantUserIds) ? resource.explicitParticipantUserIds : []),
    ...(Array.isArray(resource?.explicit_participant_user_ids) ? resource.explicit_participant_user_ids : []),
    ...(Array.isArray(resource?.delegatedAccountManagerIds) ? resource.delegatedAccountManagerIds : [])
  ].map((participant) => (
    participant && typeof participant === 'object'
      ? participant.userId ?? participant.user_id ?? participant.id
      : participant
  ));
  const actorIds = [
    resource?.createdBy,
    resource?.createdByUserId,
    resource?.created_by,
    resource?.requestedBy,
    resource?.requestedByUserId,
    resource?.requested_by,
    resource?.ownerId,
    resource?.ownerUserId,
    resource?.owner_id,
    resource?.accountManagerId,
    resource?.accountManagerUserId,
    resource?.account_manager_id,
    resource?.account_manager_user_id,
    resource?.assignedTo,
    resource?.assigneeUserId,
    resource?.assigned_to,
    resource?.assignedBy,
    resource?.assignedStudioAdminId,
    resource?.assignedEmployeeId,
    resource?.photographerId,
    resource?.uploadedBy,
    resource?.uploaded_by,
    ...participantIds
  ];
  return actorIds.some((userId) => sameId(userId, actor?.id));
}

function actorHasAssignedResource(actor, resource) {
  if (!actor || !resource) return false;
  if (resource.eventId !== undefined && resource.eventId !== null) {
    if ((actor.assignedEventIds || []).some((eventId) => sameId(eventId, resource.eventId))) return true;
  }
  if (resource.event_id !== undefined && resource.event_id !== null) {
    if ((actor.assignedEventIds || []).some((eventId) => sameId(eventId, resource.event_id))) return true;
  }
  if (resource.clientId !== undefined && resource.clientId !== null) {
    if ((actor.assignedClientIds || []).some((clientId) => sameId(clientId, resource.clientId))) return true;
  }
  const eventId = resource.eventId ?? resource.event_id ?? (resource.id && (resource.clientId ?? resource.client_id) ? resource.id : null);
  const clientId = resource.clientId ?? resource.client_id;
  if (listRows('account_manager_assignments').data.some((assignment) => (
    !assignment.removedAt
    && sameId(assignment.accountManagerId, actor.id)
    && ((eventId && sameId(assignment.eventId, eventId)) || (clientId && sameId(assignment.clientId, clientId)))
  ))) return true;
  return false;
}

function resourceAuthorization(resourceType, resourceId, actor) {
  const type = String(resourceType || '').toLowerCase();

  if (['event', 'events'].includes(type)) {
    const event = findResource(['events'], resourceId);
    const assignedToAccountManager = event && isAccountManagerActor(actor) && (
      actor.role === 'account_manager_admin'
      || sameId(event.accountManagerUserId ?? event.account_manager_user_id, actor?.id)
      || (actor.assignedEventIds || []).some((eventId) => sameId(eventId, event.id))
      || actorHasAssignedResource(actor, { eventId: event.id, clientId: event.clientId ?? event.client_id })
    );
    const allowedForOtherRole = event && !isAccountManagerActor(actor) && (
      isSupervisor(actor) || actorIsParticipant(actor, event)
    );
    return { allowed: Boolean(assignedToAccountManager || allowedForOtherRole), resource: event };
  }

  if (['package', 'pr_package', 'published_package'].includes(type)) {
    const prPackage = findResource(
      type === 'published_package' ? ['published_packages'] : ['studio_pr_packages'],
      resourceId
    );
    const allowed = prPackage && (
      canAccessAccountManagerPackage(actor, prPackage)
      || (['studio', 'studio_admin'].includes(actor?.role) && (
        actor.role === 'studio_admin' || sameId(prPackage.studioOwnerId, actor.id)
      ))
    );
    return { allowed, resource: prPackage };
  }

  if (['request', 'studio_request'].includes(type)) {
    const request = findResource(['studio_requests', 'requests'], resourceId);
    return { allowed: request && (isSupervisor(actor) || actorIsParticipant(actor, request)), resource: request };
  }

  if (['feedback', 'package_feedback'].includes(type)) {
    const feedback = findResource(['package_feedback'], resourceId);
    const prPackage = feedback
      ? findResource(['studio_pr_packages'], feedback.publishedPackageId)
      : null;
    const allowed = feedback && prPackage && (
      isSupervisor(actor)
      || sameId(feedback.authorId, actor?.id)
      || canAccessAccountManagerPackage(actor, prPackage)
      || sameId(prPackage.studioOwnerId, actor?.id)
      || sameId(prPackage.publishedBy, actor?.id)
    );
    return { allowed, resource: feedback };
  }

  if (['photo_update', 'photo_update_request'].includes(type)) {
    const photoUpdate = findResource(['photo_update_requests'], resourceId);
    return { allowed: photoUpdate && (isSupervisor(actor) || actorIsParticipant(actor, photoUpdate)), resource: photoUpdate };
  }

  if (['photographer_task', 'photographer-task'].includes(type)) {
    const task = findResource(['photographer_tasks', 'tasks'], resourceId);
    return { allowed: task && (isSupervisor(actor) || actorIsParticipant(actor, task) || actorHasAssignedResource(actor, task)), resource: task };
  }

  if (['proposal', 'study'].includes(type)) {
    const proposal = findResource(['proposals', 'studies'], resourceId);
    return { allowed: proposal && (isSupervisor(actor) || actorIsParticipant(actor, proposal) || actorHasAssignedResource(actor, proposal)), resource: proposal };
  }

  if (type === 'task') {
    const task = findResource(['tasks'], resourceId);
    return { allowed: task && (isSupervisor(actor) || actorIsParticipant(actor, task)), resource: task };
  }

  if (type === 'ticket') {
    const ticket = findResource(['studio_tickets'], resourceId);
    return {
      allowed: ticket && !isAccountManagerActor(actor) && (isSupervisor(actor) || actorIsParticipant(actor, ticket)),
      resource: ticket
    };
  }

  if (type === 'upload_batch') {
    const batch = findResource(['photographer_upload_batches', 'studio_upload_batches'], resourceId);
    return { allowed: batch && (isSupervisor(actor) || actorIsParticipant(actor, batch) || actorHasAssignedResource(actor, batch)), resource: batch };
  }

  if (type === 'announcement') {
    const announcement = findResource(['studio_announcements', 'account_manager_announcements'], resourceId);
    const recipient = announcement
      ? findResource(['studio_announcement_recipients', 'account_manager_announcement_recipients'], resourceId)
      : null;
    const allowed = announcement && (
      isSupervisor(actor)
      || listRows('studio_announcement_recipients').data.some((item) => sameId(item.announcementId, announcement.id) && sameId(item.userId, actor?.id))
      || listRows('account_manager_announcement_recipients').data.some((item) => sameId(item.announcementId, announcement.id) && sameId(item.userId, actor?.id))
    );
    return { allowed, resource: recipient || announcement };
  }

  return { allowed: false, resource: null };
}

function authorizedDestination(item, actor) {
  const accountManagerDestination = accountManagerNotificationDestination(item.resourceType, item.resourceId);
  if (isAccountManagerActor(actor) && accountManagerDestination) return accountManagerDestination;

  const type = String(item.resourceType || '').toLowerCase();
  const id = encodeURIComponent(String(item.resourceId ?? ''));
  if (['event', 'events'].includes(type)) return `/studio/events/${id}`;
  if (['package', 'pr_package', 'published_package'].includes(type)) return '/studio/publish';
  if (['feedback', 'package_feedback', 'photo_update', 'photo_update_request'].includes(type)) return '/studio/reviews';
  if (type === 'ticket') return `/studio/tickets/${id}`;
  if (type === 'upload_batch') return '/studio/uploads';
  if (type === 'announcement') {
    if (actor?.role === 'studio_admin') return '/studio-admin/announcements';
    if (actor?.role === 'account_manager_admin') return '/account-manager-admin/announcements';
    if (actor?.role === 'manager') return '/manager/dashboard';
    if (actor?.role === 'super_admin') return '/admin/dashboard';
    if (String(actor?.department || '') === 'account_management') return '/account-manager/notifications';
    return '/studio/notifications';
  }
  if (['task', 'photographer_task', 'photographer-task'].includes(type)) return `/studio/tasks/${id}`;
  if (['request', 'studio_request'].includes(type)) return `/studio/tasks/${id}`;
  if (['proposal', 'study'].includes(type)) return `/studio/tasks/${id}`;
  return null;
}

export function createNotification(input) {
  const eventKey = input.eventKey || `${input.type}:${input.resourceType || ''}:${input.resourceId || ''}`;
  const existing = listRows('notifications', {
    filters: [{ column: 'userId', value: input.userId }, { column: 'eventKey', value: eventKey }],
    single: true
  }).data;
  if (existing) return existing;
  return insertRows('notifications', {
    priority: 'NORMAL',
    readAt: null,
    dismissedAt: null,
    expiresAt: null,
    translationParamsJson: {},
    ...input,
    eventKey,
    createdAt: new Date().toISOString()
  }).data[0];
}

export function listNotifications(userId, { page = 1, pageSize = 20 } = {}) {
  const all = listRows('notifications').data
    .filter((item) => String(item.userId) === String(userId) && !item.dismissedAt)
    .sort((a, b) => String(b.createdAt || b.created_at).localeCompare(String(a.createdAt || a.created_at)));
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(100, Math.max(1, Number(pageSize) || 20));
  return {
    items: all.slice((safePage - 1) * safeSize, safePage * safeSize),
    unreadCount: all.filter((item) => !item.readAt).length,
    page: safePage,
    pageSize: safeSize,
    total: all.length
  };
}

function owned(id, userId) {
  const item = listRows('notifications', { filters: [{ column: 'id', value: id }], single: true }).data;
  if (!item || String(item.userId) !== String(userId)) throw error('NOTIFICATION_NOT_FOUND', 'Notification not found.');
  return item;
}

export function markRead(id, userId, read = true) {
  const item = owned(id, userId);
  return updateRows('notifications', [{ column: 'id', value: item.id }], { readAt: read ? new Date().toISOString() : null }).data[0];
}

export function markAllRead(userId) {
  const items = listRows('notifications').data
    .filter((item) => String(item.userId) === String(userId) && !item.dismissedAt && !item.readAt);
  items.forEach((item) => updateRows('notifications', [{ column: 'id', value: item.id }], { readAt: new Date().toISOString() }));
  return { updatedCount: items.length };
}

export function dismissNotification(id, userId) {
  const item = owned(id, userId);
  return deleteRows('notifications', [{ column: 'id', value: item.id }]).data[0];
}

export function authorizeNotificationOpen(id, actor) {
  const item = owned(id, actor.id);
  if (!item.resourceType || item.resourceId === undefined || item.resourceId === null) {
    return { ...item, destination: null };
  }

  const authorization = resourceAuthorization(item.resourceType, item.resourceId, actor);
  if (!authorization.allowed) {
    throw error('NOTIFICATION_RESOURCE_ACCESS_DENIED', 'You do not have permission to access this notification resource.', 403);
  }

  const destination = authorizedDestination(item, actor);
  if (!destination) {
    throw error('NOTIFICATION_DESTINATION_UNAVAILABLE', 'This notification destination is unavailable.', 409);
  }
  return { ...item, destination };
}
