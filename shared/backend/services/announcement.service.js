import { getDatabasePool } from '../db/client.js';
import { usingPostgres } from '../config/env.js';
import { deleteRows, insertRows, listRows, updateRows } from './dataStore.service.js';
import { writeAuditLog } from './audit.service.js';
import { createNotification } from './notification.service.js';
import { enqueueAutomationJob } from './automationQueue.service.js';
import {
  ANNOUNCEMENT_AUDIENCE_TYPES,
  ANNOUNCEMENT_CATEGORIES,
  ANNOUNCEMENT_PRIORITIES,
  ANNOUNCEMENT_STATUSES,
  isAnnouncementPublisher,
  publisherDepartment
} from '../constants/announcements.js';
import { NOTIFICATION_TYPES } from '../constants/notifications.js';

function failure(code, message, status = 400) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function profileId(user) {
  return user?.profileId || user?.id || user;
}

function normalizeCode(value) {
  return String(value || '').trim().toUpperCase().replace(/[\s/-]+/g, '_');
}

function cleanText(value, maxLength, label) {
  const text = String(value || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!text) throw failure('ANNOUNCEMENT_VALIDATION_FAILED', `${label} is required.`);
  if (text.length > maxLength) throw failure('ANNOUNCEMENT_VALIDATION_FAILED', `${label} cannot exceed ${maxLength} characters.`);
  return text;
}

function optionalText(value, maxLength) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (text.length > maxLength) throw failure('ANNOUNCEMENT_VALIDATION_FAILED', `Value cannot exceed ${maxLength} characters.`);
  return text || null;
}

function safeRelatedUrl(value) {
  const url = optionalText(value, 2000);
  if (!url) return null;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
    return parsed.toString();
  } catch {
    throw failure('ANNOUNCEMENT_URL_INVALID', 'Related URL must be an application path or an HTTP(S) URL.');
  }
}

function dateOrNull(value, label) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw failure('ANNOUNCEMENT_DATE_INVALID', `${label} is invalid.`);
  return date.toISOString();
}

function assertPublisher(actor) {
  if (!isAnnouncementPublisher(actor)) throw failure('ANNOUNCEMENT_PUBLISH_FORBIDDEN', 'You do not have permission to manage announcements.', 403);
}

function actorCanManage(actor, announcement) {
  if (actor?.role === 'super_admin') return true;
  return isAnnouncementPublisher(actor) && String(announcement.publisherDepartment || announcement.publisher_department || '') === String(publisherDepartment(actor));
}

function normalizeAudience(payload = {}) {
  const source = Array.isArray(payload.audiences) ? payload.audiences : [];
  const legacyType = normalizeCode(payload.audienceType || payload.audience?.type);
  if (!source.length && legacyType) {
    if (legacyType === 'COMPANY') source.push({ type: 'COMPANY' });
    if (['DEPARTMENT', 'ALL_ACCOUNT_MANAGERS', 'ALL_EMPLOYEES'].includes(legacyType)) {
      const departments = payload.departmentIds || payload.audience?.departmentIds || [payload.department || payload.audience?.department].filter(Boolean);
      departments.forEach((department) => source.push({ type: 'DEPARTMENT', department }));
    }
    if (legacyType === 'ROLE') (payload.roleKeys || payload.audience?.roleKeys || []).forEach((roleKey) => source.push({ type: 'ROLE', roleKey, department: payload.department || payload.audience?.department || null }));
    if (['USER', 'SELECTED', 'SELECTED_USERS'].includes(legacyType)) (payload.userIds || payload.audienceUserIds || payload.audience?.userIds || []).forEach((userId) => source.push({ type: 'USER', userId }));
  }
  if (!source.length && (payload.department || payload.publisherDepartment)) source.push({ type: 'DEPARTMENT', department: payload.department || payload.publisherDepartment });

  const normalized = source.map((item) => ({
    type: normalizeCode(item.type || item.audienceType),
    department: optionalText(item.department, 100),
    roleKey: optionalText(item.roleKey || item.role, 100),
    userId: item.userId || null
  }));
  if (!normalized.length || normalized.some((item) => !ANNOUNCEMENT_AUDIENCE_TYPES.includes(item.type))) {
    throw failure('ANNOUNCEMENT_AUDIENCE_INVALID', 'At least one valid audience is required.');
  }
  return [...new Map(normalized.map((item) => [`${item.type}:${item.department || ''}:${item.roleKey || ''}:${item.userId || ''}`, item])).values()];
}

function activeLocalUsers() {
  return listRows('users').data.filter((user) => !user.disabled && user.status !== 'DISABLED' && user.status !== 'INVITED');
}

async function activePostgresUsers() {
  const { rows } = await getDatabasePool().query(`
    select p.id, concat_ws(' ', p.first_name, p.last_name) as name, p.email, p.department, r.key as role
    from public.profiles p join public.roles r on r.id = p.role_id
    where p.status = 'ACTIVE'
  `);
  return rows;
}

async function activeUsers() {
  return usingPostgres ? activePostgresUsers() : activeLocalUsers();
}

function validateAudienceScope(actor, audiences, users) {
  const ownDepartment = publisherDepartment(actor);
  const userById = new Map(users.map((user) => [String(profileId(user)), user]));
  for (const audience of audiences) {
    if (actor.role !== 'super_admin') {
      if (audience.type === 'COMPANY') throw failure('ANNOUNCEMENT_COMPANY_FORBIDDEN', 'Company-wide announcements require Super Admin / IT permission.', 403);
      if (audience.department && audience.department !== ownDepartment) throw failure('ANNOUNCEMENT_DEPARTMENT_FORBIDDEN', 'You may only target your own department.', 403);
      if (audience.type === 'DEPARTMENT' && audience.department !== ownDepartment) throw failure('ANNOUNCEMENT_DEPARTMENT_FORBIDDEN', 'You may only target your own department.', 403);
      if (audience.type === 'ROLE' && !audience.department) audience.department = ownDepartment;
      if (audience.type === 'USER') {
        const target = userById.get(String(audience.userId));
        if (!target || target.department !== ownDepartment) throw failure('ANNOUNCEMENT_USER_FORBIDDEN', 'Selected employees must belong to your department.', 403);
      }
    }
    if (audience.type === 'DEPARTMENT' && !audience.department) throw failure('ANNOUNCEMENT_AUDIENCE_INVALID', 'Department audience requires a department.');
    if (audience.type === 'ROLE' && !audience.roleKey) throw failure('ANNOUNCEMENT_AUDIENCE_INVALID', 'Role audience requires a role.');
    if (audience.type === 'USER' && !userById.has(String(audience.userId))) throw failure('ANNOUNCEMENT_AUDIENCE_INVALID', 'Selected employee is inactive or does not exist.');
  }
}

function resolveAudienceUsers(audiences, users) {
  const resolved = new Map();
  for (const audience of audiences) {
    for (const user of users) {
      const matches = audience.type === 'COMPANY'
        || (audience.type === 'DEPARTMENT' && user.department === audience.department)
        || (audience.type === 'ROLE' && user.role === audience.roleKey && (!audience.department || user.department === audience.department))
        || (audience.type === 'USER' && String(profileId(user)) === String(audience.userId));
      if (matches) resolved.set(String(profileId(user)), user);
    }
  }
  return [...resolved.values()];
}

function normalizeInput(payload, actor, { partial = false } = {}) {
  const result = {};
  if (!partial || payload.title !== undefined) result.title = cleanText(payload.title, 180, 'Title');
  if (!partial || payload.message !== undefined || payload.content !== undefined) result.message = cleanText(payload.message ?? payload.content, 8000, 'Message');
  if (!partial || payload.priority !== undefined) {
    result.priority = normalizeCode(payload.priority || 'NORMAL');
    if (!ANNOUNCEMENT_PRIORITIES.includes(result.priority)) throw failure('ANNOUNCEMENT_PRIORITY_INVALID', 'Priority must be Normal, Important, or Urgent.');
  }
  if (!partial || payload.category !== undefined) {
    result.category = normalizeCode(payload.category || 'GENERAL');
    if (!ANNOUNCEMENT_CATEGORIES.includes(result.category)) throw failure('ANNOUNCEMENT_CATEGORY_INVALID', 'Announcement category is invalid.');
  }
  if (!partial || payload.publishAt !== undefined) result.publishAt = dateOrNull(payload.publishAt, 'Publish date');
  if (!partial || payload.expiresAt !== undefined) result.expiresAt = dateOrNull(payload.expiresAt, 'Expiration date');
  if (result.publishAt && result.expiresAt && result.expiresAt <= result.publishAt) throw failure('ANNOUNCEMENT_DATE_INVALID', 'Expiration must be after publication.');
  if (!partial || payload.isPinned !== undefined) result.isPinned = Boolean(payload.isPinned);
  if (!partial || payload.requiresAcknowledgment !== undefined || payload.requiresAcknowledgement !== undefined) result.requiresAcknowledgment = Boolean(payload.requiresAcknowledgment ?? payload.requiresAcknowledgement);
  if (!partial || payload.relatedUrl !== undefined) result.relatedUrl = safeRelatedUrl(payload.relatedUrl);
  if (!partial || payload.relatedEntityType !== undefined) result.relatedEntityType = optionalText(payload.relatedEntityType, 100);
  if (!partial || payload.relatedEntityId !== undefined) result.relatedEntityId = optionalText(payload.relatedEntityId, 200);
  result.publisherDepartment = publisherDepartment(actor) || optionalText(payload.publisherDepartment, 100);
  return result;
}

function localAnnouncementDto(announcement) {
  const now = Date.now();
  const expired = announcement.expiresAt && Date.parse(announcement.expiresAt) <= now;
  return { ...announcement, effectiveStatus: expired && announcement.status === 'PUBLISHED' ? 'EXPIRED' : announcement.status };
}

function postgresAnnouncementDto(row) {
  return {
    id: row.id,
    title: row.title,
    message: row.message,
    category: row.category,
    priority: row.priority,
    status: row.status,
    effectiveStatus: row.effective_status || row.status,
    publishAt: row.publish_at,
    publishedAt: row.published_at,
    expiresAt: row.expires_at,
    isPinned: row.is_pinned,
    requiresAcknowledgment: row.requires_acknowledgment,
    relatedUrl: row.related_url,
    relatedEntityType: row.related_entity_type,
    relatedEntityId: row.related_entity_id,
    createdBy: row.created_by,
    publisherDepartment: row.publisher_department,
    revisionNumber: row.revision_number,
    supersedesId: row.supersedes_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    recipientCount: Number(row.recipient_count || 0),
    viewedCount: Number(row.viewed_count || 0),
    acknowledgedCount: Number(row.acknowledged_count || 0),
    viewedAt: row.viewed_at || null,
    acknowledgedAt: row.acknowledged_at || null,
    dismissedBannerAt: row.dismissed_banner_at || null,
    author: row.author_name || null
  };
}

export async function previewAnnouncementAudience(actor, payload = {}) {
  assertPublisher(actor);
  const users = await activeUsers();
  const audiences = normalizeAudience({ ...payload, publisherDepartment: publisherDepartment(actor) });
  validateAudienceScope(actor, audiences, users);
  const recipients = resolveAudienceUsers(audiences, users);
  return {
    count: recipients.length,
    recipients: recipients.map((user) => ({ id: profileId(user), name: user.name || user.email, email: user.email, department: user.department, role: user.role })),
    audiences
  };
}

export async function getAnnouncementAudienceOptions(actor) {
  assertPublisher(actor);
  const users = await activeUsers();
  const scoped = actor.role === 'super_admin' ? users : users.filter((user) => user.department === publisherDepartment(actor));
  return {
    canPublishCompany: actor.role === 'super_admin',
    departments: [...new Set(scoped.map((user) => user.department).filter(Boolean))].sort(),
    roles: [...new Set(scoped.map((user) => user.role).filter(Boolean))].sort(),
    users: scoped.map((user) => ({ id: profileId(user), name: user.name || user.email, email: user.email, department: user.department, role: user.role }))
  };
}

async function auditPostgres(client, actor, action, announcementId, values = {}) {
  await client.query(`insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, new_values)
    values ($1,$2,'announcement',$3,$4::jsonb)`, [profileId(actor), action, announcementId, JSON.stringify(values)]);
}

function auditLocal(actor, action, announcementId, detail, metadata = {}) {
  writeAuditLog({ actorUserId: actor.id, action, resource: `announcements/${announcementId}`, status: 'success', detail, metadata });
}

export async function createAnnouncement(actor, payload = {}) {
  assertPublisher(actor);
  const input = normalizeInput(payload, actor);
  const preview = await previewAnnouncementAudience(actor, { ...payload, publisherDepartment: input.publisherDepartment });
  const requestedStatus = normalizeCode(payload.status || (payload.publishNow ? 'PUBLISHED' : input.publishAt && Date.parse(input.publishAt) > Date.now() ? 'SCHEDULED' : 'DRAFT'));
  if (!ANNOUNCEMENT_STATUSES.includes(requestedStatus) || requestedStatus === 'ARCHIVED') throw failure('ANNOUNCEMENT_STATUS_INVALID', 'Announcement status is invalid.');
  if (requestedStatus === 'SCHEDULED' && (!input.publishAt || Date.parse(input.publishAt) <= Date.now())) throw failure('ANNOUNCEMENT_DATE_INVALID', 'Scheduled announcements require a future publish date.');
  if (input.expiresAt && Date.parse(input.expiresAt) <= Date.now()) throw failure('ANNOUNCEMENT_DATE_INVALID', 'Expiration must be in the future.');

  if (!usingPostgres) {
    const now = new Date().toISOString();
    const announcement = insertRows('announcements', { ...input, status: requestedStatus === 'PUBLISHED' ? 'DRAFT' : requestedStatus, createdBy: actor.id, revisionNumber: 1, createdAt: now, updatedAt: now }).data[0];
    preview.audiences.forEach((audience) => insertRows('announcement_audiences', { announcementId: announcement.id, ...audience, createdAt: now }));
    auditLocal(actor, 'announcement.created', announcement.id, `Created announcement "${announcement.title}".`, { status: announcement.status });
    if (requestedStatus === 'PUBLISHED') return publishAnnouncement(actor, announcement.id);
    return { ...localAnnouncementDto(announcement), audiences: preview.audiences, recipientCount: 0 };
  }

  const client = await getDatabasePool().connect();
  try {
    await client.query('begin');
    const status = requestedStatus === 'PUBLISHED' ? 'DRAFT' : requestedStatus;
    const { rows } = await client.query(`insert into public.announcements
      (title,message,category,priority,status,publish_at,starts_at,expires_at,is_pinned,requires_acknowledgment,related_url,related_entity_type,related_entity_id,created_by,publisher_department)
      values ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning *`, [
      input.title, input.message, input.category, input.priority, status, input.publishAt, input.expiresAt,
      input.isPinned, input.requiresAcknowledgment, input.relatedUrl, input.relatedEntityType, input.relatedEntityId,
      profileId(actor), input.publisherDepartment
    ]);
    for (const audience of preview.audiences) {
      await client.query(`insert into public.announcement_audiences (announcement_id,audience_type,department,role_key,user_id)
        values ($1,$2,$3,$4,$5)`, [rows[0].id, audience.type, audience.department, audience.roleKey, audience.userId]);
    }
    if (status === 'SCHEDULED') {
      await client.query(`insert into public.automation_jobs (job_type,entity_type,entity_id,payload,idempotency_key,scheduled_for,max_attempts,priority,requested_by,correlation_id)
        values ('PUBLISH_ANNOUNCEMENT','announcement',$1,$2::jsonb,$3,$4,5,80,$5,$3)
        on conflict (idempotency_key) do nothing`, [rows[0].id, JSON.stringify({ announcementId: rows[0].id }), `announcement:publish:${rows[0].id}`, input.publishAt, profileId(actor)]);
    }
    await auditPostgres(client, actor, 'announcement.created', rows[0].id, { status });
    await client.query('commit');
    if (requestedStatus === 'PUBLISHED') return publishAnnouncement(actor, rows[0].id);
    return { ...postgresAnnouncementDto(rows[0]), audiences: preview.audiences };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

async function getManageableAnnouncement(actor, id, { lock = false, client = null } = {}) {
  assertPublisher(actor);
  if (!usingPostgres) {
    const announcement = listRows('announcements', { filters: [{ column: 'id', value: id }], single: true }).data;
    if (!announcement || !actorCanManage(actor, announcement)) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
    return announcement;
  }
  const database = client || getDatabasePool();
  const { rows } = await database.query(`select *, case when status = 'PUBLISHED' and expires_at <= now() then 'EXPIRED' else status end as effective_status
    from public.announcements where id = $1 ${lock ? 'for update' : ''}`, [id]);
  if (!rows[0] || !actorCanManage(actor, rows[0])) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  return rows[0];
}

export async function updateAnnouncement(actor, id, payload = {}) {
  const current = await getManageableAnnouncement(actor, id);
  const contentChanged = payload.title !== undefined || payload.message !== undefined || payload.content !== undefined;
  if ((current.status || '').toUpperCase() === 'PUBLISHED' && contentChanged) {
    if (!payload.createRevision) throw failure('ANNOUNCEMENT_REVISION_REQUIRED', 'Published content is immutable. Create a revision to change its title or message.', 409);
    const audiences = usingPostgres
      ? (await getDatabasePool().query('select audience_type as type, department, role_key as "roleKey", user_id as "userId" from public.announcement_audiences where announcement_id = $1', [id])).rows
      : listRows('announcement_audiences').data.filter((item) => String(item.announcementId) === String(id));
    const currentInput = usingPostgres ? postgresAnnouncementDto(current) : localAnnouncementDto(current);
    const created = await createAnnouncement(actor, { ...currentInput, ...payload, audiences, status: 'DRAFT' });
    if (usingPostgres) await getDatabasePool().query('update public.announcements set supersedes_id = $2, revision_number = $3 where id = $1', [created.id, id, Number(current.revision_number || 1) + 1]);
    else updateRows('announcements', [{ column: 'id', value: created.id }], { supersedesId: id, revisionNumber: Number(current.revisionNumber || 1) + 1 });
    return { ...created, supersedesId: id };
  }

  const audienceChanged = payload.audiences !== undefined;
  if ((current.status || '').toUpperCase() === 'PUBLISHED' && audienceChanged) {
    throw failure('ANNOUNCEMENT_RECIPIENTS_IMMUTABLE', 'Published recipient snapshots cannot be changed. Create a revision instead.', 409);
  }

  const input = normalizeInput(payload, actor, { partial: true });
  const currentDto = usingPostgres ? postgresAnnouncementDto(current) : localAnnouncementDto(current);
  const nextPublishAt = input.publishAt !== undefined ? input.publishAt : currentDto.publishAt;
  const nextExpiresAt = input.expiresAt !== undefined ? input.expiresAt : currentDto.expiresAt;
  if (nextPublishAt && nextExpiresAt && Date.parse(nextExpiresAt) <= Date.parse(nextPublishAt)) {
    throw failure('ANNOUNCEMENT_DATE_INVALID', 'Expiration must be after publication.');
  }
  if ((current.status || '').toUpperCase() === 'SCHEDULED' && (!nextPublishAt || Date.parse(nextPublishAt) <= Date.now())) {
    throw failure('ANNOUNCEMENT_DATE_INVALID', 'Scheduled announcements require a future publish date.');
  }
  const audiencePreview = audienceChanged ? await previewAnnouncementAudience(actor, { audiences: payload.audiences }) : null;
  const allowed = ['priority', 'category', 'publishAt', 'expiresAt', 'isPinned', 'requiresAcknowledgment', 'relatedUrl', 'relatedEntityType', 'relatedEntityId'];
  if ((current.status || '').toUpperCase() !== 'PUBLISHED') allowed.push('title', 'message');
  const patch = Object.fromEntries(allowed.filter((key) => input[key] !== undefined).map((key) => [key, input[key]]));
  if (!usingPostgres) {
    const updated = updateRows('announcements', [{ column: 'id', value: current.id }], { ...patch, updatedAt: new Date().toISOString() }).data[0];
    if (audiencePreview) {
      deleteRows('announcement_audiences', [{ column: 'announcementId', value: current.id }]);
      audiencePreview.audiences.forEach((audience) => insertRows('announcement_audiences', { announcementId: current.id, ...audience, createdAt: new Date().toISOString() }));
    }
    auditLocal(actor, 'announcement.updated', id, `Updated announcement "${updated.title}".`);
    return { ...localAnnouncementDto(updated), ...(audiencePreview ? { audiences: audiencePreview.audiences, recipientCount: audiencePreview.count } : {}) };
  }
  const column = { publishAt: 'publish_at', expiresAt: 'expires_at', isPinned: 'is_pinned', requiresAcknowledgment: 'requires_acknowledgment', relatedUrl: 'related_url', relatedEntityType: 'related_entity_type', relatedEntityId: 'related_entity_id' };
  const entries = Object.entries(patch);
  if (!entries.length && !audiencePreview) return postgresAnnouncementDto(current);
  const client = await getDatabasePool().connect();
  try {
    await client.query('begin');
    let updated = current;
    if (entries.length) {
      const sets = entries.map(([key], index) => `${column[key] || key} = $${index + 2}`);
      const { rows } = await client.query(`update public.announcements set ${sets.join(', ')}, updated_at = now() where id = $1 returning *`, [id, ...entries.map(([, value]) => value)]);
      updated = rows[0];
    }
    if (audiencePreview) {
      await client.query('delete from public.announcement_audiences where announcement_id=$1', [id]);
      for (const audience of audiencePreview.audiences) {
        await client.query(`insert into public.announcement_audiences (announcement_id,audience_type,department,role_key,user_id)
          values ($1,$2,$3,$4,$5)`, [id, audience.type, audience.department, audience.roleKey, audience.userId]);
      }
    }
    if ((current.status || '').toUpperCase() === 'SCHEDULED' && input.publishAt !== undefined) {
      await client.query(`update public.automation_jobs set scheduled_for=$1,status='PENDING',next_retry_at=null,updated_at=now()
        where idempotency_key=$2 and job_type='PUBLISH_ANNOUNCEMENT' and status in ('PENDING','RETRYING')`, [nextPublishAt, `announcement:publish:${id}`]);
    }
    await auditPostgres(client, actor, 'announcement.updated', id, { fields: [...entries.map(([key]) => key), ...(audiencePreview ? ['audiences'] : [])] });
    await client.query('commit');
    return { ...postgresAnnouncementDto(updated), ...(audiencePreview ? { audiences: audiencePreview.audiences, recipientCount: audiencePreview.count } : {}) };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

function announcementActionUrl(recipient, announcementId) {
  const prefix = { studio: '/studio', studio_admin: '/studio-admin', manager: '/manager', account_manager: '/account-manager', account_manager_admin: '/account-manager-admin', super_admin: '/admin' }[recipient.role] || '';
  return `${prefix}/announcements/${announcementId}`;
}

async function queueUrgentAnnouncementEmail(client, announcement, recipient, notificationId, actionUrl) {
  const eventKey = `announcement:${announcement.id}:${recipient.id || recipient.user_id}`;
  await client.query(`insert into public.notification_deliveries (notification_id,user_id,channel,status)
    values ($1,$2,'EMAIL','PENDING') on conflict (notification_id,channel) do nothing`, [notificationId, recipient.id || recipient.user_id]);
  await client.query(`insert into public.automation_jobs (job_type,entity_type,entity_id,payload,idempotency_key,scheduled_for,max_attempts,priority,requested_by,correlation_id)
    values ('EMAIL_NOTIFICATION','announcement',$1,$2::jsonb,$3,now(),3,90,$4,$3)
    on conflict (idempotency_key) do nothing`, [announcement.id, JSON.stringify({
    template: 'announcement', recipientUserId: recipient.id || recipient.user_id, notificationId,
    announcement: { id: announcement.id, title: announcement.title, message: announcement.message, priority: announcement.priority, category: announcement.category, expiresAt: announcement.expires_at },
    actionUrl
  }), `email:${eventKey}`, announcement.published_by || announcement.created_by]);
}

export async function publishAnnouncement(actor, id) {
  assertPublisher(actor);
  if (!usingPostgres) {
    const current = await getManageableAnnouncement(actor, id);
    if (current.status === 'PUBLISHED') return { ...localAnnouncementDto(current), recipientCount: listRows('announcement_recipients').data.filter((item) => String(item.announcementId) === String(id)).length };
    if (current.status === 'ARCHIVED') throw failure('ANNOUNCEMENT_TRANSITION_INVALID', 'Archived announcements cannot be published.', 409);
    const audiences = listRows('announcement_audiences').data.filter((item) => String(item.announcementId) === String(id));
    const users = activeLocalUsers();
    validateAudienceScope(actor, audiences, users);
    const recipients = resolveAudienceUsers(audiences, users);
    const timestamp = new Date().toISOString();
    const updated = updateRows('announcements', [{ column: 'id', value: current.id }], { status: 'PUBLISHED', publishedAt: timestamp, publishedBy: actor.id, publishAt: current.publishAt || timestamp, updatedAt: timestamp }).data[0];
    for (const recipient of recipients) {
      if (!listRows('announcement_recipients').data.some((item) => String(item.announcementId) === String(id) && String(item.userId) === String(recipient.id))) {
        insertRows('announcement_recipients', { announcementId: id, userId: recipient.id, deliveredAt: timestamp, viewedAt: null, acknowledgedAt: null, createdAt: timestamp });
      }
      createNotification({ userId: recipient.id, actorUserId: actor.id, type: NOTIFICATION_TYPES.ANNOUNCEMENT_PUBLISHED, category: 'ANNOUNCEMENT', title: `New ${updated.publisherDepartment ? 'Department ' : ''}Announcement`, message: updated.message.slice(0, 240), resourceType: 'announcement', resourceId: id, priority: updated.priority, actionUrl: announcementActionUrl(recipient, id), eventKey: `announcement:${id}:${recipient.id}`, metadata: { announcementId: id } });
    }
    auditLocal(actor, 'announcement.published', id, `Published announcement "${updated.title}".`, { recipientCount: recipients.length });
    return { ...localAnnouncementDto(updated), recipientCount: recipients.length };
  }

  const client = await getDatabasePool().connect();
  try {
    await client.query('begin');
    const current = await getManageableAnnouncement(actor, id, { lock: true, client });
    if (current.status === 'ARCHIVED') throw failure('ANNOUNCEMENT_TRANSITION_INVALID', 'Archived announcements cannot be published.', 409);
    if (current.status !== 'PUBLISHED') {
      await client.query(`update public.announcements set status='PUBLISHED', published_at=coalesce(published_at,now()), published_by=coalesce(published_by,$2), publish_at=coalesce(publish_at,now()), updated_at=now() where id=$1`, [id, profileId(actor)]);
    }
    const { rows: recipientRows } = await client.query(`
      with resolved as (
        select distinct p.id
        from public.profiles p join public.roles r on r.id=p.role_id
        join public.announcement_audiences aa on aa.announcement_id=$1
        where p.status='ACTIVE' and (
          aa.audience_type='COMPANY'
          or (aa.audience_type='DEPARTMENT' and p.department=aa.department)
          or (aa.audience_type='ROLE' and r.key=aa.role_key and (aa.department is null or p.department=aa.department))
          or (aa.audience_type='USER' and p.id=aa.user_id)
        )
      )
      insert into public.announcement_recipients (announcement_id,user_id)
      select $1,id from resolved on conflict do nothing returning user_id
    `, [id]);
    const { rows: allRecipients } = await client.query(`select p.id,p.email,concat_ws(' ',p.first_name,p.last_name) as name,r.key role from public.announcement_recipients ar join public.profiles p on p.id=ar.user_id join public.roles r on r.id=p.role_id where ar.announcement_id=$1`, [id]);
    for (const recipient of allRecipients) {
      const actionUrl = announcementActionUrl(recipient, id);
      const { rows: notifications } = await client.query(`insert into public.notifications
        (user_id,actor_user_id,type,category,title,message,entity_type,entity_id,priority,action_url,metadata,event_key)
        values ($1,$2,$3,'ANNOUNCEMENT',$4,$5,'announcement',$6,$7,$8,$9::jsonb,$10)
        on conflict (user_id,event_key) where event_key is not null do update set event_key=excluded.event_key returning id`, [
        recipient.id, profileId(actor), NOTIFICATION_TYPES.ANNOUNCEMENT_PUBLISHED,
        current.publisher_department ? 'New Department Announcement' : 'New Company Announcement', current.message.slice(0, 240), String(id), current.priority,
        actionUrl, JSON.stringify({ announcementId: id }), `announcement:${id}:${recipient.id}`
      ]);
      if (notifications[0]) {
        await client.query(`insert into public.notification_deliveries (notification_id,user_id,channel,status,sent_at)
          values ($1,$2,'IN_APP','SENT',now()) on conflict (notification_id,channel) do nothing`, [notifications[0].id, recipient.id]);
        if (current.priority === 'URGENT') await queueUrgentAnnouncementEmail(client, current, recipient, notifications[0].id, actionUrl);
      }
    }
    await auditPostgres(client, actor, 'announcement.published', id, { recipientCount: allRecipients.length, insertedRecipients: recipientRows.length });
    await client.query('commit');
    return { ...postgresAnnouncementDto({ ...current, status: 'PUBLISHED', published_at: current.published_at || new Date().toISOString() }), recipientCount: allRecipients.length };
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

export async function archiveAnnouncement(actor, id) {
  const current = await getManageableAnnouncement(actor, id);
  if (!usingPostgres) {
    const updated = updateRows('announcements', [{ column: 'id', value: current.id }], { status: 'ARCHIVED', archivedAt: new Date().toISOString(), archivedBy: actor.id, updatedAt: new Date().toISOString() }).data[0];
    auditLocal(actor, 'announcement.archived', id, `Archived announcement "${updated.title}".`);
    return localAnnouncementDto(updated);
  }
  const { rows } = await getDatabasePool().query(`update public.announcements set status='ARCHIVED',archived_at=now(),archived_by=$2,updated_at=now() where id=$1 returning *`, [id, profileId(actor)]);
  return postgresAnnouncementDto(rows[0]);
}

function localRecipient(announcementId, userId) {
  return listRows('announcement_recipients').data.find((item) => String(item.announcementId) === String(announcementId) && String(item.userId) === String(userId));
}

export async function listAnnouncementsForUser(actor, query = {}) {
  const userId = profileId(actor);
  const status = normalizeCode(query.status || 'ACTIVE');
  const priority = query.priority ? normalizeCode(query.priority) : null;
  const requiresAcknowledgment = query.requiresAcknowledgment === 'true' || query.requiresAcknowledgment === true;
  const unread = query.unread === 'true' || query.unread === true;
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
  if (!usingPostgres) {
    const recipients = listRows('announcement_recipients').data.filter((item) => String(item.userId) === String(userId));
    const recipientById = new Map(recipients.map((item) => [String(item.announcementId), item]));
    let items = listRows('announcements').data.filter((item) => recipientById.has(String(item.id))).map((item) => {
      const recipient = recipientById.get(String(item.id));
      return { ...localAnnouncementDto(item), deliveredAt: recipient.deliveredAt, viewedAt: recipient.viewedAt, acknowledgedAt: recipient.acknowledgedAt, dismissedBannerAt: recipient.dismissedBannerAt };
    });
    if (status === 'ACTIVE') items = items.filter((item) => item.status === 'PUBLISHED' && item.effectiveStatus !== 'EXPIRED');
    else if (status !== 'ALL') items = items.filter((item) => item.effectiveStatus === status);
    if (priority) items = items.filter((item) => item.priority === priority);
    if (requiresAcknowledgment) items = items.filter((item) => item.requiresAcknowledgment && !item.acknowledgedAt);
    if (unread) items = items.filter((item) => !item.viewedAt);
    items.sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || ['URGENT', 'IMPORTANT', 'NORMAL'].indexOf(a.priority) - ['URGENT', 'IMPORTANT', 'NORMAL'].indexOf(b.priority) || String(b.publishedAt).localeCompare(String(a.publishedAt)));
    return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: items.length };
  }
  const clauses = ['ar.user_id=$1']; const params = [userId];
  if (status === 'ACTIVE') clauses.push("a.status='PUBLISHED' and (a.expires_at is null or a.expires_at>now()) and a.publish_at<=now()");
  else if (status !== 'ALL' && status === 'EXPIRED') clauses.push("a.status='PUBLISHED' and a.expires_at<=now()");
  else if (status !== 'ALL') { params.push(status); clauses.push(`a.status=$${params.length}`); }
  if (priority) { params.push(priority); clauses.push(`a.priority=$${params.length}`); }
  if (requiresAcknowledgment) clauses.push('a.requires_acknowledgment and ar.acknowledged_at is null');
  if (unread) clauses.push('ar.viewed_at is null');
  const countParams = [...params];
  params.push(pageSize, (page - 1) * pageSize);
  const base = `from public.announcements a join public.announcement_recipients ar on ar.announcement_id=a.id
    left join public.profiles author on author.id=a.created_by where ${clauses.join(' and ')}`;
  const [items, count] = await Promise.all([
    getDatabasePool().query(`select a.*,case when a.status='PUBLISHED' and a.expires_at<=now() then 'EXPIRED' else a.status end as effective_status,
      ar.viewed_at,ar.acknowledged_at,ar.dismissed_banner_at,concat_ws(' ',author.first_name,author.last_name) as author_name ${base}
      order by a.is_pinned desc,case a.priority when 'URGENT' then 1 when 'IMPORTANT' then 2 else 3 end,a.published_at desc limit $${params.length - 1} offset $${params.length}`, params),
    getDatabasePool().query(`select count(*)::int as total ${base}`, countParams)
  ]);
  return { items: items.rows.map(postgresAnnouncementDto), page, pageSize, total: count.rows[0]?.total || 0 };
}

export async function getAnnouncement(actor, id) {
  const userId = profileId(actor);
  if (!usingPostgres) {
    const announcement = listRows('announcements', { filters: [{ column: 'id', value: id }], single: true }).data;
    const recipient = localRecipient(id, userId);
    if (!announcement || (!recipient && !actorCanManage(actor, announcement))) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
    if (recipient && !recipient.viewedAt) updateRows('announcement_recipients', [{ column: 'id', value: recipient.id }], { viewedAt: new Date().toISOString() });
    return { ...localAnnouncementDto(announcement), deliveredAt: recipient?.deliveredAt || null, viewedAt: recipient?.viewedAt || null, acknowledgedAt: recipient?.acknowledgedAt || null, dismissedBannerAt: recipient?.dismissedBannerAt || null, manageable: actorCanManage(actor, announcement) };
  }
  const { rows } = await getDatabasePool().query(`select a.*,case when a.status='PUBLISHED' and a.expires_at<=now() then 'EXPIRED' else a.status end as effective_status,
    ar.viewed_at,ar.acknowledged_at,ar.dismissed_banner_at,concat_ws(' ',p.first_name,p.last_name) as author_name
    from public.announcements a left join public.announcement_recipients ar on ar.announcement_id=a.id and ar.user_id=$2
    left join public.profiles p on p.id=a.created_by where a.id=$1`, [id, userId]);
  const item = rows[0];
  if (!item || (!item.viewed_at && !(await getDatabasePool().query('select 1 from public.announcement_recipients where announcement_id=$1 and user_id=$2', [id, userId])).rowCount && !actorCanManage(actor, item))) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  await getDatabasePool().query('update public.announcement_recipients set viewed_at=coalesce(viewed_at,now()) where announcement_id=$1 and user_id=$2', [id, userId]);
  return { ...postgresAnnouncementDto({ ...item, viewed_at: item.viewed_at || new Date().toISOString() }), manageable: actorCanManage(actor, item) };
}

export async function acknowledgeAnnouncement(actor, id) {
  const userId = profileId(actor);
  if (!usingPostgres) {
    const announcement = listRows('announcements', { filters: [{ column: 'id', value: id }], single: true }).data;
    const recipient = localRecipient(id, userId);
    if (!announcement || !recipient) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
    if (!announcement.requiresAcknowledgment) throw failure('ANNOUNCEMENT_ACK_NOT_REQUIRED', 'This announcement does not require acknowledgment.', 409);
    return updateRows('announcement_recipients', [{ column: 'id', value: recipient.id }], { viewedAt: recipient.viewedAt || new Date().toISOString(), acknowledgedAt: recipient.acknowledgedAt || new Date().toISOString() }).data[0];
  }
  const { rows } = await getDatabasePool().query(`update public.announcement_recipients ar set viewed_at=coalesce(viewed_at,now()),acknowledged_at=coalesce(acknowledged_at,now())
    from public.announcements a where ar.announcement_id=$1 and ar.user_id=$2 and a.id=ar.announcement_id and a.requires_acknowledgment returning ar.*`, [id, userId]);
  if (!rows[0]) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Acknowledgment is unavailable for this announcement.', 404);
  return { announcementId: rows[0].announcement_id, userId: rows[0].user_id, acknowledgedAt: rows[0].acknowledged_at };
}

export async function dismissAnnouncementBanner(actor, id) {
  const userId = profileId(actor);
  if (!usingPostgres) {
    const recipient = localRecipient(id, userId);
    if (!recipient) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
    return updateRows('announcement_recipients', [{ column: 'id', value: recipient.id }], { dismissedBannerAt: recipient.dismissedBannerAt || new Date().toISOString() }).data[0];
  }
  const { rows } = await getDatabasePool().query('update public.announcement_recipients set dismissed_banner_at=coalesce(dismissed_banner_at,now()) where announcement_id=$1 and user_id=$2 returning *', [id, userId]);
  if (!rows[0]) throw failure('ANNOUNCEMENT_NOT_FOUND', 'Announcement not found.', 404);
  return { announcementId: id, dismissedBannerAt: rows[0].dismissed_banner_at };
}

export async function listManagedAnnouncements(actor, query = {}) {
  assertPublisher(actor);
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 20));
  const search = String(query.search || '').trim().toLowerCase();
  const status = query.status ? normalizeCode(query.status) : null;
  if (!usingPostgres) {
    let items = listRows('announcements').data.filter((item) => actorCanManage(actor, item));
    if (search) items = items.filter((item) => `${item.title} ${item.message} ${item.category}`.toLowerCase().includes(search));
    if (status) items = items.filter((item) => localAnnouncementDto(item).effectiveStatus === status);
    const recipients = listRows('announcement_recipients').data;
    items = items.map((item) => {
      const rows = recipients.filter((recipient) => String(recipient.announcementId) === String(item.id));
      return { ...localAnnouncementDto(item), recipientCount: rows.length, viewedCount: rows.filter((row) => row.viewedAt).length, acknowledgedCount: rows.filter((row) => row.acknowledgedAt).length };
    }).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { items: items.slice((page - 1) * pageSize, page * pageSize), page, pageSize, total: items.length };
  }
  const params = []; const clauses = [];
  if (actor.role !== 'super_admin') { params.push(publisherDepartment(actor)); clauses.push(`a.publisher_department=$${params.length}`); }
  if (search) { params.push(`%${search}%`); clauses.push(`(a.title ilike $${params.length} or a.message ilike $${params.length})`); }
  if (status === 'EXPIRED') clauses.push("a.status='PUBLISHED' and a.expires_at<=now()");
  else if (status) { params.push(status); clauses.push(`a.status=$${params.length}`); }
  const where = clauses.length ? `where ${clauses.join(' and ')}` : '';
  const countParams = [...params]; params.push(pageSize, (page - 1) * pageSize);
  const [items, count] = await Promise.all([
    getDatabasePool().query(`select a.*,case when a.status='PUBLISHED' and a.expires_at<=now() then 'EXPIRED' else a.status end as effective_status,
      count(ar.user_id)::int recipient_count,count(ar.viewed_at)::int viewed_count,count(ar.acknowledged_at)::int acknowledged_count
      from public.announcements a left join public.announcement_recipients ar on ar.announcement_id=a.id ${where}
      group by a.id order by a.created_at desc limit $${params.length - 1} offset $${params.length}`, params),
    getDatabasePool().query(`select count(*)::int total from public.announcements a ${where}`, countParams)
  ]);
  return { items: items.rows.map(postgresAnnouncementDto), page, pageSize, total: count.rows[0]?.total || 0 };
}

export async function getAnnouncementAnalytics(actor, id, { pendingOnly = false } = {}) {
  const announcement = await getManageableAnnouncement(actor, id);
  if (!usingPostgres) {
    const users = new Map(activeLocalUsers().map((user) => [String(user.id), user]));
    const recipients = listRows('announcement_recipients').data.filter((item) => String(item.announcementId) === String(id));
    const pending = recipients.filter((item) => !item.acknowledgedAt).map((item) => ({ id: item.userId, name: users.get(String(item.userId))?.name, department: users.get(String(item.userId))?.department }));
    return { announcement: localAnnouncementDto(announcement), recipients: recipients.length, delivered: recipients.filter((item) => item.deliveredAt).length, viewed: recipients.filter((item) => item.viewedAt).length, unread: recipients.filter((item) => !item.viewedAt).length, acknowledged: recipients.filter((item) => item.acknowledgedAt).length, pendingAcknowledgment: announcement.requiresAcknowledgment ? pending.length : 0, pending: pendingOnly ? pending : undefined };
  }
  const { rows } = await getDatabasePool().query(`select count(*)::int recipients,count(delivered_at)::int delivered,count(viewed_at)::int viewed,
    count(*) filter(where viewed_at is null)::int unread,count(acknowledged_at)::int acknowledged,count(*) filter(where acknowledged_at is null)::int pending
    from public.announcement_recipients where announcement_id=$1`, [id]);
  let pending;
  if (pendingOnly) {
    pending = (await getDatabasePool().query(`select p.id,concat_ws(' ',p.first_name,p.last_name) name,p.department
      from public.announcement_recipients ar join public.profiles p on p.id=ar.user_id where ar.announcement_id=$1 and ar.acknowledged_at is null order by name`, [id])).rows;
  }
  return { announcement: postgresAnnouncementDto(announcement), recipients: rows[0].recipients, delivered: rows[0].delivered, viewed: rows[0].viewed, unread: rows[0].unread, acknowledged: rows[0].acknowledged, pendingAcknowledgment: announcement.requires_acknowledgment ? rows[0].pending : 0, pending };
}

export async function publishScheduledAnnouncement(announcementId) {
  if (!usingPostgres) throw failure('ANNOUNCEMENT_SCHEDULER_UNAVAILABLE', 'Scheduled publishing requires PostgreSQL.', 503);
  const { rows } = await getDatabasePool().query(`select p.id,p.legacy_user_id,p.department,r.key role,coalesce(array_agg(perm.key) filter(where perm.key is not null),'{}') permissions
    from public.announcements a join public.profiles p on p.id=a.created_by join public.roles r on r.id=p.role_id
    left join public.role_permissions rp on rp.role_id=r.id left join public.permissions perm on perm.id=rp.permission_id
    where a.id=$1 and a.status='SCHEDULED' and a.publish_at<=now() group by p.id,r.key`, [announcementId]);
  if (!rows[0]) return { skipped: true };
  const actor = { id: rows[0].legacy_user_id || rows[0].id, profileId: rows[0].id, department: rows[0].department, role: rows[0].role, permissions: rows[0].permissions };
  return publishAnnouncement(actor, announcementId);
}
