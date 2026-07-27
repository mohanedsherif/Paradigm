import { getDatabasePool, withTransaction } from '../db/client.js';

const MANAGER_ROLES = new Set(['super_admin', 'manager']);
const STUDIO_ROLES = new Set(['studio', 'studio_admin']);
const OPEN_STATUSES = new Set(['pending', 'assigned', 'open']);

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

function normalizeTaskStatus(status, fallback = 'PENDING') {
  const value = String(status || fallback).trim().toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
  const aliases = {
    OPEN: 'ASSIGNED',
    ASSIGNED: 'ASSIGNED',
    PENDING: 'PENDING',
    IN_PROGRESS: 'IN_PROGRESS',
    READY_FOR_REVIEW: 'SUBMITTED',
    SUBMITTED: 'SUBMITTED',
    COMPLETED: 'DONE',
    DONE: 'DONE',
    CANCELLED: 'CANCELLED',
    WAITING_FOR_INFO: 'WAITING_FOR_INFO'
  };
  return aliases[value] || fallback;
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
    eventId: row.event_id,
    title: row.title,
    description: row.description || '',
    department: row.assignee_department || 'studio',
    assigneeRole: row.assignee_role || '',
    assigneeUserId: row.assigned_to,
    assignedTo: row.assigned_to,
    assignedEmployeeName: row.assignee_name || '',
    assignedEmployeeEmail: row.assignee_email || '',
    assignedByName: row.assigner_name || '',
    status,
    priority: uiPriority(row.priority),
    dueDate,
    deadline: dueDate,
    startedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
    progressPercentage: status === 'completed' ? 100 : status === 'ready_for_review' ? 90 : status === 'in_progress' ? 50 : 0,
    trackedSeconds: 0,
    isTimerRunning: status === 'in_progress',
    timerStartedAt: row.started_at ? new Date(row.started_at).toISOString() : null,
    eventName: row.event_name || '',
    clientName: row.client_name || '',
    location: row.event_location || '',
    requiredOutputType: 'task',
    brief: row.description || '',
    notes: '',
    referenceFiles: [],
    versions: []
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
      e.name as event_name,
      e.location as event_location,
      c.name as client_name
    from public.tasks t
    left join public.profiles assignee on assignee.id = t.assigned_to
    left join public.roles assignee_role on assignee_role.id = assignee.role_id
    left join public.profiles assigner on assigner.id = t.assigned_by
    left join public.events e on e.id = t.event_id
    left join public.clients c on c.id = e.client_id
    where ${whereClause}
  `;
}

export async function listProductionTasks(actor, scope = 'assigned') {
  const values = [];
  let where = 'true';
  if (scope !== 'all' || !isElevated(actor)) {
    values.push(actorProfileId(actor));
    where = 't.assigned_to = $1';
  }
  const { rows } = await database().query(`${taskSelect(where)} order by t.updated_at desc, t.created_at desc`, values);
  return rows.map(toTaskDto);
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

export async function createProductionTask(payload, actor) {
  const assigneeId = payload.assigneeUserId || payload.assignedTo;
  if (!assigneeId) throw workflowError('Please choose an employee for this task.', 400, 'ASSIGNEE_REQUIRED');

  return withTransaction(async (client) => {
    const assignee = await findProfile(client, assigneeId);
    requireStudioAssignee(assignee);

    const title = String(payload.title || 'New task').trim();
    if (!title) throw workflowError('Task title is required.', 400, 'TASK_TITLE_REQUIRED');

    const taskResult = await client.query(`
      insert into public.tasks (event_id, title, description, assigned_by, assigned_to, status, priority, due_at)
      values ($1, $2, $3, $4, $5, $6, $7, $8)
      returning *
    `, [
      payload.eventId || null,
      title,
      String(payload.description || payload.brief || '').trim() || null,
      actorProfileId(actor),
      assignee.id,
      normalizeTaskStatus(payload.status, 'ASSIGNED'),
      normalizeTaskPriority(payload.priority),
      payload.dueAt || payload.dueDate || payload.deadline || null
    ]);

    const task = taskResult.rows[0];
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

    const { rows } = await client.query(`${taskSelect('t.id = $1')} limit 1`, [task.id]);
    return toTaskDto(rows[0]);
  });
}

export async function updateProductionTask(taskId, payload, actor, options = {}) {
  return withTransaction(async (client) => {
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
    const nextPriority = payload.priority ? normalizeTaskPriority(payload.priority, existing.priority) : null;
    const nextDueAt = payload.dueAt ?? payload.dueDate ?? payload.deadline;

    const { rows } = await client.query(`
      update public.tasks set
        title = coalesce($2, title),
        description = coalesce($3, description),
        status = coalesce($4, status),
        priority = coalesce($5, priority),
        due_at = coalesce($6, due_at),
        started_at = case when $4 = 'IN_PROGRESS' and started_at is null then now() else started_at end,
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
      nextDueAt || null
    ]);

    const updated = rows[0];
    if (updated.assigned_to && updated.assigned_by && nextStatus && String(updated.assigned_by) !== String(actorProfileId(actor))) {
      await client.query(`
        insert into public.notifications (user_id, type, title, message, entity_type, entity_id)
        values ($1, $2, $3, $4, $5, $6)
      `, [
        updated.assigned_by,
        'TASK_STATUS_UPDATED',
        'Task status updated',
        `${updated.title} is now ${uiStatus(updated.status).replaceAll('_', ' ')}.`,
        'task',
        updated.id
      ]);
    }

    const refreshed = await client.query(`${taskSelect('t.id = $1')} limit 1`, [updated.id]);
    return toTaskDto(refreshed.rows[0]);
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
