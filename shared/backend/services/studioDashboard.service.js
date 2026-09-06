import { getDatabasePool } from '../db/client.js';
import {
  getStudioTaskAggregates,
  getStudioTeamWorkload,
  listStudioPriorityTasks,
  listStudioChangesRequested,
  getStudioCurrentTask,
  listProductionNotifications
} from './productionTaskWorkflow.service.js';
import {
  listStudioActivityLogs,
  listStudioAdminTasks,
  listStudioEmployees,
  listStudioTickets
} from './studioAdmin.service.js';
import { listStudioAnnouncementsForEmployee } from './studioPortal.service.js';
import { listStudioAdminEvents } from './studioEvent.service.js';
import { listRows } from './dataStore.service.js';

function database() {
  return getDatabasePool();
}

function actorProfileId(actor) {
  return actor?.profileId || actor?.id;
}

const CONNECTION_ERROR_CODES = new Set(['EACCES', 'ECONNREFUSED', 'ECONNRESET', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT']);

function isConnectionError(error) {
  if (CONNECTION_ERROR_CODES.has(error?.code)) return true;
  return Array.isArray(error?.errors) && error.errors.some(isConnectionError);
}

function shouldUseLocalDashboardFallback(error) {
  return process.env.NODE_ENV !== 'production'
    && (isConnectionError(error) || error?.code === 'PRODUCTION_WORKFLOW_DATABASE_UNAVAILABLE');
}

// ---------------------------------------------------------------------------
// Events: relational public.events joined with public.tasks + public.media.
// (The dataStore "events" collection used by Account Management has string
// slug ids like "event-atlas-roadshow" that never match tasks.event_id, which
// is a uuid FK into public.events -- so event/task/media aggregation for the
// dashboard has to go through the relational tables, not that legacy list.)
// ---------------------------------------------------------------------------

async function getMediaStatsByEvent(eventIds) {
  if (!eventIds.length) return new Map();
  const { rows } = await database().query(`
    select
      event_id,
      count(*)::int as total,
      count(*) filter (where classification_status = 'completed')::int as classified,
      count(*) filter (where embedding_status = 'completed')::int as embedded,
      count(*) filter (where onedrive_item_id is not null)::int as synced,
      count(*) filter (where processing_status = 'failed' or classification_status = 'failed' or embedding_status = 'failed')::int as failed
    from public.media
    where event_id = any($1::uuid[])
    group by event_id
  `, [eventIds]);
  return new Map(rows.map((row) => [String(row.event_id), row]));
}

async function listStudioEventsWithProgress({ assignedTo = null, limit = 12 } = {}) {
  const client = database();
  const result = assignedTo
    ? await client.query(`
      select
        e.id, e.name, e.location, e.event_date, e.status,
        c.name as client_name,
        concat_ws(' ', am.first_name, am.last_name) as account_manager_name,
        count(t.id)::int as total_tasks,
        count(t.id) filter (where t.status = 'DONE')::int as completed_tasks,
        count(t.id) filter (where t.assigned_to = $1)::int as my_total_tasks,
        count(t.id) filter (where t.assigned_to = $1 and t.status = 'DONE')::int as my_completed_tasks,
        min(t.due_at) filter (where t.assigned_to = $1 and t.status not in ('DONE', 'CANCELLED')) as my_next_deadline
      from public.events e
      join public.clients c on c.id = e.client_id
      left join public.profiles am on am.id = c.account_manager_id
      join public.tasks t on t.event_id = e.id
      where e.id in (select event_id from public.tasks where assigned_to = $1 and event_id is not null)
      group by e.id, e.name, e.location, e.event_date, e.status, c.name, am.first_name, am.last_name
      order by my_next_deadline asc nulls last
      limit $2
    `, [assignedTo, limit])
    : await client.query(`
      select
        e.id, e.name, e.location, e.event_date, e.status,
        c.name as client_name,
        concat_ws(' ', am.first_name, am.last_name) as account_manager_name,
        count(t.id)::int as total_tasks,
        count(t.id) filter (where t.status = 'DONE')::int as completed_tasks,
        min(t.due_at) filter (where t.status not in ('DONE', 'CANCELLED')) as next_deadline,
        array_remove(array_agg(distinct concat_ws(' ', assignee.first_name, assignee.last_name)), '') as assignee_names
      from public.events e
      join public.clients c on c.id = e.client_id
      left join public.profiles am on am.id = c.account_manager_id
      join public.tasks t on t.event_id = e.id
      left join public.profiles assignee on assignee.id = t.assigned_to
      group by e.id, e.name, e.location, e.event_date, e.status, c.name, am.first_name, am.last_name
      having count(t.id) filter (where t.status not in ('DONE', 'CANCELLED')) > 0
      order by next_deadline asc nulls last
      limit $1
    `, [limit]);

  const rows = result.rows;
  if (!rows.length) return [];

  const mediaByEvent = await getMediaStatsByEvent(rows.map((row) => row.id));

  return rows.map((row) => {
    const media = mediaByEvent.get(String(row.id));
    const mediaProgress = media && media.total > 0
      ? Math.round(((media.classified + media.embedded) / (media.total * 2)) * 100)
      : null;
    const base = {
      id: row.id,
      name: row.name,
      clientName: row.client_name,
      location: row.location,
      eventDate: row.event_date,
      status: row.status,
      accountManagerName: row.account_manager_name || '',
      totalTasks: row.total_tasks,
      completedTasks: row.completed_tasks,
      mediaProgress,
      mediaTotal: media?.total || 0
    };
    return assignedTo
      ? {
        ...base,
        myTotalTasks: row.my_total_tasks,
        myCompletedTasks: row.my_completed_tasks,
        nextDeadline: row.my_next_deadline ? new Date(row.my_next_deadline).toISOString() : null
      }
      : {
        ...base,
        assignedEmployees: (row.assignee_names || []).filter(Boolean),
        nextDeadline: row.next_deadline ? new Date(row.next_deadline).toISOString() : null
      };
  });
}

// ---------------------------------------------------------------------------
// Media processing overview
// ---------------------------------------------------------------------------

function deriveMediaJobStatus(stat) {
  if (stat.failed > 0) return 'failed';
  if (stat.total === 0) return 'queued';
  if (stat.classified < stat.total) return 'classifying';
  if (stat.embedded < stat.total) return 'generating_embeddings';
  if (stat.synced < stat.total) return 'syncing_onedrive';
  return 'completed';
}

async function getMediaProcessingOverview({ eventIds = null } = {}) {
  const client = database();
  const kpiScopeFilter = eventIds ? 'and event_id = any($1::uuid[])' : '';
  const jobsScopeFilter = eventIds ? 'and m.event_id = any($1::uuid[])' : '';
  const scopeValues = eventIds ? [eventIds] : [];

  const [kpiResult, jobsResult] = await Promise.all([
    client.query(`
      select
        count(*) filter (where uploaded_at is not null and uploaded_at::date = current_date)::int as uploaded_today,
      count(*) filter (where processing_status in ('uploaded', 'queued', 'categorizing', 'generating_embedding', 'organizing'))::int as processing,
        count(*) filter (where classification_status = 'completed')::int as classified,
        count(*) filter (where embedding_status = 'completed')::int as embeddings_generated,
        count(*) filter (where processing_status = 'failed' or classification_status = 'failed' or embedding_status = 'failed')::int as failed,
        count(distinct event_id) filter (where processing_status not in ('searchable', 'skipped_duplicate') and event_id is not null)::int as events_processing
      from public.media
      where true ${kpiScopeFilter}
    `, scopeValues),
    client.query(`
      select
        m.event_id, e.name as event_name,
        count(*)::int as total,
        count(*) filter (where m.classification_status = 'completed')::int as classified,
        count(*) filter (where m.embedding_status = 'completed')::int as embedded,
        count(*) filter (where m.onedrive_item_id is not null)::int as synced,
        count(*) filter (where m.processing_status = 'failed' or m.classification_status = 'failed' or m.embedding_status = 'failed')::int as failed,
        max(m.updated_at) as last_activity
      from public.media m
      left join public.events e on e.id = m.event_id
      where m.event_id is not null ${jobsScopeFilter}
      group by m.event_id, e.name
      order by last_activity desc
      limit 8
    `, scopeValues)
  ]);

  const kpi = kpiResult.rows[0];
  return {
    summary: {
      uploadedToday: kpi.uploaded_today,
      processing: kpi.processing,
      classified: kpi.classified,
      embeddingsGenerated: kpi.embeddings_generated,
      failed: kpi.failed,
      eventsProcessing: kpi.events_processing
    },
    jobs: jobsResult.rows.map((row) => {
      const stat = { total: row.total, classified: row.classified, embedded: row.embedded, synced: row.synced, failed: row.failed };
      return {
        eventId: row.event_id,
        eventName: row.event_name || 'Unassigned media',
        imagesTotal: row.total,
        classificationPercent: row.total ? Math.round((row.classified / row.total) * 100) : 0,
        embeddingPercent: row.total ? Math.round((row.embedded / row.total) * 100) : 0,
        oneDriveSyncPercent: row.total ? Math.round((row.synced / row.total) * 100) : 0,
        status: deriveMediaJobStatus(stat)
      };
    })
  };
}

// ---------------------------------------------------------------------------
// Incoming requests: studio_tickets (dataStore), the only place an Account
// Manager request exists before a Studio employee is assigned -- creating a
// relational task always requires an assignee, so there is no relational
// "unassigned request" concept to read here.
// ---------------------------------------------------------------------------

const CLOSED_TICKET_STATUSES = new Set(['Resolved', 'Closed', 'Cancelled']);

function listOpenStudioTickets(actor) {
  return listStudioTickets(actor).filter((ticket) => !CLOSED_TICKET_STATUSES.has(ticket.status));
}

function enrichIncomingRequest(ticket) {
  const linkedRequest = ticket.bridgeSource === 'account_manager_studio_request' && ticket.accountManagerRequestId
    ? listRows('studio_requests', { filters: [{ column: 'id', value: ticket.accountManagerRequestId }], single: true }).data
    : null;
  const event = linkedRequest?.eventId
    ? listRows('events', { filters: [{ column: 'id', value: linkedRequest.eventId }], single: true }).data
    : null;
  const client = linkedRequest?.clientId
    ? listRows('clients', { filters: [{ column: 'id', value: linkedRequest.clientId }], single: true }).data
    : null;
  const attachmentsCount = (linkedRequest?.referenceDocuments?.length || 0) + (linkedRequest?.referenceImages?.length || 0);

  return {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber,
    title: ticket.title,
    accountManagerName: ticket.createdByName,
    eventName: event?.name || '',
    clientName: client?.name || '',
    requestType: linkedRequest?.requestType || ticket.category || 'general',
    priority: ticket.priority,
    submittedAt: ticket.createdAt,
    deadline: linkedRequest?.deadline || ticket.dueDate || null,
    attachmentsCount,
    assignedEmployeeId: ticket.assignedEmployeeId || null,
    assignedEmployeeName: ticket.assignedEmployeeName || '',
    status: ticket.status
  };
}

// ---------------------------------------------------------------------------
// Recent messages / activity: relational task_messages + audit_logs, the same
// per-task conversation already used by the Tasks pages -- not a separate
// general chat.
// ---------------------------------------------------------------------------

async function listRecentTaskMessages({ assignedTo = null, limit = 8 } = {}) {
  const conditions = [`m.deleted_at is null`, `m.message_type <> 'SYSTEM'`];
  const values = [];
  if (assignedTo) {
    values.push(assignedTo);
    const idx = values.length;
    conditions.push(`(t.assigned_to = $${idx} or t.studio_admin_id = $${idx} or t.account_manager_id = $${idx})`);
    conditions.push(`m.sender_id <> $${idx}`);
  }
  values.push(limit);
  const { rows } = await database().query(`
    select
      m.id, m.task_id, m.message, m.created_at,
      concat_ws(' ', sender.first_name, sender.last_name) as sender_name,
      t.title as task_title, t.task_number,
      e.name as event_name
    from public.task_messages m
    join public.tasks t on t.id = m.task_id
    left join public.events e on e.id = t.event_id
    left join public.profiles sender on sender.id = m.sender_id
    where ${conditions.join(' and ')}
    order by m.created_at desc
    limit $${values.length}
  `, values);

  return rows.map((row) => ({
    id: row.id,
    taskId: row.task_id,
    senderName: row.sender_name || 'Unknown',
    message: row.message,
    taskTitle: row.task_title,
    taskNumber: row.task_number,
    eventName: row.event_name || '',
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null
  }));
}

const ACTIVITY_DESCRIPTIONS = {
  TASK_CREATED: (row) => `created task ${row.task_number || row.task_title || ''}`.trim(),
  TASK_UPDATED: (row) => `updated ${row.task_title || 'a task'}`,
  TASK_MESSAGE_CREATED: (row) => `sent a message on ${row.task_title || 'a task'}`,
  TASK_CHECKLIST_UPDATED: (row) => `updated the checklist on ${row.task_title || 'a task'}`
};

async function listRecentActivity({ assignedTo = null, limit = 15 } = {}) {
  const conditions = [`a.entity_type = 'task'`];
  const values = [];
  if (assignedTo) {
    values.push(assignedTo);
    const idx = values.length;
    conditions.push(`(t.assigned_to = $${idx} or t.studio_admin_id = $${idx} or t.account_manager_id = $${idx})`);
  }
  values.push(limit);
  const { rows } = await database().query(`
    select
      a.id, a.action, a.created_at,
      concat_ws(' ', actor.first_name, actor.last_name) as actor_name,
      t.title as task_title, t.task_number
    from public.audit_logs a
    left join public.profiles actor on actor.id = a.actor_user_id
    left join public.tasks t on t.id = a.entity_id
    where ${conditions.join(' and ')}
    order by a.created_at desc
    limit $${values.length}
  `, values);

  return rows.map((row) => ({
    id: row.id,
    actorName: row.actor_name || 'System',
    description: (ACTIVITY_DESCRIPTIONS[row.action] || (() => 'updated a task'))(row),
    createdAt: row.created_at ? new Date(row.created_at).toISOString() : null
  }));
}

// ---------------------------------------------------------------------------
// Deadlines
// ---------------------------------------------------------------------------

function bucketDeadlines(tasks) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTomorrow = new Date(startOfToday.getTime() + 86400000);
  const startOfDayAfterTomorrow = new Date(startOfTomorrow.getTime() + 86400000);
  const startOfNextWeek = new Date(startOfToday.getTime() + 7 * 86400000);

  const buckets = { today: [], tomorrow: [], thisWeek: [] };
  for (const task of tasks) {
    if (!task.dueDate) continue;
    const due = new Date(task.dueDate);
    const entry = {
      taskId: task.id,
      title: task.title,
      dueDate: task.dueDate,
      eventName: task.eventName,
      priority: task.priority,
      status: task.status
    };
    if (due < startOfTomorrow) buckets.today.push(entry);
    else if (due < startOfDayAfterTomorrow) buckets.tomorrow.push(entry);
    else if (due < startOfNextWeek) buckets.thisWeek.push(entry);
  }
  return buckets;
}

// ---------------------------------------------------------------------------
// Local development fallback
// ---------------------------------------------------------------------------

const LOCAL_CLOSED_STATUSES = new Set(['completed', 'approved', 'cancelled', 'done', 'closed', 'resolved']);

function localStatus(value) {
  return String(value || '').trim().toLowerCase();
}

function localDueDate(task) {
  return task.dueDate || task.deadline || null;
}

function isLocalActiveTask(task) {
  return !LOCAL_CLOSED_STATUSES.has(localStatus(task.status));
}

function isLocalOverdue(task, now = new Date()) {
  const dueDate = localDueDate(task);
  return Boolean(dueDate && new Date(dueDate) < now && isLocalActiveTask(task));
}

function isLocalDueToday(task, now = new Date()) {
  const dueDate = localDueDate(task);
  if (!dueDate || !isLocalActiveTask(task)) return false;
  const due = new Date(dueDate);
  return due.getFullYear() === now.getFullYear()
    && due.getMonth() === now.getMonth()
    && due.getDate() === now.getDate();
}

function normalizeLocalPriority(priority) {
  return String(priority || 'normal').toLowerCase();
}

function localTaskDto(task) {
  return {
    ...task,
    taskNumber: task.taskNumber || task.task_number || task.id,
    eventName: task.eventName || '',
    clientName: task.clientName || '',
    assignedEmployeeName: task.assignedEmployee || task.assignedEmployeeName || '',
    priority: normalizeLocalPriority(task.priority),
    dueDate: localDueDate(task),
    status: localStatus(task.status || 'assigned') || 'assigned',
    taskType: task.taskType || task.requiredOutputType || 'OTHER',
    completedAt: task.completedAt || null,
    startedAt: task.startedAt || null
  };
}

function buildLocalTaskPipeline(tasks) {
  return {
    incoming: 0,
    assigned: tasks.filter((task) => ['pending', 'assigned', 'open'].includes(localStatus(task.status))).length,
    inProgress: tasks.filter((task) => localStatus(task.status) === 'in_progress').length,
    review: tasks.filter((task) => ['ready_for_review', 'submitted'].includes(localStatus(task.status))).length,
    changesRequested: tasks.filter((task) => ['changes_requested', 'waiting_for_info'].includes(localStatus(task.status))).length,
    readyForDelivery: tasks.filter((task) => localStatus(task.status) === 'ready_for_delivery').length,
    completedToday: tasks.filter((task) => {
      if (!task.completedAt) return false;
      const completed = new Date(task.completedAt);
      const today = new Date();
      return completed.getFullYear() === today.getFullYear()
        && completed.getMonth() === today.getMonth()
        && completed.getDate() === today.getDate();
    }).length
  };
}

function buildLocalTeamWorkload(tasks) {
  return listStudioEmployees().map((employee) => {
    const employeeTasks = tasks.filter((task) => String(task.assignedTo || task.assigneeUserId || '') === String(employee.id));
    const active = employeeTasks.filter(isLocalActiveTask).length;
    const workloadPercent = Math.min(100, Math.round((active / 8) * 100));
    return {
      id: employee.id,
      name: employee.name || employee.email,
      email: employee.email,
      role: employee.role,
      active,
      dueToday: employeeTasks.filter((task) => isLocalDueToday(task)).length,
      overdue: employeeTasks.filter((task) => isLocalOverdue(task)).length,
      completedThisWeek: employeeTasks.filter((task) => localStatus(task.status) === 'completed').length,
      workloadPercent,
      availability: employee.disabled ? 'offline' : workloadPercent >= 100 ? 'overloaded' : workloadPercent >= 60 ? 'busy' : 'available'
    };
  });
}

function buildLocalActiveEvents(tasks) {
  const eventsById = new Map(listStudioAdminEvents().map((event) => [String(event.id), event]));
  const groups = new Map();
  for (const task of tasks.filter(isLocalActiveTask)) {
    const key = String(task.eventId || task.eventName || 'unassigned');
    if (!groups.has(key)) groups.set(key, { event: eventsById.get(String(task.eventId)) || null, tasks: [] });
    groups.get(key).tasks.push(task);
  }

  return [...groups.entries()].map(([key, group]) => {
    const event = group.event;
    const eventTasks = group.tasks;
    const firstTask = eventTasks[0] || {};
    const deadlines = eventTasks.map(localDueDate).filter(Boolean).sort();
    return {
      id: event?.id || firstTask.eventId || key,
      name: event?.name || event?.eventName || firstTask.eventName || 'Unassigned Studio Work',
      clientName: event?.clientName || firstTask.clientName || '',
      location: event?.location || firstTask.eventLocation || '',
      eventDate: event?.eventDate || event?.date || null,
      status: event?.status || 'active',
      accountManagerName: event?.accountManagerReference || '',
      totalTasks: eventTasks.length,
      completedTasks: eventTasks.filter((task) => ['completed', 'approved', 'done'].includes(localStatus(task.status))).length,
      mediaProgress: null,
      mediaTotal: 0,
      assignedEmployees: [...new Set(eventTasks.map((task) => task.assignedEmployee || task.assignedEmployeeName).filter(Boolean))],
      nextDeadline: deadlines[0] ? new Date(deadlines[0]).toISOString() : null
    };
  }).slice(0, 8);
}

function buildLocalMediaProcessing() {
  const media = listRows('studio_media_assets').data;
  return {
    summary: {
      uploadedToday: 0,
      processing: media.filter((item) => ['uploaded', 'queued', 'processing'].includes(localStatus(item.processingStatus))).length,
      classified: media.filter((item) => localStatus(item.classificationStatus) === 'completed').length,
      embeddingsGenerated: media.filter((item) => localStatus(item.embeddingStatus) === 'completed').length,
      failed: media.filter((item) => ['failed', 'error'].includes(localStatus(item.processingStatus))).length,
      eventsProcessing: new Set(media.map((item) => item.eventId).filter(Boolean)).size
    },
    jobs: []
  };
}

function buildLocalPerformance(tasks) {
  const completedPerDay = Array.from({ length: 14 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() - (13 - index));
    const day = date.toISOString().slice(0, 10);
    return {
      date: day,
      completed: tasks.filter((task) => String(task.completedAt || '').slice(0, 10) === day).length
    };
  });
  const statusDistribution = tasks.reduce((acc, task) => {
    const status = localStatus(task.status || 'assigned') || 'assigned';
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});
  const workByType = Object.entries(tasks.reduce((acc, task) => {
    const type = task.taskType || task.requiredOutputType || 'OTHER';
    acc[type] = (acc[type] || 0) + 1;
    return acc;
  }, {})).map(([type, total]) => ({ type, total }));

  return {
    completedPerDay,
    statusDistribution,
    workByType,
    averageCompletionHours: { thisWeek: null, lastWeek: null }
  };
}

function buildLocalRecentActivity() {
  return listStudioActivityLogs().slice(0, 15).map((item) => ({
    id: item.id,
    actorName: item.userName || 'System',
    description: item.description || item.action || 'updated Studio work',
    createdAt: item.createdAt || null
  }));
}

function getLocalStudioAdminDashboardData(actor) {
  const now = new Date();
  const tasks = listStudioAdminTasks().map(localTaskDto);
  const activeTasks = tasks.filter(isLocalActiveTask);
  const priorityTasks = activeTasks
    .sort((left, right) => Number(isLocalOverdue(right, now)) - Number(isLocalOverdue(left, now)) || String(localDueDate(left) || '').localeCompare(String(localDueDate(right) || '')))
    .slice(0, 12);
  const openTickets = listOpenStudioTickets(actor);

  return {
    summary: {
      activeTasks: activeTasks.length,
      dueToday: activeTasks.filter((task) => isLocalDueToday(task, now)).length,
      overdue: activeTasks.filter((task) => isLocalOverdue(task, now)).length,
      waitingForAssignment: openTickets.filter((ticket) => !ticket.assignedEmployeeId).length,
      completedThisWeek: tasks.filter((task) => localStatus(task.status) === 'completed').length,
      completedLastWeek: 0,
      activeEvents: buildLocalActiveEvents(tasks).length
    },
    taskPipeline: buildLocalTaskPipeline(tasks),
    teamWorkload: buildLocalTeamWorkload(tasks),
    priorityTasks,
    incomingRequests: openTickets.slice(0, 10).map(enrichIncomingRequest),
    activeEvents: buildLocalActiveEvents(tasks),
    mediaProcessing: buildLocalMediaProcessing(),
    performance: buildLocalPerformance(tasks),
    upcomingDeadlines: bucketDeadlines(priorityTasks),
    recentMessages: [],
    recentActivity: buildLocalRecentActivity()
  };
}

// ---------------------------------------------------------------------------
// Dashboard composition
// ---------------------------------------------------------------------------

export async function getStudioAdminDashboardData(actor) {
  let aggregates;
  let teamWorkload;
  let priorityTasks;
  let activeEvents;
  let mediaProcessing;
  let recentMessages;
  let recentActivity;

  try {
    [aggregates, teamWorkload, priorityTasks, activeEvents, mediaProcessing, recentMessages, recentActivity] = await Promise.all([
      getStudioTaskAggregates(),
      getStudioTeamWorkload(),
      listStudioPriorityTasks({ limit: 12 }),
      listStudioEventsWithProgress({ limit: 8 }),
      getMediaProcessingOverview(),
      listRecentTaskMessages({ limit: 8 }),
      listRecentActivity({ limit: 15 })
    ]);
  } catch (error) {
    if (shouldUseLocalDashboardFallback(error)) {
      console.warn(`Studio Admin dashboard is using local fallback data because PostgreSQL is unavailable (${error.message || error}).`);
      return getLocalStudioAdminDashboardData(actor);
    }
    throw error;
  }

  const openTickets = listOpenStudioTickets(actor);
  const incomingRequests = openTickets.slice(0, 10).map(enrichIncomingRequest);
  const waitingForAssignment = openTickets.filter((ticket) => !ticket.assignedEmployeeId).length;

  return {
    summary: {
      activeTasks: aggregates.summary.activeTasks,
      dueToday: aggregates.summary.dueToday,
      overdue: aggregates.summary.overdue,
      waitingForAssignment,
      completedThisWeek: aggregates.summary.completedThisWeek,
      completedLastWeek: aggregates.summary.completedLastWeek,
      activeEvents: aggregates.summary.activeEvents
    },
    taskPipeline: aggregates.pipeline,
    teamWorkload,
    priorityTasks,
    incomingRequests,
    activeEvents,
    mediaProcessing,
    performance: aggregates.performance,
    upcomingDeadlines: bucketDeadlines(priorityTasks),
    recentMessages,
    recentActivity
  };
}

export async function getStudioEmployeeDashboardData(actor) {
  const employeeId = actorProfileId(actor);
  const [aggregates, priorityQueue, currentTask, changesRequested, myEvents, notifications, recentActivity] = await Promise.all([
    getStudioTaskAggregates({ assignedTo: employeeId }),
    listStudioPriorityTasks({ assignedTo: employeeId, limit: 10 }),
    getStudioCurrentTask(employeeId),
    listStudioChangesRequested({ assignedTo: employeeId, limit: 10 }),
    listStudioEventsWithProgress({ assignedTo: employeeId, limit: 8 }),
    listProductionNotifications(actor, { pageSize: 15 }),
    listRecentActivity({ assignedTo: employeeId, limit: 15 })
  ]);

  const eventIds = myEvents.map((event) => event.id);
  const mediaJobs = eventIds.length ? (await getMediaProcessingOverview({ eventIds })).jobs : [];

  return {
    summary: {
      activeTasks: aggregates.summary.activeTasks,
      dueToday: aggregates.summary.dueToday,
      overdue: aggregates.summary.overdue,
      inReview: aggregates.summary.inReview,
      changesRequested: aggregates.summary.changesRequested,
      completedThisWeek: aggregates.summary.completedThisWeek
    },
    currentTask,
    priorityQueue,
    changesRequested,
    myEvents,
    mediaJobs,
    upcomingDeadlines: bucketDeadlines(priorityQueue),
    notifications,
    announcements: listStudioAnnouncementsForEmployee(actor).slice(0, 5),
    recentActivity
  };
}
