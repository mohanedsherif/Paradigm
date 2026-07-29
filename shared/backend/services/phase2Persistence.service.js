import { getDatabasePool } from '../db/client.js';

function failure(code, message, status = 400) { const error = new Error(message); error.code = code; error.status = status; return error; }
function db() { const pool = getDatabasePool(); if (!pool) throw failure('DATABASE_UNAVAILABLE', 'PostgreSQL persistence is not configured.', 503); return pool; }

export async function profileForLegacyUser(legacyUserId) {
  const { rows } = await db().query('select id, role_id, department, status from public.profiles where id::text = $1 or legacy_user_id = $1 limit 1', [String(legacyUserId)]);
  if (!rows[0]) throw failure('PROFILE_NOT_MIGRATED', 'Your application profile has not been migrated to PostgreSQL.', 503);
  return rows[0];
}

function calendarScope(user, profile) {
  if (user.role === 'super_admin') return { clause: 'true', values: [] };
  if (['studio_admin', 'account_manager_admin', 'manager'].includes(user.role)) return { clause: '(assigned_to = $1 or created_by = $1 or visibility in (\'TEAM\', \'ORGANIZATION\'))', values: [profile.id] };
  return { clause: '(assigned_to = $1 or created_by = $1)', values: [profile.id] };
}

export async function listCalendarEvents(user, query = {}) {
  const profile = await profileForLegacyUser(user.id);
  const from = query.from ? new Date(query.from) : new Date(Date.now() - 31 * 86400000);
  const to = query.to ? new Date(query.to) : new Date(Date.now() + 62 * 86400000);
  if (Number.isNaN(+from) || Number.isNaN(+to) || from > to) throw failure('INVALID_DATE_RANGE', 'A valid calendar date range is required.');
  const scope = calendarScope(user, profile);
  const fromParameter = scope.values.length + 1;
  const toParameter = scope.values.length + 2;
  const values = [...scope.values, from.toISOString(), to.toISOString()];
  const { rows } = await db().query(
    `select * from public.calendar_events
     where starts_at < $${toParameter}
       and coalesce(ends_at, starts_at) >= $${fromParameter}
       and ${scope.clause}
     order by starts_at asc
     limit 500`,
    values
  );
  return rows;
}

export async function createCalendarEvent(user, input) {
  const profile = await profileForLegacyUser(user.id);
  const title = String(input.title || '').trim(); const startsAt = new Date(input.startsAt); const endsAt = input.endsAt ? new Date(input.endsAt) : null;
  if (!title || Number.isNaN(+startsAt) || (endsAt && (Number.isNaN(+endsAt) || endsAt < startsAt))) throw failure('INVALID_CALENDAR_EVENT', 'Title and a valid start/end time are required.');
  const assignedTo = input.assignedTo || profile.id;
  if (assignedTo !== profile.id && !['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role)) throw failure('PERMISSION_DENIED', 'You cannot assign calendar events to another user.', 403);
  const { rows } = await db().query(`insert into public.calendar_events (title,description,event_type,starts_at,ends_at,all_day,created_by,assigned_to,related_client_id,related_event_id,related_task_id,visibility,reminder_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`, [title, input.description || null, input.eventType || 'PERSONAL', startsAt.toISOString(), endsAt?.toISOString() || null, Boolean(input.allDay), profile.id, assignedTo, input.relatedClientId || null, input.relatedEventId || null, input.relatedTaskId || null, input.visibility || 'PRIVATE', input.reminderAt || null]);
  return rows[0];
}

export async function listTodos(user, query = {}) {
  const profile = await profileForLegacyUser(user.id); const page = Math.max(1, Number(query.page) || 1); const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 30));
  const elevated = ['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role); const values = elevated ? [] : [profile.id];
  const where = elevated ? 'true' : '(owner_id = $1 or assigned_to = $1)';
  const { rows } = await db().query(`select *, count(*) over() as total_count from public.todos where ${where} order by completed_at nulls first, due_at nulls last, created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`, values);
  return { items: rows, page, pageSize, total: Number(rows[0]?.total_count || 0) };
}

export async function createTodo(user, input) {
  const profile = await profileForLegacyUser(user.id); const title = String(input.title || '').trim(); if (!title) throw failure('INVALID_TODO', 'Todo title is required.');
  const assignedTo = input.assignedTo || profile.id;
  if (assignedTo !== profile.id && !['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role)) throw failure('PERMISSION_DENIED', 'You cannot assign todos to another user.', 403);
  const { rows } = await db().query(`insert into public.todos (title,description,owner_id,assigned_by,assigned_to,status,priority,due_at,related_client_id,related_event_id,related_task_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`, [title, input.description || null, assignedTo, profile.id, assignedTo, input.status || 'PENDING', input.priority || 'MEDIUM', input.dueAt || null, input.relatedClientId || null, input.relatedEventId || null, input.relatedTaskId || null]);
  return rows[0];
}

async function ownedTodo(user, id) {
  const profile = await profileForLegacyUser(user.id); const { rows } = await db().query('select * from public.todos where id = $1', [id]); const todo = rows[0];
  if (!todo) throw failure('TODO_NOT_FOUND', 'Todo not found.', 404);
  if (!['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role) && todo.owner_id !== profile.id && todo.assigned_to !== profile.id) throw failure('PERMISSION_DENIED', 'You cannot access this todo.', 403);
  return { todo, profile };
}

export async function updateTodo(user, id, input) {
  const { todo, profile } = await ownedTodo(user, id); const complete = input.status === 'DONE';
  if (todo.status === 'DONE' && input.status && input.status !== 'DONE' && !['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role)) throw failure('PERMISSION_DENIED', 'Only an authorized manager can reopen a completed todo.', 403);
  const { rows } = await db().query(`update public.todos set title = coalesce($2,title), description = coalesce($3,description), status = coalesce($4,status), priority = coalesce($5,priority), due_at = coalesce($6,due_at), completed_at = case when $4 = 'DONE' then now() when $4 is not null and $4 <> 'DONE' then null else completed_at end, reopened_at = case when $4 is not null and $4 <> 'DONE' and status = 'DONE' then now() else reopened_at end, reopen_reason = case when $4 is not null and $4 <> 'DONE' and status = 'DONE' then $7 else reopen_reason end, updated_at = now() where id = $1 returning *`, [id, input.title || null, input.description || null, input.status || null, input.priority || null, input.dueAt || null, input.reopenReason || null]);
  return rows[0];
}

export async function deleteTodo(user, id) { await ownedTodo(user, id); const { rows } = await db().query('delete from public.todos where id = $1 returning id', [id]); return rows[0]; }

async function ownedCalendarEvent(user, id) {
  const profile = await profileForLegacyUser(user.id); const { rows } = await db().query('select * from public.calendar_events where id = $1', [id]); const event = rows[0];
  if (!event) throw failure('CALENDAR_EVENT_NOT_FOUND', 'Calendar event not found.', 404);
  if (!['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role) && event.created_by !== profile.id && event.assigned_to !== profile.id) throw failure('PERMISSION_DENIED', 'You cannot access this calendar event.', 403);
  return event;
}

export async function updateCalendarEvent(user, id, input) {
  await ownedCalendarEvent(user, id); const startsAt = input.startsAt ? new Date(input.startsAt) : null; const endsAt = input.endsAt ? new Date(input.endsAt) : null;
  if ((startsAt && Number.isNaN(+startsAt)) || (endsAt && Number.isNaN(+endsAt)) || (startsAt && endsAt && endsAt < startsAt)) throw failure('INVALID_CALENDAR_EVENT', 'The event end must be after its start.');
  const { rows } = await db().query('update public.calendar_events set title = coalesce($2,title), description = coalesce($3,description), starts_at = coalesce($4,starts_at), ends_at = coalesce($5,ends_at), all_day = coalesce($6,all_day), event_type = coalesce($7,event_type), updated_at = now() where id = $1 returning *', [id, input.title || null, input.description || null, startsAt?.toISOString() || null, endsAt?.toISOString() || null, typeof input.allDay === 'boolean' ? input.allDay : null, input.eventType || null]);
  return rows[0];
}

export async function deleteCalendarEvent(user, id) { await ownedCalendarEvent(user, id); const { rows } = await db().query('delete from public.calendar_events where id = $1 returning id', [id]); return rows[0]; }
