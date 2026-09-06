import { getDatabasePool, withTransaction } from '../db/client.js';
import { listRows } from './dataStore.service.js';

const MANAGER_ROLES = new Set(['super_admin', 'manager', 'studio_admin']);
const STUDIO_ROLES = new Set(['studio', 'studio_admin']);
const ACCOUNT_ROLES = new Set(['account_manager', 'account_manager_admin']);
const OPEN_STATUSES = new Set(['pending', 'assigned', 'open']);
const REVIEW_STATUSES = new Set(['SUBMITTED']);
const TERMINAL_STATUSES = new Set(['DONE', 'CANCELLED']);

function workflowError(message, status = 400, code = 'WORKFLOW_ERROR') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  error.expose = true;
  return error;
}

function database() {
  const pool = getDatabasePool();
  if (!pool) {
    throw workflowError(
      'PostgreSQL persistence is required for the production task workflow.',
      503,
      'PRODUCTION_WORKFLOW_DATABASE_UNAVAILABLE'
    );
  }
  return pool;
}

function productionTransaction(work) {
  database();
  return withTransaction(work);
}

function normalizeTaskStatus(status, fallback = 'PENDING') {
  const value = String(status || fallback).trim().toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
  const aliases = {
    OPEN: 'ASSIGNED',
    ASSIGNED: 'ASSIGNED',
    PENDING: 'PENDING',
    IN_PROGRESS: 'IN_PROGRESS',
    READY_FOR_REVIEW: 'SUBMITTED',
    SUBMITTED: 'SUBMITTED',
    CHANGES_REQUESTED: 'WAITING_FOR_INFO',
    COMPLETED: 'DONE',
    DONE: 'DONE',
    CANCELLED: 'CANCELLED',
    WAITING_FOR_INFO: 'WAITING_FOR_INFO',
    READY_FOR_DELIVERY: 'READY_FOR_DELIVERY'
  };
  return aliases[value] || fallback;
}

const TASK_TYPES = ['PHOTO_EDITING', 'GRAPHIC_DESIGN', 'PROPOSAL_DESIGN', 'PHOTO_UPDATE', 'STUDIO_REQUEST', 'MEDIA_ORGANIZATION', 'OTHER'];

function normalizeTaskType(taskType, fallback = 'OTHER') {
  const value = String(taskType || fallback).trim().toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
  return TASK_TYPES.includes(value) ? value : fallback;
}

function normalizeTaskPriority(priority, fallback = 'MEDIUM') {
  const value = String(priority || fallback).trim().toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
  return ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(value) ? value : fallback;
}

function uiStatus(status) {
  const value = String(status || '').toUpperCase();
  if (value === 'PENDING' || value === 'ASSIGNED') return 'assigned';
  if (value === 'IN_PROGRESS') return 'in_progress';
  if (value === 'SUBMITTED') return 'ready_for_review';
  if (value === 'DONE') return 'completed';
  if (value === 'WAITING_FOR_INFO') return 'changes_requested';
  if (value === 'READY_FOR_DELIVERY') return 'ready_for_delivery';
  if (value === 'CANCELLED') return 'cancelled';
  return String(status || '').toLowerCase();
}

function uiPriority(priority) {
  return String(priority || 'MEDIUM').toLowerCase();
}

function isElevated(actor) {
  return MANAGER_ROLES.has(actor?.role);
}

function actorProfileId(actor) {
  return actor?.profileId || actor?.id;
}

function hasStoredDeliveryFile(taskId) {
  return listRows('studio_media_files').data.some((file) => (
    String(file.taskId) === String(taskId)
    && Boolean(String(file.fileName || '').trim())
    && Boolean(file.oneDriveItemId)
  ));
}

function canAccessTask(row, actor) {
  if (!row || !actor) return false;
  if (isElevated(actor)) return true;
  const actorId = String(actorProfileId(actor));
  return [
    row.assigned_to,
    row.assigned_by,
    row.created_by_user_id,
    row.account_manager_id,
    row.studio_admin_id
  ].filter(Boolean).some((value) => String(value) === actorId);
}

function requireTaskAccess(row, actor) {
  if (!canAccessTask(row, actor)) {
    throw workflowError('You do not have permission to access this task.', 403, 'TASK_ACCESS_DENIED');
  }
}

function requireTaskTransition(existing, nextStatus, actor) {
  const current = normalizeTaskStatus(existing.status, existing.status);
  const next = normalizeTaskStatus(nextStatus, current);
  const isAssignedEmployee = String(existing.assigned_to || '') === String(actorProfileId(actor));
  const elevated = isElevated(actor);

  if (current === next) return next;
  if (TERMINAL_STATUSES.has(current) && !elevated) {
    throw workflowError('Only Studio Admin can reopen or change completed/cancelled tasks.', 403, 'TASK_TRANSITION_DENIED');
  }

  const employeeTransitions = {
    PENDING: new Set(['ASSIGNED', 'IN_PROGRESS']),
    ASSIGNED: new Set(['IN_PROGRESS']),
    IN_PROGRESS: new Set(['SUBMITTED', 'ASSIGNED']),
    WAITING_FOR_INFO: new Set(['IN_PROGRESS', 'SUBMITTED']),
    SUBMITTED: new Set(['IN_PROGRESS'])
  };

  const adminTransitions = {
    PENDING: new Set(['ASSIGNED', 'IN_PROGRESS', 'CANCELLED']),
    ASSIGNED: new Set(['IN_PROGRESS', 'WAITING_FOR_INFO', 'CANCELLED']),
    IN_PROGRESS: new Set(['SUBMITTED', 'WAITING_FOR_INFO', 'DONE', 'CANCELLED']),
    SUBMITTED: new Set(['WAITING_FOR_INFO', 'READY_FOR_DELIVERY', 'DONE', 'IN_PROGRESS', 'CANCELLED']),
    WAITING_FOR_INFO: new Set(['IN_PROGRESS', 'SUBMITTED', 'DONE', 'CANCELLED']),
    READY_FOR_DELIVERY: new Set(['DONE', 'IN_PROGRESS', 'WAITING_FOR_INFO', 'CANCELLED']),
    DONE: new Set(['IN_PROGRESS', 'WAITING_FOR_INFO']),
    CANCELLED: new Set(['ASSIGNED'])
  };

  const allowed = elevated ? adminTransitions[current] : employeeTransitions[current];
  if (!allowed?.has(next) || (!elevated && !isAssignedEmployee)) {
    throw workflowError('This task status transition is not allowed for your role.', 403, 'TASK_TRANSITION_DENIED');
  }

  if (!elevated && REVIEW_STATUSES.has(current) && next === 'DONE') {
    throw workflowError('Studio Employee cannot approve their own submitted work.', 403, 'TASK_APPROVAL_DENIED');
  }

  return next;
}

function requireStudioAssignee(profile) {
  if (!profile) throw workflowError('Selected employee was not found.', 404, 'ASSIGNEE_NOT_FOUND');
  if (profile.status !== 'ACTIVE') {
    throw workflowError('Selected employee is not active and cannot receive tasks.', 409, 'ASSIGNEE_INACTIVE');
  }
  if (!STUDIO_ROLES.has(profile.role)) {
    throw workflowError('Manager production task assignment is currently enabled only for Studio users.', 409, 'ASSIGNEE_NOT_STUDIO');
  }
}

function toTaskDto(row) {
  if (!row) return null;
  const status = uiStatus(row.status);
  const dueDate = row.due_at ? new Date(row.due_at).toISOString() : '';
  return {
    id: row.id,
    taskNumber: row.task_number || `TSK-${new Date(row.created_at || Date.now()).getFullYear()}-${String(row.id).slice(0, 8).toUpperCase()}`,
    eventId: row.event_id,
    title: row.title,
    description: row.description || '',
    department: row.assignee_department || 'studio',
    assigneeRole: row.assignee_role || '',
    assigneeUserId: row.assigned_to,
    assignedTo: row.assigned_to,
    accountManagerId: row.account_manager_id || row.assigned_by,
    studioAdminId: row.studio_admin_id || row.assigned_by,
    createdByUserId: row.created_by_user_id || row.assigned_by,
    assignedEmployee: row.assignee_name || row.assignee_email || '',
    assignedEmployeeName: row.assignee_name || '',
    assignedEmployeeEmail: row.assignee_email || '',
    assignedByName: row.assigner_name || '',
    accountManagerName: row.account_manager_name || row.assigner_name || '',
    studioAdminName: row.studio_admin_name || '',
    status,
    taskType: row.task_type || 'OTHER',
    sourceRequestId: row.source_request_id || null,
    priority: uiPriority(row.priority),
    dueDate,
    deadline: dueDate,
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    progressPercentage: row.progress_percentage ?? (status === 'completed' ? 100 : status === 'ready_for_delivery' ? 95 : status === 'ready_for_review' ? 90 : status === 'in_progress' ? 50 : 0),
    unreadMessageCount: Number(row.unread_message_count || 0),
    messageCount: Number(row.message_count || 0),
    attachmentCount: Number(row.attachment_count || 0),
    trackedSeconds: 0,
    isTimerRunning: status === 'in_progress',
    timerStartedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    eventName: row.event_name || '',
    clientName: row.client_name || '',
    location: row.event_location || '',
    eventDate: row.event_date ? String(row.event_date) : null,
    requiredOutputType: 'task',
    brief: row.description || '',
    instructions: row.instructions || '',
    oneDriveFolderId: row.onedrive_folder_id || '',
    oneDriveFolderUrl: row.onedrive_folder_url || '',
    notes: '',
    referenceFiles: [],
    versions: [],
    currentVersionLabel: 'No versions yet',
    mediaFiles: [],
    activityLogs: [],
    checklist: Array.isArray(row.checklist) ? row.checklist : []
  };
}

function taskSelect(whereClause = 'true') {
  return `
    select
      t.*,
      assignee.email as assignee_email,
      assignee.department as assignee_department,
      assignee_role.key as assignee_role,
      concat_ws(' ', assignee.first_name, assignee.last_name) as assignee_name,
      assigner.email as assigner_email,
      concat_ws(' ', assigner.first_name, assigner.last_name) as assigner_name,
      concat_ws(' ', account_manager.first_name, account_manager.last_name) as account_manager_name,
      concat_ws(' ', studio_admin.first_name, studio_admin.last_name) as studio_admin_name,
      e.name as event_name,
      e.location as event_location,
      e.event_date as event_date,
      c.name as client_name,
      (select count(*) from public.task_messages message_count where message_count.task_id = t.id and message_count.deleted_at is null) as message_count,
      (select count(*) from public.task_attachments attachment_count where attachment_count.task_id = t.id) as attachment_count
    from public.tasks t
    left join public.profiles assignee on assignee.id = t.assigned_to
    left join public.roles assignee_role on assignee_role.id = assignee.role_id
    left join public.profiles assigner on assigner.id = t.assigned_by
    left join public.profiles account_manager on account_manager.id = t.account_manager_id
    left join public.profiles studio_admin on studio_admin.id = t.studio_admin_id
    left join public.events e on e.id = t.event_id
    left join public.clients c on c.id = e.client_id
    where ${whereClause}
  `;
}

// public.tasks.event_id is null for tasks whose source event lives only in the
// generic-collection store (see eventForeignKeyOrNull above). source_event_id
// preserves that original reference so the event's name/location/date can still
// be resolved here at read time, instead of the task showing blank event info.
function withFallbackEventData(rows) {
  return rows.map((row) => {
    if (row.event_id || !row.source_event_id) return row;
    const event = listRows('events', { filters: [{ column: 'id', value: row.source_event_id }], single: true }).data;
    if (!event) return row;
    return {
      ...row,
      event_name: row.event_name || event.name || event.eventName || '',
      event_location: row.event_location || event.location || '',
      event_date: row.event_date || event.date || event.eventDate || null,
      client_name: row.client_name || event.clientName || ''
    };
  });
}

async function addTaskChecklists(client, rows) {
  if (!rows.length) return rows;

  const availability = await client.query(
    `select to_regclass('public.task_checklist_items') is not null as available`
  );
  if (!availability.rows[0]?.available) {
    return rows.map((row) => ({ ...row, checklist: [] }));
  }

  const taskIds = rows.map((row) => row.id);
  const result = await client.query(`
    select
      checklist_item.task_id,
      checklist_item.id,
      checklist_item.label,
      checklist_item.position,
      checklist_item.is_completed,
      checklist_item.completed_by,
      checklist_item.completed_at
    from public.task_checklist_items checklist_item
    where checklist_item.task_id = any($1::uuid[])
    order by checklist_item.task_id, checklist_item.position, checklist_item.created_at
  `, [taskIds]);

  const checklists = new Map();
  for (const item of result.rows) {
    const taskId = String(item.task_id);
    const checklist = checklists.get(taskId) || [];
    checklist.push({
      id: item.id,
      label: item.label,
      position: item.position,
      isCompleted: item.is_completed,
      completedByUserId: item.completed_by,
      completedAt: item.completed_at
    });
    checklists.set(taskId, checklist);
  }

  return rows.map((row) => ({
    ...row,
    checklist: checklists.get(String(row.id)) || []
  }));
}

async function addUnreadCounts(client, rows, actor) {
  if (!rows.length) return rows;
  const taskIds = rows.map((row) => row.id);
  const result = await client.query(`
    select message.task_id, count(*)::int as unread_count
    from public.task_messages message
    left join public.task_message_reads read_state
      on read_state.task_id = message.task_id and read_state.user_id = $2
    where message.task_id = any($1::uuid[])
      and message.deleted_at is null
      and message.sender_id <> $2
      and message.created_at > coalesce(read_state.read_at, 'epoch'::timestamptz)
    group by message.task_id
  `, [taskIds, actorProfileId(actor)]);
  const counts = new Map(result.rows.map((row) => [String(row.task_id), Number(row.unread_count || 0)]));
  return rows.map((row) => ({ ...row, unread_message_count: counts.get(String(row.id)) || 0 }));
}

export async function listProductionTasks(actor, scope = 'assigned') {
  const values = [];
  let where = 'true';
  if (scope !== 'all' || !isElevated(actor)) {
    values.push(actorProfileId(actor));
    where = '(t.assigned_to = $1 or t.assigned_by = $1 or t.account_manager_id = $1 or t.studio_admin_id = $1)';
  }
  const client = database();
  const { rows } = await client.query(`${taskSelect(where)} order by t.updated_at desc, t.created_at desc`, values);
  const rowsWithChecklists = await addTaskChecklists(client, rows);
  return (await addUnreadCounts(client, rowsWithChecklists, actor)).map(toTaskDto);
}

export async function listProductionTasksByRequest(requestId) {
  if (!requestId) return [];
  const pool = getDatabasePool();
  if (!pool) return [];
  const client = database();
  const { rows } = await client.query(`${taskSelect('t.source_request_id = $1')} order by t.created_at asc`, [String(requestId)]);
  const rowsWithChecklists = await addTaskChecklists(client, rows);
  return rowsWithChecklists.map(toTaskDto);
}

export async function getProductionTask(taskId, actor) {
  const client = database();
  const { rows } = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
  const task = rows[0];
  if (!task) throw workflowError('Task not found.', 404, 'TASK_NOT_FOUND');
  requireTaskAccess(task, actor);
  const [enrichedTask] = withFallbackEventData([task]);
  const tasksWithChecklists = await addTaskChecklists(client, [enrichedTask]);
  return toTaskDto((await addUnreadCounts(client, tasksWithChecklists, actor))[0]);
}

// Lightweight, access-check-free read used by callers (studioSubmission.service.js,
// studioAdmin.service.js) that already enforce their own authorization and don't need
// checklist/unread-count enrichment.
export async function findProductionTaskById(taskId) {
  const client = database();
  const { rows } = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
  if (!rows[0]) return null;
  return toTaskDto(withFallbackEventData(rows)[0]);
}

export async function listProductionStudioEmployees() {
  const { rows } = await database().query(`
    select
      p.id,
      p.email,
      p.first_name,
      p.last_name,
      p.department,
      p.status,
      r.key as role,
      count(t.id) filter (where t.status in ('PENDING', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_INFO', 'SUBMITTED'))::int as active_task_count
    from public.profiles p
    join public.roles r on r.id = p.role_id
    left join public.tasks t on t.assigned_to = p.id
    where r.key in ('studio', 'studio_admin') and p.status = 'ACTIVE'
    group by p.id, r.key
    order by p.first_name, p.last_name, p.email
  `);
  return rows.map((row) => ({
    id: row.id,
    email: row.email,
    name: [row.first_name, row.last_name].filter(Boolean).join(' ') || row.email,
    firstName: row.first_name,
    lastName: row.last_name,
    department: row.department || 'studio',
    role: row.role,
    status: String(row.status || '').toLowerCase(),
    activeTaskCount: row.active_task_count
  }));
}

const URGENCY_RANK_SQL = `
  case
    when t.due_at is not null and t.due_at < now() and t.status not in ('DONE', 'CANCELLED') then 0
    when t.due_at is not null and t.due_at::date = current_date and t.status not in ('DONE', 'CANCELLED') then 1
    when t.status = 'WAITING_FOR_INFO' then 2
    when t.priority = 'URGENT' then 3
    when t.priority = 'HIGH' then 4
    else 5
  end
`;

export async function listStudioPriorityTasks({ assignedTo = null, limit = 12 } = {}) {
  const client = database();
  const conditions = [`t.status not in ('DONE', 'CANCELLED')`];
  const values = [];
  if (assignedTo) {
    values.push(assignedTo);
    conditions.push(`t.assigned_to = $${values.length}`);
  } else {
    conditions.push('t.assigned_to is not null');
  }
  values.push(limit);
  const { rows } = await client.query(`
    ${taskSelect(conditions.join(' and '))}
    order by (${URGENCY_RANK_SQL}), t.due_at asc nulls last, t.updated_at desc
    limit $${values.length}
  `, values);
  const withChecklists = await addTaskChecklists(client, rows);
  return withChecklists.map(toTaskDto);
}

export async function getStudioCurrentTask(employeeId) {
  const client = database();
  const { rows } = await client.query(`
    ${taskSelect(`t.assigned_to = $1 and t.status = 'IN_PROGRESS'`)}
    order by t.started_at desc nulls last, t.updated_at desc
    limit 1
  `, [employeeId]);
  if (!rows[0]) return null;
  const withChecklist = await addTaskChecklists(client, rows);
  return toTaskDto(withChecklist[0]);
}

export async function listStudioChangesRequested({ assignedTo = null, limit = 10 } = {}) {
  const client = database();
  const conditions = [`t.status = 'WAITING_FOR_INFO'`];
  const values = [];
  if (assignedTo) {
    values.push(assignedTo);
    conditions.push(`t.assigned_to = $${values.length}`);
  }
  values.push(limit);
  const { rows } = await client.query(`
    ${taskSelect(conditions.join(' and '))}
    order by t.updated_at desc
    limit $${values.length}
  `, values);
  if (!rows.length) return [];

  const ids = rows.map((row) => row.id);
  const { rows: notes } = await client.query(`
    select distinct on (m.task_id)
      m.task_id, m.message, m.created_at,
      concat_ws(' ', sender.first_name, sender.last_name) as sender_name
    from public.task_messages m
    left join public.profiles sender on sender.id = m.sender_id
    where m.task_id = any($1::uuid[]) and m.deleted_at is null and m.message_type <> 'SYSTEM'
    order by m.task_id, m.created_at desc
  `, [ids]);
  const notesByTask = new Map(notes.map((note) => [String(note.task_id), note]));

  return rows.map((row) => {
    const note = notesByTask.get(String(row.id));
    return {
      task: toTaskDto(row),
      requestedBy: note?.sender_name || row.studio_admin_name || row.account_manager_name || '',
      note: note?.message || '',
      requestedAt: note?.created_at
        ? new Date(note.created_at).toISOString()
        : (row.updated_at ? new Date(row.updated_at).toISOString() : null)
    };
  });
}

// Workload capacity is a heuristic, not a stored value: there is no real "availability" field
// on profiles for Studio staff, so status is derived from how many active tasks someone is
// carrying against an assumed full-load capacity.
const WORKLOAD_CAPACITY = 8;

export async function getStudioTeamWorkload({ capacity = WORKLOAD_CAPACITY } = {}) {
  const { rows } = await database().query(`
    select
      p.id, p.email, p.first_name, p.last_name, p.status, r.key as role,
      count(t.id) filter (where t.status not in ('DONE', 'CANCELLED'))::int as active,
      count(t.id) filter (where t.due_at is not null and t.due_at::date = current_date and t.status not in ('DONE', 'CANCELLED'))::int as due_today,
      count(t.id) filter (where t.due_at is not null and t.due_at < now() and t.status not in ('DONE', 'CANCELLED'))::int as overdue,
      count(t.id) filter (where t.status = 'DONE' and t.completed_at >= date_trunc('week', now()))::int as completed_this_week
    from public.profiles p
    join public.roles r on r.id = p.role_id
    left join public.tasks t on t.assigned_to = p.id
    where r.key in ('studio', 'studio_admin')
    group by p.id, r.key
    order by p.first_name, p.last_name, p.email
  `);
  return rows.map((row) => {
    const active = row.active;
    const workloadPercent = Math.min(100, Math.round((active / capacity) * 100));
    let availability = 'available';
    if (row.status !== 'ACTIVE') availability = 'offline';
    else if (workloadPercent >= 100) availability = 'overloaded';
    else if (workloadPercent >= 60) availability = 'busy';
    return {
      id: row.id,
      name: [row.first_name, row.last_name].filter(Boolean).join(' ') || row.email,
      email: row.email,
      role: row.role,
      active,
      dueToday: row.due_today,
      overdue: row.overdue,
      completedThisWeek: row.completed_this_week,
      workloadPercent,
      availability
    };
  });
}

export async function getStudioTaskAggregates({ assignedTo = null } = {}) {
  const client = database();
  const scopeFilter = assignedTo ? 'and t.assigned_to = $1' : '';
  const scopeValues = assignedTo ? [assignedTo] : [];

  const [summaryResult, pipelineResult, seriesResult, statusResult, typeResult, completionResult] = await Promise.all([
    client.query(`
      select
        count(*) filter (where t.status not in ('DONE', 'CANCELLED') and t.assigned_to is not null)::int as active,
        count(*) filter (where t.due_at is not null and t.due_at::date = current_date and t.status not in ('DONE', 'CANCELLED'))::int as due_today,
        count(*) filter (where t.due_at is not null and t.due_at < now() and t.status not in ('DONE', 'CANCELLED'))::int as overdue,
        count(*) filter (where t.status = 'SUBMITTED')::int as in_review,
        count(*) filter (where t.status = 'WAITING_FOR_INFO')::int as changes_requested,
        count(*) filter (where t.status = 'READY_FOR_DELIVERY')::int as ready_for_delivery,
        count(*) filter (where t.status = 'DONE' and t.completed_at >= date_trunc('week', now()))::int as completed_this_week,
        count(*) filter (where t.status = 'DONE' and t.completed_at >= date_trunc('week', now()) - interval '7 days' and t.completed_at < date_trunc('week', now()))::int as completed_last_week,
        count(distinct t.event_id) filter (where t.status not in ('DONE', 'CANCELLED') and t.event_id is not null)::int as active_events
      from public.tasks t
      where true ${scopeFilter}
    `, scopeValues),
    client.query(`
      select
        count(*) filter (where t.status = 'PENDING' and t.assigned_to is null)::int as incoming,
        count(*) filter (where (t.status = 'PENDING' and t.assigned_to is not null) or t.status = 'ASSIGNED')::int as assigned,
        count(*) filter (where t.status = 'IN_PROGRESS')::int as in_progress,
        count(*) filter (where t.status = 'SUBMITTED')::int as review,
        count(*) filter (where t.status = 'WAITING_FOR_INFO')::int as changes_requested,
        count(*) filter (where t.status = 'READY_FOR_DELIVERY')::int as ready_for_delivery,
        count(*) filter (where t.status = 'DONE' and t.completed_at::date = current_date)::int as completed_today
      from public.tasks t
      where true ${scopeFilter}
    `, scopeValues),
    client.query(`
      select to_char(date_trunc('day', t.completed_at), 'YYYY-MM-DD') as day, count(*)::int as completed
      from public.tasks t
      where t.status = 'DONE' and t.completed_at >= current_date - interval '13 days' ${scopeFilter}
      group by 1
      order by 1
    `, scopeValues),
    client.query(`
      select t.status, count(*)::int as total
      from public.tasks t
      where t.assigned_to is not null ${scopeFilter}
      group by t.status
    `, scopeValues),
    client.query(`
      select t.task_type, count(*)::int as total
      from public.tasks t
      where t.assigned_to is not null ${scopeFilter}
      group by t.task_type
      order by total desc
    `, scopeValues),
    client.query(`
      select
        avg(extract(epoch from (t.completed_at - t.started_at))) filter (where t.completed_at >= date_trunc('week', now())) as this_week_seconds,
        avg(extract(epoch from (t.completed_at - t.started_at))) filter (where t.completed_at >= date_trunc('week', now()) - interval '7 days' and t.completed_at < date_trunc('week', now())) as last_week_seconds
      from public.tasks t
      where t.status = 'DONE' and t.started_at is not null and t.completed_at is not null ${scopeFilter}
    `, scopeValues)
  ]);

  const summary = summaryResult.rows[0];
  const pipeline = pipelineResult.rows[0];
  const statusCounts = { in_progress: 0, ready_for_review: 0, changes_requested: 0, ready_for_delivery: 0, completed: 0 };
  for (const row of statusResult.rows) {
    statusCounts[uiStatus(row.status)] = (statusCounts[uiStatus(row.status)] || 0) + row.total;
  }
  const completion = completionResult.rows[0];

  return {
    summary: {
      activeTasks: summary.active,
      dueToday: summary.due_today,
      overdue: summary.overdue,
      inReview: summary.in_review,
      changesRequested: summary.changes_requested,
      readyForDelivery: summary.ready_for_delivery,
      completedThisWeek: summary.completed_this_week,
      completedLastWeek: summary.completed_last_week,
      activeEvents: summary.active_events
    },
    pipeline: {
      incoming: pipeline.incoming,
      assigned: pipeline.assigned,
      inProgress: pipeline.in_progress,
      review: pipeline.review,
      changesRequested: pipeline.changes_requested,
      readyForDelivery: pipeline.ready_for_delivery,
      completedToday: pipeline.completed_today
    },
    performance: {
      completedPerDay: seriesResult.rows.map((row) => ({ date: row.day, completed: row.completed })),
      statusDistribution: statusCounts,
      workByType: typeResult.rows.map((row) => ({ type: row.task_type, total: row.total })),
      averageCompletionHours: {
        thisWeek: completion.this_week_seconds ? Math.round((completion.this_week_seconds / 3600) * 10) / 10 : null,
        lastWeek: completion.last_week_seconds ? Math.round((completion.last_week_seconds / 3600) * 10) / 10 : null
      }
    }
  };
}

export async function getProductionDashboard(actor, portal) {
  const tasks = await listProductionTasks(actor, portal === 'manager' ? 'all' : 'assigned');
  const open = tasks.filter((task) => OPEN_STATUSES.has(task.status)).length;
  return {
    user: actor,
    portal,
    cards: [
      { label: 'Open tasks', value: String(open), note: 'Tasks waiting for action' },
      { label: 'In progress', value: String(tasks.filter((task) => task.status === 'in_progress').length), note: 'Tasks currently being worked' },
      { label: 'Submitted', value: String(tasks.filter((task) => task.status === 'ready_for_review').length), note: 'Tasks waiting for manager review' },
      { label: 'Completed', value: String(tasks.filter((task) => task.status === 'completed').length), note: 'Finished tasks' }
    ],
    taskSummary: {
      total: tasks.length,
      open,
      inProgress: tasks.filter((task) => task.status === 'in_progress').length,
      completed: tasks.filter((task) => task.status === 'completed').length
    },
    activeTasks: tasks.filter((task) => task.status !== 'completed').slice(0, 8),
    recentTasks: tasks.slice(0, 8),
    unreadNotifications: portal === 'studio' ? (await listProductionNotifications(actor)).filter((item) => !item.readAt).length : 0
  };
}

async function findProfile(client, profileId) {
  if (!profileId) return null;
  const { rows } = await client.query(`
    select p.id, p.email, p.first_name, p.last_name, p.department, p.status, r.key as role
    from public.profiles p
    left join public.roles r on r.id = p.role_id
    where p.id = $1
    limit 1
  `, [profileId]);
  return rows[0] || null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// public.tasks.event_id is a real UUID foreign key into public.events, but
// callers such as createStudioRequestTask() (see studioRequestWorkspace.service.js)
// pass through an event id sourced from studio_requests, which - like the
// source_request_id this table already stores as soft text, see
// 202608090003_task_request_link.sql - lives in the generic-collection/JSON-shim
// tier and is not guaranteed to be a public.events UUID. Inserting a non-UUID
// value here does not silently corrupt data; it throws a raw Postgres
// "invalid input syntax for type uuid" error before any row is written. Fail
// soft (event_id null, matching the FK's own on-delete-set-null nullability)
// instead, mirroring normalizePhotographerWorkflowIds()'s same-shaped guard in
// oneDriveMediaIngestion.service.js.
function eventForeignKeyOrNull(value) {
  const candidate = String(value || '').trim();
  return UUID_PATTERN.test(candidate) ? candidate : null;
}

export async function createProductionTask(payload, actor) {
  const assigneeId = payload.assigneeUserId || payload.assignedTo;
  if (!assigneeId) throw workflowError('Please choose an employee for this task.', 400, 'ASSIGNEE_REQUIRED');

  return productionTransaction(async (client) => {
    const assignee = await findProfile(client, assigneeId);
    requireStudioAssignee(assignee);

    const title = String(payload.title || 'New task').trim();
    if (!title) throw workflowError('Task title is required.', 400, 'TASK_TITLE_REQUIRED');

    // Studio review/delivery (categories, OneDrive folder provisioning, work
    // submissions) is keyed off the task's event name/date/location, so a
    // Studio task can't be assigned without a valid linked event -
    // otherwise it reaches "ready for review" with nowhere for the
    // employee to submit files and nothing for Studio Admin to review.
    const eventId = eventForeignKeyOrNull(payload.eventId);
    if (!eventId) throw workflowError('Select a client event for this task before assigning it to Studio.', 400, 'TASK_EVENT_REQUIRED');
    const eventResult = await client.query('select id, name, location from public.events where id = $1', [eventId]);
    const event = eventResult.rows[0];
    if (!event) throw workflowError('The selected event was not found.', 404, 'TASK_EVENT_NOT_FOUND');
    if (!event.name || !event.location) throw workflowError('The selected event needs a name and location before this task can be assigned to Studio.', 400, 'TASK_EVENT_INVALID');

    const taskNumberResult = await client.query(`select nextval('public.task_number_seq')::int as value`);
    const taskNumber = `TSK-${new Date().getFullYear()}-${String(taskNumberResult.rows[0].value).padStart(5, '0')}`;

    const taskResult = await client.query(`
      insert into public.tasks (task_number, event_id, title, description, instructions, assigned_by, assigned_to, created_by_user_id, account_manager_id, studio_admin_id, status, priority, due_at, task_type, source_request_id, source_event_id)
      values ($1, $2, $3, $4, $5, $6, $7, $6, $8, $6, $9, $10, $11, $12, $13, $14)
      returning *
    `, [
      taskNumber,
      eventId,
      title,
      String(payload.description || payload.brief || '').trim() || null,
      String(payload.instructions || payload.notes || '').trim() || null,
      actorProfileId(actor),
      assignee.id,
      ACCOUNT_ROLES.has(actor?.role) ? actorProfileId(actor) : null,
      normalizeTaskStatus(payload.status, 'ASSIGNED'),
      normalizeTaskPriority(payload.priority),
      payload.dueAt || payload.dueDate || payload.deadline || null,
      normalizeTaskType(payload.taskType || payload.requestType),
      payload.sourceRequestId || null,
      eventId
    ]);

    const task = taskResult.rows[0];
    const checklist = Array.isArray(payload.checklist) ? payload.checklist : [];
    for (let index = 0; index < checklist.length; index += 1) {
      const label = String(checklist[index]?.label || checklist[index] || '').trim();
      if (!label) continue;
      await client.query(`
        insert into public.task_checklist_items (task_id, label, position)
        values ($1, $2, $3)
      `, [task.id, label, index]);
    }
    await client.query(`
      insert into public.notifications (user_id, type, title, message, entity_type, entity_id)
      values ($1, $2, $3, $4, $5, $6)
    `, [
      assignee.id,
      'TASK_ASSIGNED',
      'Task assigned',
      `You were assigned: ${task.title}`,
      'task',
      task.id
    ]);
    await client.query(`
      insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, new_values)
      values ($1, 'TASK_CREATED', 'task', $2, $3::jsonb)
    `, [actorProfileId(actor), task.id, JSON.stringify({ taskNumber, assignedTo: assignee.id, status: task.status })]);

    const { rows } = await client.query(`${taskSelect('t.id = $1')} limit 1`, [task.id]);
    return toTaskDto(rows[0]);
  });
}

export async function updateProductionTask(taskId, payload, actor, options = {}) {
  return productionTransaction(async (client) => {
    const existingResult = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
    const existing = existingResult.rows[0];
    if (!existing) throw workflowError('Task not found.', 404, 'TASK_NOT_FOUND');

    const assignedToActor = String(existing.assigned_to) === String(actorProfileId(actor));
    if (options.requireAssigned && !assignedToActor && !isElevated(actor)) {
      throw workflowError('You do not have permission to update this task.', 403, 'TASK_ACCESS_DENIED');
    }
    if (!options.requireAssigned && !isElevated(actor)) {
      throw workflowError('You do not have permission to update this task.', 403, 'TASK_ACCESS_DENIED');
    }

    const nextStatus = payload.status ? normalizeTaskStatus(payload.status, existing.status) : null;
    if (nextStatus) requireTaskTransition(existing, nextStatus, actor);
    if (nextStatus === 'SUBMITTED' && !hasStoredDeliveryFile(existing.id)) {
      throw workflowError(
        'Attach at least one completed file before submitting this task for review.',
        409,
        'TASK_SUBMISSION_FILES_REQUIRED'
      );
    }
    const nextPriority = payload.priority ? normalizeTaskPriority(payload.priority, existing.priority) : null;
    const nextDueAt = payload.dueAt ?? payload.dueDate ?? payload.deadline;
    let nextAssigneeId = payload.assigneeUserId || payload.assignedTo || null;
    if (nextAssigneeId && String(nextAssigneeId) !== String(existing.assigned_to)) {
      if (!isElevated(actor)) {
        throw workflowError('Only Studio Admin can reassign this task.', 403, 'TASK_REASSIGN_DENIED');
      }
      const assignee = await findProfile(client, nextAssigneeId);
      requireStudioAssignee(assignee);
      nextAssigneeId = assignee.id;
    } else {
      nextAssigneeId = null;
    }
    const nextProgress = payload.progressPercentage === undefined
      ? null
      : Math.min(100, Math.max(0, Number(payload.progressPercentage) || 0));
    const nextTaskType = (payload.taskType || payload.requestType) ? normalizeTaskType(payload.taskType || payload.requestType) : null;

    const { rows } = await client.query(`
      update public.tasks set
        title = coalesce($2, title),
        description = coalesce($3, description),
        status = coalesce($4, status),
        priority = coalesce($5, priority),
        due_at = coalesce($6, due_at),
        instructions = coalesce($7, instructions),
        assigned_to = coalesce($8, assigned_to),
        progress_percentage = coalesce($9, progress_percentage),
        task_type = coalesce($10, task_type),
        started_at = case when $4 = 'IN_PROGRESS' and started_at is null then now() else started_at end,
        submitted_at = case when $4 = 'SUBMITTED' then now() else submitted_at end,
        reviewed_at = case when $4 in ('DONE', 'WAITING_FOR_INFO', 'READY_FOR_DELIVERY') then now() else reviewed_at end,
        completed_at = case when $4 = 'DONE' then now() when $4 is not null and $4 <> 'DONE' then null else completed_at end,
        updated_at = now()
      where id = $1
      returning *
    `, [
      taskId,
      payload.title ? String(payload.title).trim() : null,
      payload.description !== undefined ? String(payload.description || '').trim() : null,
      nextStatus,
      nextPriority,
      nextDueAt || null,
      payload.instructions !== undefined ? String(payload.instructions || '').trim() : null,
      nextAssigneeId,
      nextProgress,
      nextTaskType
    ]);

    const updated = rows[0];
    if (nextStatus) {
      const participantIds = [
        updated.assigned_to,
        updated.assigned_by,
        updated.account_manager_id,
        updated.studio_admin_id
      ]
        .filter(Boolean)
        .filter((id, index, values) => values.findIndex((value) => String(value) === String(id)) === index)
        .filter((id) => String(id) !== String(actorProfileId(actor)));
      for (const userId of participantIds) {
      await client.query(`
        insert into public.notifications (user_id, type, title, message, entity_type, entity_id)
        values ($1, $2, $3, $4, $5, $6)
      `, [
        userId,
        'TASK_STATUS_UPDATED',
        'Task status updated',
        `${updated.title} is now ${uiStatus(updated.status).replaceAll('_', ' ')}.`,
        'task',
        updated.id
      ]);
      }
    }

    if (nextStatus) {
      await createTaskSystemMessage(client, updated.id, actorProfileId(actor), `Status changed to ${uiStatus(updated.status).replaceAll('_', ' ')}.`);
    }
    if (nextAssigneeId) {
      await createTaskSystemMessage(client, updated.id, actorProfileId(actor), 'Task reassigned.');
      await client.query(`
        insert into public.notifications (user_id, type, title, message, entity_type, entity_id)
        values ($1, 'TASK_ASSIGNED', 'Task assigned', $2, 'task', $3)
      `, [nextAssigneeId, `You were assigned: ${updated.title}`, updated.id]);
    }
    await client.query(`
      insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, old_values, new_values)
      values ($1, 'TASK_UPDATED', 'task', $2, $3::jsonb, $4::jsonb)
    `, [
      actorProfileId(actor),
      updated.id,
      JSON.stringify({ status: existing.status, assignedTo: existing.assigned_to, priority: existing.priority, dueAt: existing.due_at }),
      JSON.stringify({ status: updated.status, assignedTo: updated.assigned_to, priority: updated.priority, dueAt: updated.due_at })
    ]);

    const refreshed = await client.query(`${taskSelect('t.id = $1')} limit 1`, [updated.id]);
    return toTaskDto(refreshed.rows[0]);
  });
}

export async function deleteProductionTask(taskId, actor) {
  return productionTransaction(async (client) => {
    const { rows } = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
    const existing = rows[0];
    if (!existing) throw workflowError('Task not found.', 404, 'TASK_NOT_FOUND');
    if (!isElevated(actor)) {
      throw workflowError('Only Studio Admin can delete this task.', 403, 'TASK_DELETE_DENIED');
    }

    await client.query('update public.calendar_events set related_task_id = null where related_task_id = $1', [taskId]);
    await client.query('update public.todos set related_task_id = null where related_task_id = $1', [taskId]);
    await client.query("delete from public.notifications where entity_type = 'task' and entity_id = $1", [taskId]);
    await client.query('delete from public.tasks where id = $1', [taskId]);
    await client.query(`
      insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, old_values)
      values ($1, 'TASK_DELETED', 'task', $2, $3::jsonb)
    `, [
      actorProfileId(actor),
      taskId,
      JSON.stringify({
        status: existing.status,
        assignedTo: existing.assigned_to,
        title: existing.title,
        taskNumber: existing.task_number
      })
    ]);

    return {
      id: taskId,
      deleted: true,
      deletedBy: actorProfileId(actor)
    };
  });
}

async function createTaskSystemMessage(client, taskId, senderId, content) {
  await client.query(`
    insert into public.task_messages (task_id, sender_id, message, message_type)
    values ($1, $2, $3, 'SYSTEM')
  `, [taskId, senderId, content]);
}

function toTaskMessageDto(row) {
  return {
    id: row.id,
    taskId: row.task_id,
    senderUserId: row.sender_id,
    senderName: row.sender_name || row.sender_email || 'System',
    senderRole: row.sender_role || '',
    messageType: row.message_type || 'TEXT',
    content: row.message || '',
    replyToMessageId: row.reply_to_message_id || null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    editedAt: row.edited_at ? new Date(row.edited_at).toISOString() : null,
    deletedAt: row.deleted_at ? new Date(row.deleted_at).toISOString() : null,
    attachments: row.attachments || []
  };
}

export async function listTaskMessages(taskId, actor, { page = 1, pageSize = 50 } = {}) {
  const taskResult = await database().query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
  const task = taskResult.rows[0];
  if (!task) throw workflowError('Task not found.', 404, 'TASK_NOT_FOUND');
  requireTaskAccess(task, actor);

  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(100, Math.max(1, Number(pageSize) || 50));
  const { rows } = await database().query(`
    select
      m.*,
      concat_ws(' ', sender.first_name, sender.last_name) as sender_name,
      sender.email as sender_email,
      sender_role.key as sender_role,
      coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id,
        'fileName', a.file_name,
        'mimeType', a.mime_type,
        'fileSize', a.file_size,
        'oneDriveItemId', a.onedrive_item_id
      )) filter (where a.id is not null), '[]'::jsonb) as attachments
    from public.task_messages m
    left join public.profiles sender on sender.id = m.sender_id
    left join public.roles sender_role on sender_role.id = sender.role_id
    left join public.task_attachments a on a.message_id = m.id
    where m.task_id = $1 and m.deleted_at is null
    group by m.id, sender.id, sender_role.key
    order by m.created_at desc
    limit $2 offset $3
  `, [taskId, safeSize, (safePage - 1) * safeSize]);

  await database().query(`
    insert into public.task_message_reads (task_id, user_id, read_at)
    values ($1, $2, now())
    on conflict (task_id, user_id) do update set read_at = excluded.read_at
  `, [taskId, actorProfileId(actor)]);

  return rows.reverse().map(toTaskMessageDto);
}

export async function createTaskMessage(taskId, payload, actor) {
  const content = String(payload.content || '').trim();
  if (!content) throw workflowError('Message content is required.', 400, 'TASK_MESSAGE_REQUIRED');

  return productionTransaction(async (client) => {
    const taskResult = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
    const task = taskResult.rows[0];
    if (!task) throw workflowError('Task not found.', 404, 'TASK_NOT_FOUND');
    requireTaskAccess(task, actor);

    if (payload.replyToMessageId) {
      const replyResult = await client.query('select id from public.task_messages where id = $1 and task_id = $2 and deleted_at is null limit 1', [payload.replyToMessageId, taskId]);
      if (!replyResult.rows[0]) throw workflowError('Reply target was not found in this task conversation.', 404, 'TASK_REPLY_NOT_FOUND');
    }

    const { rows } = await client.query(`
      insert into public.task_messages (task_id, sender_id, message, message_type, reply_to_message_id)
      values ($1, $2, $3, 'TEXT', $4)
      returning *
    `, [taskId, actorProfileId(actor), content, payload.replyToMessageId || null]);
    await client.query(`
      insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, new_values)
      values ($1, 'TASK_MESSAGE_CREATED', 'task', $2, $3::jsonb)
    `, [actorProfileId(actor), task.id, JSON.stringify({ messageId: rows[0].id, messageType: 'TEXT' })]);

    const participantIds = [task.assigned_to, task.assigned_by, task.account_manager_id, task.studio_admin_id]
      .filter(Boolean)
      .filter((id, index, values) => values.findIndex((value) => String(value) === String(id)) === index)
      .filter((id) => String(id) !== String(actorProfileId(actor)));

    for (const userId of participantIds) {
      await client.query(`
        insert into public.notifications (user_id, type, title, message, entity_type, entity_id)
        values ($1, 'TASK_MESSAGE_SENT', 'New task message', $2, 'task', $3)
      `, [userId, `New message on ${task.task_number || task.title}.`, task.id]);
    }

    const messageResult = await client.query(`
      select m.*, concat_ws(' ', sender.first_name, sender.last_name) as sender_name, sender.email as sender_email, sender_role.key as sender_role, '[]'::jsonb as attachments
      from public.task_messages m
      left join public.profiles sender on sender.id = m.sender_id
      left join public.roles sender_role on sender_role.id = sender.role_id
      where m.id = $1
      limit 1
    `, [rows[0].id]);
    return toTaskMessageDto(messageResult.rows[0]);
  });
}

export async function updateTaskChecklistItem(taskId, checklistItemId, payload, actor) {
  return productionTransaction(async (client) => {
    const taskResult = await client.query(`${taskSelect('t.id = $1')} limit 1`, [taskId]);
    const task = taskResult.rows[0];
    if (!task) throw workflowError('Task not found.', 404, 'TASK_NOT_FOUND');
    requireTaskAccess(task, actor);
    const assignedEmployee = String(task.assigned_to || '') === String(actorProfileId(actor));
    if (!assignedEmployee && !isElevated(actor)) {
      throw workflowError('You cannot update this task checklist.', 403, 'TASK_CHECKLIST_ACCESS_DENIED');
    }

    const isCompleted = Boolean(payload.isCompleted);
    const { rows } = await client.query(`
      update public.task_checklist_items
      set
        is_completed = $3,
        completed_by = case when $3 then $4 else null end,
        completed_at = case when $3 then now() else null end,
        updated_at = now()
      where id = $2 and task_id = $1
      returning *
    `, [taskId, checklistItemId, isCompleted, actorProfileId(actor)]);
    if (!rows[0]) throw workflowError('Checklist item not found.', 404, 'TASK_CHECKLIST_ITEM_NOT_FOUND');

    const progressResult = await client.query(`
      select count(*)::int as total, count(*) filter (where is_completed)::int as completed
      from public.task_checklist_items
      where task_id = $1
    `, [taskId]);
    const totals = progressResult.rows[0];
    const progress = totals.total > 0 ? Math.round((totals.completed / totals.total) * 100) : 0;
    await client.query('update public.tasks set progress_percentage = $2, updated_at = now() where id = $1', [taskId, progress]);
    await client.query(`
      insert into public.audit_logs (actor_user_id, action, entity_type, entity_id, new_values)
      values ($1, 'TASK_CHECKLIST_UPDATED', 'task', $2, $3::jsonb)
    `, [actorProfileId(actor), taskId, JSON.stringify({ checklistItemId, isCompleted, progressPercentage: progress })]);
    return {
      id: rows[0].id,
      label: rows[0].label,
      position: rows[0].position,
      isCompleted: rows[0].is_completed,
      completedByUserId: rows[0].completed_by,
      completedAt: rows[0].completed_at,
      progressPercentage: progress
    };
  });
}

function toNotificationDto(row) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    title: row.title,
    message: row.message,
    resourceType: row.entity_type,
    resourceId: row.entity_id,
    readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    priority: row.type === 'TASK_ASSIGNED' ? 'IMPORTANT' : 'NORMAL',
    translationKey: row.type === 'TASK_ASSIGNED' ? 'notifications.taskAssigned' : undefined,
    translationParamsJson: row.type === 'TASK_ASSIGNED' ? { taskNumber: row.entity_id, eventName: '' } : {}
  };
}

export async function listProductionNotifications(actor, { page = 1, pageSize = 100 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeSize = Math.min(100, Math.max(1, Number(pageSize) || 100));
  const { rows } = await database().query(`
    select *
    from public.notifications
    where user_id = $1
    order by created_at desc
    limit $2 offset $3
  `, [actorProfileId(actor), safeSize, (safePage - 1) * safeSize]);
  return rows.map(toNotificationDto);
}

export async function markProductionNotificationRead(notificationId, actor) {
  const { rows } = await database().query(`
    update public.notifications
    set read_at = now()
    where id = $1 and user_id = $2
    returning *
  `, [notificationId, actorProfileId(actor)]);
  if (!rows[0]) throw workflowError('Notification not found.', 404, 'NOTIFICATION_NOT_FOUND');
  return toNotificationDto(rows[0]);
}

export async function markAllProductionNotificationsRead(actor) {
  const { rowCount } = await database().query(`
    update public.notifications
    set read_at = now()
    where user_id = $1 and read_at is null
  `, [actorProfileId(actor)]);
  return { updatedCount: rowCount };
}
