import { getDatabasePool } from '../db/client.js';

function failure(code, message, status = 400) { const error = new Error(message); error.code = code; error.status = status; return error; }
function db() { const pool = getDatabasePool(); if (!pool) throw failure('DATABASE_UNAVAILABLE', 'PostgreSQL persistence is not configured.', 503); return pool; }
function isUuid(value) { return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(value || '')); }
const validEventTypes = new Set(['EVENT', 'TASK', 'DEADLINE', 'MEETING', 'PERSONAL']);
const validRecurrenceFrequencies = new Set(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);
const validReminderMinutes = new Set([0, 5, 10, 30, 60, 1440]);

function calendarInput(input, { partial = false } = {}) {
  const title = input.title === undefined && partial ? undefined : String(input.title || '').trim();
  const startsAt = input.startsAt === undefined && partial ? undefined : new Date(input.startsAt);
  const endsAt = input.endsAt === undefined && partial ? undefined : input.endsAt ? new Date(input.endsAt) : null;
  if ((!partial && !title) || (title !== undefined && !title)) throw failure('INVALID_CALENDAR_EVENT', 'A title is required.');
  if (startsAt !== undefined && Number.isNaN(+startsAt)) throw failure('INVALID_CALENDAR_EVENT', 'A valid start time is required.');
  if (endsAt && Number.isNaN(+endsAt)) throw failure('INVALID_CALENDAR_EVENT', 'A valid end time is required.');
  if (startsAt && endsAt && endsAt <= startsAt) throw failure('INVALID_CALENDAR_EVENT', 'The event end must be after its start.');
  const eventType = input.eventType === undefined && partial ? undefined : String(input.eventType || 'PERSONAL').toUpperCase();
  if (eventType !== undefined && !validEventTypes.has(eventType)) throw failure('INVALID_CALENDAR_EVENT_TYPE', 'Unsupported calendar event type.');
  const recurrenceRule = input.recurrenceRule === undefined && partial ? undefined : input.recurrenceRule || null;
  if (recurrenceRule) {
    const frequency = String(recurrenceRule.frequency || '').toUpperCase();
    const interval = Math.max(1, Math.min(365, Number(recurrenceRule.interval) || 1));
    if (!validRecurrenceFrequencies.has(frequency)) throw failure('INVALID_RECURRENCE_RULE', 'Unsupported recurrence frequency.');
    recurrenceRule.frequency = frequency;
    recurrenceRule.interval = interval;
  }
  const reminderMinutes = input.reminderMinutes === undefined && partial ? undefined : input.reminderMinutes;
  if (reminderMinutes !== undefined && reminderMinutes !== null && !validReminderMinutes.has(Number(reminderMinutes))) {
    throw failure('INVALID_REMINDER', 'Unsupported reminder interval.');
  }
  return {
    title,
    startsAt,
    endsAt,
    eventType,
    recurrenceRule,
    reminderMinutes: reminderMinutes === undefined ? undefined : reminderMinutes === null ? null : Number(reminderMinutes),
  };
}

function advanceOccurrence(date, frequency, interval) {
  const next = new Date(date);
  if (frequency === 'DAILY') next.setUTCDate(next.getUTCDate() + interval);
  if (frequency === 'WEEKLY') next.setUTCDate(next.getUTCDate() + (7 * interval));
  if (frequency === 'MONTHLY') next.setUTCMonth(next.getUTCMonth() + interval);
  if (frequency === 'YEARLY') next.setUTCFullYear(next.getUTCFullYear() + interval);
  return next;
}

export function expandRecurringEvents(rows, from, to) {
  const expanded = [];
  for (const row of rows) {
    if (!row.recurrence_rule?.frequency) {
      expanded.push(row);
      continue;
    }
    const frequency = String(row.recurrence_rule.frequency).toUpperCase();
    const interval = Math.max(1, Number(row.recurrence_rule.interval) || 1);
    const duration = Math.max(0, new Date(row.ends_at || row.starts_at) - new Date(row.starts_at));
    let occurrence = new Date(row.starts_at);
    let count = 0;
    while (occurrence < to && count < 500) {
      const occurrenceEnd = new Date(occurrence.getTime() + duration);
      if (occurrenceEnd >= from) {
        expanded.push({
          ...row,
          series_id: row.id,
          occurrence_id: `${row.id}:${occurrence.toISOString()}`,
          starts_at: occurrence.toISOString(),
          ends_at: occurrenceEnd.toISOString(),
        });
      }
      occurrence = advanceOccurrence(occurrence, frequency, interval);
      count += 1;
    }
  }
  return expanded;
}

async function scheduleCalendarReminder(event) {
  await db().query("delete from public.automation_jobs where entity_type = 'calendar_event' and entity_id = $1 and status in ('PENDING','RETRYING')", [event.id]);
  if (event.reminder_minutes === null || event.reminder_minutes === undefined || !event.starts_at) return;
  const scheduledFor = new Date(new Date(event.starts_at).getTime() - (Number(event.reminder_minutes) * 60000));
  await db().query(`
    insert into public.automation_jobs (job_type, entity_type, entity_id, payload, scheduled_for, max_attempts, idempotency_key)
    values ('CALENDAR_REMINDER', 'calendar_event', $1, $2::jsonb, $3, 3, $4)
    on conflict (idempotency_key) do update
      set payload = excluded.payload, scheduled_for = excluded.scheduled_for, status = 'PENDING',
          attempt_count = 0, last_error = null, updated_at = now()
  `, [event.id, JSON.stringify({ eventId: event.id }), scheduledFor, `calendar-reminder:${event.id}:${new Date(event.starts_at).toISOString()}`]);
}

export async function profileForLegacyUser(legacyUserId) {
  const { rows } = await db().query('select id, role_id, department, status from public.profiles where id::text = $1 or legacy_user_id = $1 limit 1', [String(legacyUserId)]);
  if (!rows[0]) throw failure('PROFILE_NOT_MIGRATED', 'Your application profile has not been migrated to PostgreSQL.', 503);
  return rows[0];
}

function calendarScope(user, profile) {
  if (user.role === 'super_admin') return { clause: 'true', values: [] };
  if (['studio_admin', 'account_manager_admin', 'manager'].includes(user.role)) return { clause: '(department = $2 and (assigned_to = $1 or created_by = $1 or visibility in (\'TEAM\', \'ORGANIZATION\')))', values: [profile.id, profile.department] };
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
  const search = String(query.q || '').trim();
  const searchParameter = values.length + 1;
  if (search) values.push(`%${search}%`);
  const { rows } = await db().query(
    `select * from public.calendar_events
     where ((starts_at < $${toParameter}
       and coalesce(ends_at, starts_at) >= $${fromParameter})
       or recurrence_rule is not null)
       and ${scope.clause}
       ${search ? `and (title ilike $${searchParameter} or description ilike $${searchParameter} or location ilike $${searchParameter})` : ''}
     order by starts_at asc
     limit 500`,
    values
  );
  return expandRecurringEvents(rows, from, to);
}

export async function createCalendarEvent(user, input) {
  const profile = await profileForLegacyUser(user.id);
  const { title, startsAt, endsAt, eventType, recurrenceRule, reminderMinutes } = calendarInput(input);
  const assignedTo = input.assignedTo || profile.id;
  if (assignedTo !== profile.id && !['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role)) throw failure('PERMISSION_DENIED', 'You cannot assign calendar events to another user.', 403);
  const assignee = await profileForLegacyUser(assignedTo);
  if (user.role !== 'super_admin' && assignee.department !== profile.department) throw failure('PERMISSION_DENIED', 'You can only assign calendar events within your department.', 403);
  const { rows } = await db().query(`insert into public.calendar_events (title,description,event_type,starts_at,ends_at,all_day,created_by,assigned_to,department,related_client_id,related_event_id,related_task_id,visibility,reminder_at,location,color,recurrence_rule,recurrence_timezone,reminder_minutes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19) returning *`, [title, input.description || null, eventType, startsAt.toISOString(), endsAt?.toISOString() || null, Boolean(input.allDay), profile.id, assignee.id, assignee.department || profile.department, input.relatedClientId || null, input.relatedEventId || null, input.relatedTaskId || null, input.visibility || 'PRIVATE', input.reminderAt || null, input.location || null, input.color || null, recurrenceRule ? JSON.stringify(recurrenceRule) : null, input.timezone || null, reminderMinutes]);
  await scheduleCalendarReminder(rows[0]);
  return rows[0];
}

export async function listTodos(user, query = {}) {
  const profile = await profileForLegacyUser(user.id); const page = Math.max(1, Number(query.page) || 1); const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 30));
  const elevated = ['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role); const values = user.role === 'super_admin' ? [] : elevated ? [profile.department] : [profile.id];
  const where = user.role === 'super_admin' ? 'true' : elevated ? 'department = $1' : '(owner_id = $1 or assigned_to = $1)';
  const { rows } = await db().query(`select *, count(*) over() as total_count from public.todos where ${where} order by completed_at nulls first, due_at nulls last, created_at desc limit ${pageSize} offset ${(page - 1) * pageSize}`, values);
  return { items: rows, page, pageSize, total: Number(rows[0]?.total_count || 0) };
}

export async function createTodo(user, input) {
  const profile = await profileForLegacyUser(user.id); const title = String(input.title || '').trim(); if (!title) throw failure('INVALID_TODO', 'Todo title is required.');
  const assignedTo = input.assignedTo || profile.id;
  if (assignedTo !== profile.id && !['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role)) throw failure('PERMISSION_DENIED', 'You cannot assign todos to another user.', 403);
  const assignee = await profileForLegacyUser(assignedTo);
  if (user.role !== 'super_admin' && assignee.department !== profile.department) throw failure('PERMISSION_DENIED', 'You can only assign todos within your department.', 403);
  const { rows } = await db().query(`insert into public.todos (title,description,owner_id,assigned_by,assigned_to,department,status,priority,due_at,related_client_id,related_event_id,related_task_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *`, [title, input.description || null, profile.id, profile.id, assignee.id, assignee.department || profile.department, input.status || 'PENDING', input.priority || 'MEDIUM', input.dueAt || null, input.relatedClientId || null, input.relatedEventId || null, input.relatedTaskId || null]);
  return rows[0];
}

async function ownedTodo(user, id) {
  if (!isUuid(id)) throw failure('TODO_NOT_FOUND', 'Todo not found.', 404);
  const profile = await profileForLegacyUser(user.id); const { rows } = await db().query('select * from public.todos where id = $1', [id]); const todo = rows[0];
  if (!todo) throw failure('TODO_NOT_FOUND', 'Todo not found.', 404);
  if (['studio_admin', 'account_manager_admin', 'manager'].includes(user.role) && todo.department !== profile.department) throw failure('PERMISSION_DENIED', 'You cannot access another department\'s todo.', 403);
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
  if (!isUuid(id)) throw failure('CALENDAR_EVENT_NOT_FOUND', 'Calendar event not found.', 404);
  const profile = await profileForLegacyUser(user.id); const { rows } = await db().query('select * from public.calendar_events where id = $1', [id]); const event = rows[0];
  if (!event) throw failure('CALENDAR_EVENT_NOT_FOUND', 'Calendar event not found.', 404);
  if (['studio_admin', 'account_manager_admin', 'manager'].includes(user.role) && event.department !== profile.department) throw failure('PERMISSION_DENIED', 'You cannot access another department\'s calendar event.', 403);
  if (!['super_admin', 'studio_admin', 'account_manager_admin', 'manager'].includes(user.role) && event.created_by !== profile.id && event.assigned_to !== profile.id) throw failure('PERMISSION_DENIED', 'You cannot access this calendar event.', 403);
  return event;
}

export async function updateCalendarEvent(user, id, input) {
  await ownedCalendarEvent(user, id);
  const { title, startsAt, endsAt, eventType, recurrenceRule, reminderMinutes } = calendarInput(input, { partial: true });
  const completed = typeof input.completed === 'boolean' ? input.completed : null;
  const { rows } = await db().query(`update public.calendar_events set
    title = coalesce($2,title), description = case when $3 then $4 else description end,
    starts_at = coalesce($5,starts_at), ends_at = case when $6 then $7 else ends_at end,
    all_day = coalesce($8,all_day), event_type = coalesce($9,event_type),
    completed_at = case when $10 = true then coalesce(completed_at, now()) when $10 = false then null else completed_at end,
    location = case when $11 then $12 else location end, color = case when $13 then $14 else color end,
    recurrence_rule = case when $15 then $16::jsonb else recurrence_rule end,
    recurrence_timezone = case when $17 then $18 else recurrence_timezone end,
    reminder_minutes = case when $19 then $20 else reminder_minutes end,
    updated_at = now() where id = $1 returning *`,
  [id, title || null, input.description !== undefined, input.description ?? null, startsAt?.toISOString() || null, input.endsAt !== undefined, endsAt?.toISOString() || null, typeof input.allDay === 'boolean' ? input.allDay : null, eventType || null, completed, input.location !== undefined, input.location ?? null, input.color !== undefined, input.color ?? null, input.recurrenceRule !== undefined, recurrenceRule ? JSON.stringify(recurrenceRule) : null, input.timezone !== undefined, input.timezone ?? null, input.reminderMinutes !== undefined, reminderMinutes]);
  await scheduleCalendarReminder(rows[0]);
  return rows[0];
}

export async function deleteCalendarEvent(user, id) {
  await ownedCalendarEvent(user, id);
  await db().query("delete from public.automation_jobs where entity_type = 'calendar_event' and entity_id = $1 and status in ('PENDING','RETRYING')", [id]);
  const { rows } = await db().query('delete from public.calendar_events where id = $1 returning id', [id]);
  return rows[0];
}
