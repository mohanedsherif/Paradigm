import { deleteRows, insertRows, listRows, updateRows } from './dataStore.service.js';
import { getDatabasePool } from '../db/client.js';
import { usingPostgres } from '../config/env.js';
import { recordSystemLog } from './systemLog.service.js';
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

function database() {
  const db = getDatabasePool();
  if (!db) {
    const value = error('NOTIFICATION_DATABASE_UNAVAILABLE', 'PostgreSQL/Supabase persistence is required for notifications.', 503);
    throw value;
  }
  return db;
}

function profileId(user) {
  return user?.profileId || user?.id || user;
}

function toPostgresNotificationDto(row) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    message: row.message,
    resourceType: row.entity_type,
    resourceId: row.entity_id,
    actionUrl: row.action_url || null,
    metadata: row.metadata || {},
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    priority: row.priority || (row.type === 'TASK_ASSIGNED' ? 'HIGH' : 'NORMAL'),
    translationKey: row.type === 'TASK_ASSIGNED' ? 'notifications.taskAssigned' : undefined,
    translationParamsJson: row.type === 'TASK_ASSIGNED' ? { taskNumber: row.entity_id, eventName: '' } : {}
  };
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
    const conversation = request ? listRows('request_conversations').data.find((item) => sameId(item.requestId, request.id)) : null;
    const activeMember = conversation && listRows('request_conversation_members').data.some((member) => sameId(member.conversationId, conversation.id) && sameId(member.userId, actor?.id) && !member.leftAt);
    return { allowed: request && (isSupervisor(actor) || actorIsParticipant(actor, request) || activeMember), resource: request };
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

  if (type === 'meeting') {
    const meeting = findResource(['meeting_sessions'], resourceId);
    const allowed = meeting && (
      actor?.role === 'super_admin'
      || actor?.role === 'account_manager_admin'
      || sameId(meeting.ownerUserId ?? meeting.userId ?? meeting.user_id, actor?.profileId || actor?.id)
      || actorHasAssignedResource(actor, meeting)
    );
    return { allowed, resource: meeting };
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
    const announcement = findResource(['announcements', 'studio_announcements', 'account_manager_announcements'], resourceId);
    const recipient = announcement ? listRows('announcement_recipients').data.find((item) => (
      sameId(item.announcementId, announcement.id) && sameId(item.userId, actor?.id)
    )) : null;
    const allowed = announcement && (
      isSupervisor(actor)
      || Boolean(recipient)
      || listRows('studio_announcement_recipients').data.some((item) => sameId(item.announcementId, announcement.id) && sameId(item.userId, actor?.id))
      || listRows('account_manager_announcement_recipients').data.some((item) => sameId(item.announcementId, announcement.id) && sameId(item.userId, actor?.id))
    );
    return { allowed, resource: recipient || announcement };
  }
  if (type === 'calendar_event') {
    const prefixByRole = {
      studio: '/studio',
      studio_admin: '/studio-admin',
      manager: '/manager',
      account_manager: '/account-manager',
      account_manager_admin: '/account-manager-admin',
      super_admin: '/admin'
    };
    const prefix = prefixByRole[actor?.role];
    return prefix ? `${prefix}/calendar?event=${id}` : null;
  }

  return { allowed: false, resource: null };
}

function authorizedDestination(item, actor) {
  const accountManagerDestination = accountManagerNotificationDestination(item.resourceType, item.resourceId);
  if (isAccountManagerActor(actor) && accountManagerDestination) return accountManagerDestination;

  const type = String(item.resourceType || '').toLowerCase();
  const id = encodeURIComponent(String(item.resourceId ?? ''));
  if (type === 'meeting') return `/account-manager/ai-assistant/review/${id}`;
  if (['event', 'events'].includes(type)) return `/studio/events/${id}`;
  if (['package', 'pr_package', 'published_package'].includes(type)) return '/studio/publish';
  if (['feedback', 'package_feedback', 'photo_update', 'photo_update_request'].includes(type)) return '/studio/reviews';
  if (type === 'ticket') return actor?.role === 'studio_admin'
    ? `/studio-admin/requests?request=${id}`
    : `/studio/requests?request=${id}`;
  if (type === 'upload_batch') return '/studio/uploads';
  if (type === 'announcement') {
    if (item.type === 'ADMIN_ANNOUNCEMENT') {
      if (actor?.role === 'studio_admin') return '/studio-admin/announcements';
      if (actor?.role === 'account_manager_admin') return '/account-manager-admin/announcements';
      if (actor?.role === 'manager') return '/manager/dashboard';
      if (actor?.role === 'super_admin') return '/admin/dashboard';
      return String(actor?.department || '') === 'account_management' ? '/account-manager/notifications' : '/studio/notifications';
    }
    const prefix = {
      studio: '/studio',
      studio_admin: '/studio-admin',
      manager: '/manager',
      account_manager: '/account-manager',
      account_manager_admin: '/account-manager-admin',
      super_admin: '/admin'
    }[actor?.role];
    return prefix ? `${prefix}/announcements/${id}` : null;
  }
  if (['task', 'photographer_task', 'photographer-task'].includes(type)) return `/studio/tasks/${id}`;
  if (['request', 'studio_request'].includes(type)) {
    const messageId = item.metadata?.messageId ? `&message=${encodeURIComponent(String(item.metadata.messageId))}` : '';
    if (isAccountManagerActor(actor)) return `/account-manager/studio-requests/${id}?tab=conversation${messageId}`;
    if (actor?.role === 'studio') {
      const task = listRows('tasks').data.find((candidate) => sameId(candidate.sourceRequestId || candidate.requestId, item.resourceId) && sameId(candidate.assignedTo || candidate.assigneeUserId, actor.id));
      return task ? `/studio/tasks?taskId=${encodeURIComponent(String(task.id))}${messageId}` : `/studio/requests?request=${id}${messageId}`;
    }
    return `/studio-admin/requests/${id}?tab=conversation${messageId}`;
  }
  if (['proposal', 'study'].includes(type)) return `/studio/tasks/${id}`;
  return null;
}

export function createNotification(input) {
  // No caller in this codebase awaits createNotification/notifyAccountManagerResource
  // (they're fire-and-forget everywhere) — the Promise below being unhandled meant
  // any Postgres write failure (e.g. a bad userId) became an unhandled rejection
  // that crashed the entire process, not just this one notification. Catch and log
  // instead so a broken notification never takes down an unrelated request.
  if (usingPostgres) return createPostgresNotification(input).catch((error) => {
    void recordSystemLog({ level: 'ERROR', category: 'NOTIFICATION_ERROR', service: 'notifications', action: 'notification.create_failed', message: 'Notification delivery record could not be created.', error, userId: input.userId, metadata: { type: input.type, resourceId: input.resourceId } });
    console.error('Failed to create a notification.', { userId: input.userId, type: input.type, message: error?.message });
    return null;
  });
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

export function listNotifications(userId, options = {}) {
  if (usingPostgres) return listPostgresNotifications(userId, options);
  const id = profileId(userId);
  const { page = 1, pageSize = 20 } = options;
  const ownedItems = listRows('notifications').data
    .filter((item) => String(item.userId) === String(id) && !item.dismissedAt);
  let all = ownedItems
    .sort((a, b) => String(b.createdAt || b.created_at).localeCompare(String(a.createdAt || a.created_at)));
  if (options.unread === true || options.unread === 'true') all = all.filter((item) => !item.readAt);
  if (options.unread === false || options.unread === 'false') all = all.filter((item) => Boolean(item.readAt));
  if (options.category) all = all.filter((item) => String(item.category || '').toUpperCase() === String(options.category).toUpperCase());
  if (options.priority) all = all.filter((item) => String(item.priority || '').toUpperCase() === String(options.priority).toUpperCase());
  if (options.type) all = all.filter((item) => String(item.type || '').toUpperCase() === String(options.type).toUpperCase());
  const from = options.dateFrom ? Date.parse(options.dateFrom) : NaN;
  const to = options.dateTo ? Date.parse(options.dateTo) : NaN;
  if (!Number.isNaN(from)) all = all.filter((item) => Date.parse(item.createdAt || item.created_at) >= from);
  if (!Number.isNaN(to)) all = all.filter((item) => Date.parse(item.createdAt || item.created_at) <= to);
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(100, Math.max(1, Number(pageSize) || 20));
  return {
    items: all.slice((safePage - 1) * safeSize, safePage * safeSize),
    unreadCount: ownedItems.filter((item) => !item.readAt).length,
    page: safePage,
    pageSize: safeSize,
    total: all.length
  };
}

export function getUnreadNotificationCount(userId) {
  if (usingPostgres) return getPostgresUnreadNotificationCount(userId);
  const id = profileId(userId);
  const unreadCount = listRows('notifications').data.reduce((total, item) => (
    String(item.userId) === String(id) && !item.dismissedAt && !item.readAt
      ? total + 1
      : total
  ), 0);
  return { unreadCount };
}

function owned(id, userId) {
  const item = listRows('notifications', { filters: [{ column: 'id', value: id }], single: true }).data;
  if (!item || String(item.userId) !== String(profileId(userId))) throw error('NOTIFICATION_NOT_FOUND', 'Notification not found.');
  return item;
}

export function markRead(id, userId, read = true) {
  if (usingPostgres) return markPostgresRead(id, userId, read);
  const item = owned(id, userId);
  return updateRows('notifications', [{ column: 'id', value: item.id }], { readAt: read ? new Date().toISOString() : null }).data[0];
}

export function markAllRead(userId) {
  if (usingPostgres) return markAllPostgresRead(userId);
  const id = profileId(userId);
  const items = listRows('notifications').data
    .filter((item) => String(item.userId) === String(id) && !item.dismissedAt && !item.readAt);
  if (!items.length) return { updatedCount: 0 };
  // A separate updateRows() call per notification each rewrite the full local
  // JSON database file to disk synchronously — with many unread notifications
  // that serialized N full-file writes into one request and blocked the event
  // loop for everyone. One batched "in" filter update instead does a single
  // write.
  updateRows('notifications', [{ column: 'id', op: 'in', value: items.map((item) => item.id) }], { readAt: new Date().toISOString() });
  return { updatedCount: items.length };
}

export function dismissNotification(id, userId) {
  if (usingPostgres) return dismissPostgresNotification(id, userId);
  const item = owned(id, userId);
  return deleteRows('notifications', [{ column: 'id', value: item.id }]).data[0];
}

export function authorizeNotificationOpen(id, actor) {
  if (usingPostgres) return authorizePostgresNotificationOpen(id, actor);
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

let lastNotificationRetentionRun = 0;

async function applyNotificationRetention(db) {
  const now = Date.now();
  if (now - lastNotificationRetentionRun < 24 * 60 * 60 * 1000) return;
  lastNotificationRetentionRun = now;
  const days = Math.max(30, Math.min(3650, Number(process.env.NOTIFICATION_RETENTION_DAYS) || 180));
  // Only read notifications age out automatically; unread ones are kept regardless of age.
  await db.query(`delete from public.notifications where read_at is not null and read_at < now() - ($1 * interval '1 day')`, [days]);
}

async function createPostgresNotification(input) {
  const db = database();
  const userId = profileId(input.userId);
  const eventKey = input.eventKey || null;
  const { rows } = await db.query(`
    insert into public.notifications (user_id, type, title, message, entity_type, entity_id, priority, action_url, metadata, event_key)
    values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
    on conflict (user_id, event_key) where event_key is not null do nothing
    returning *
  `, [
    userId,
    input.type || 'INFO',
    input.title || input.type || 'Notification',
    input.message || '',
    input.resourceType || input.entityType || null,
    input.resourceId || input.entityId || null,
    input.priority || 'NORMAL',
    input.actionUrl || null,
    JSON.stringify(input.metadata || {}),
    eventKey
  ]);
  void applyNotificationRetention(db).catch(() => {});
  if (rows[0]) return toPostgresNotificationDto(rows[0]);
  // Conflict on event_key: the same notification was already created (double-submit
  // or a queued retry) — return the existing row instead of erroring or duplicating.
  const { rows: existing } = await db.query('select * from public.notifications where user_id = $1 and event_key = $2 limit 1', [userId, eventKey]);
  return existing[0] ? toPostgresNotificationDto(existing[0]) : null;
}

async function listPostgresNotifications(userId, options = {}) {
  const { page = 1, pageSize = 20 } = options;
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(100, Math.max(1, Number(pageSize) || 20));
  const id = profileId(userId);
  const params = [id];
  const clauses = ['user_id = $1'];
  if (options.unread === true || options.unread === 'true') clauses.push('read_at is null');
  if (options.unread === false || options.unread === 'false') clauses.push('read_at is not null');
  for (const [key, column] of [['category', 'category'], ['priority', 'priority'], ['type', 'type']]) {
    if (!options[key]) continue;
    params.push(String(options[key]).toUpperCase());
    clauses.push(`upper(${column}) = $${params.length}`);
  }
  for (const [key, operator] of [['dateFrom', '>='], ['dateTo', '<=']]) {
    if (!options[key] || Number.isNaN(Date.parse(options[key]))) continue;
    params.push(new Date(options[key]).toISOString());
    clauses.push(`created_at ${operator} $${params.length}`);
  }
  const where = clauses.join(' and ');
  const pageParams = [...params, safeSize, (safePage - 1) * safeSize];
  const [items, count, unread] = await Promise.all([
    database().query(`select * from public.notifications where ${where} order by created_at desc limit $${pageParams.length - 1} offset $${pageParams.length}`, pageParams),
    database().query(`select count(*)::int as total from public.notifications where ${where}`, params),
    database().query('select count(*)::int as unread from public.notifications where user_id = $1 and read_at is null', [id])
  ]);
  return {
    items: items.rows.map(toPostgresNotificationDto),
    unreadCount: unread.rows[0]?.unread || 0,
    page: safePage,
    pageSize: safeSize,
    total: count.rows[0]?.total || 0
  };
}

async function getPostgresUnreadNotificationCount(userId) {
  const { rows } = await database().query('select count(*)::int as unread from public.notifications where user_id = $1 and read_at is null', [profileId(userId)]);
  return { unreadCount: rows[0]?.unread || 0 };
}

async function ownPostgresNotification(id, userId) {
  const { rows } = await database().query('select * from public.notifications where id = $1 and user_id = $2 limit 1', [id, profileId(userId)]);
  if (!rows[0]) throw error('NOTIFICATION_NOT_FOUND', 'Notification not found.');
  return rows[0];
}

async function markPostgresRead(id, userId, read = true) {
  await ownPostgresNotification(id, userId);
  const { rows } = await database().query(`
    update public.notifications
    set read_at = case when $3 then now() else null end
    where id = $1 and user_id = $2
    returning *
  `, [id, profileId(userId), Boolean(read)]);
  return toPostgresNotificationDto(rows[0]);
}

async function markAllPostgresRead(userId) {
  const { rowCount } = await database().query('update public.notifications set read_at = now() where user_id = $1 and read_at is null', [profileId(userId)]);
  return { updatedCount: rowCount };
}

async function dismissPostgresNotification(id, userId) {
  await ownPostgresNotification(id, userId);
  const { rows } = await database().query('delete from public.notifications where id = $1 and user_id = $2 returning *', [id, profileId(userId)]);
  return toPostgresNotificationDto(rows[0]);
}

async function authorizePostgresNotificationOpen(id, actor) {
  const item = toPostgresNotificationDto(await ownPostgresNotification(id, actor));
  return { ...item, destination: authorizedDestination(item, actor) };
}
