import { getDatabasePool } from '../db/client.js';
import { recordSystemLog, sanitizeLogValue } from './systemLog.service.js';
import { writeAuditLog } from '../db/repositories/audit.repository.js';
import { runQueuedOrganizationJob } from './photographerOrganization.service.js';

const SOURCES = new Set(['automation', 'media', 'organization']);
const ACTIVE = new Set(['QUEUED', 'SCHEDULED', 'PROCESSING', 'RETRYING']);

function database() {
  const pool = getDatabasePool();
  if (!pool) { const error = new Error('Central queue monitoring requires PostgreSQL.'); error.status = 503; error.code = 'SYSTEM_QUEUE_DATABASE_UNAVAILABLE'; throw error; }
  return pool;
}
function error(message, status = 400, code = 'SYSTEM_QUEUE_INVALID') { const value = new Error(message); value.status = status; value.code = code; value.expose = true; return value; }
function jobRef(source, id) { return `${source}:${id}`; }
function parseJobRef(value) { const [source, ...parts] = String(value || '').split(':'); const id = parts.join(':'); if (!SOURCES.has(source) || !id) throw error('Invalid job reference.', 404, 'SYSTEM_QUEUE_JOB_NOT_FOUND'); return { source, id }; }
function pagination(query = {}) { const page = Math.max(1, Number.parseInt(query.page, 10) || 1); const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize, 10) || 50)); return { page, pageSize, offset: (page - 1) * pageSize }; }

// This common shape is the central architecture boundary: disparate durable
// stores remain owners of execution semantics, while IT receives one queue.
const unifiedJobs = `
  select 'automation'::text as source, a.id::text as id, a.job_type as "jobType", 'automation'::text as "queueName",
    case a.status when 'PENDING' then case when a.scheduled_for > now() then 'SCHEDULED' else 'QUEUED' end else a.status::text end as status,
    a.priority, case when a.status = 'COMPLETED' then 100 else a.progress end as progress, a.created_at as "createdAt", a.scheduled_for as "scheduledAt", a.started_at as "startedAt", a.completed_at as "completedAt",
    a.requested_by::text as "userId", a.entity_id::text as "entityId", a.entity_type as "entityType", a.locked_by as "workerId", a.worker_name as "workerName",
    a.attempt_count as attempts, a.max_attempts as "maxAttempts", coalesce(a.next_retry_at, case when a.status = 'RETRYING' then a.scheduled_for end) as "nextRetryAt",
    null::text as "errorCode", a.last_error as "sanitizedError", a.payload as metadata, a.correlation_id as "correlationId"
  from public.automation_jobs a
  union all
  select 'media', m.id::text, m.job_type, 'media-processing',
    case m.status when 'RUNNING' then 'PROCESSING' when 'DEAD' then 'FAILED' else m.status end,
    50::smallint, case when m.status = 'COMPLETED' then 100 else 0 end, m.created_at, m.next_attempt_at, m.locked_at, case when m.status = 'COMPLETED' then m.updated_at end,
    media.uploaded_by::text, media.event_id::text, 'media'::text, m.locked_by, 'media-processor'::text,
    m.attempts, m.max_attempts, case when m.status in ('QUEUED','RUNNING') then m.next_attempt_at end, null::text, m.last_error,
    jsonb_build_object('mediaId', m.media_id::text, 'eventId', media.event_id::text, 'fileName', media.file_name, 'taskId', media.metadata->>'photographerTaskId'),
    null::text
  from public.media_processing_jobs m join public.media media on media.id = m.media_id
  union all
  select 'organization', o.id::text, 'ORGANIZE_EVENT_MEDIA', 'onedrive-organization',
    case o.status when 'ORGANIZING' then 'PROCESSING' when 'COMPLETE' then 'COMPLETED' when 'PARTIAL_FAILURE' then 'FAILED' else o.status end,
    60::smallint, case when o.total_approved > 0 then least(100, round((o.processed::numeric / o.total_approved) * 100)::int) else 0 end::smallint,
    o.created_at, o.created_at, o.started_at, o.completed_at, null::text, o.task_id, 'photographer_task'::text, null::text, 'organization-dispatcher'::text,
    1, 3, null::timestamptz, null::text, o.error,
    jsonb_build_object('taskId', o.task_id, 'mediaIds', o.media_ids, 'approvedOnly', o.approved_only, 'total', o.total_approved, 'processed', o.processed, 'succeeded', o.succeeded, 'failed', o.failed), null::text
  from public.photographer_organization_jobs o`;

function buildFilters(query, params) {
  const clauses = [];
  const add = (column, value) => { if (String(value || '').trim()) { params.push(String(value).trim()); clauses.push(`${column} = $${params.length}`); } };
  add('status', query.status); add('"queueName"', query.queue); add('"jobType"', query.jobType); add('"workerName"', query.worker);
  if (query.failed === 'true') clauses.push(`status = 'FAILED'`);
  if (query.retrying === 'true') clauses.push(`status = 'RETRYING'`);
  if (query.eventId) { params.push(String(query.eventId)); clauses.push(`(metadata->>'eventId' = $${params.length} or "entityId" = $${params.length})`); }
  if (query.user) { params.push(String(query.user)); clauses.push(`"userId" = $${params.length}`); }
  if (query.date) { const date = new Date(query.date); if (Number.isNaN(date.getTime())) throw error('Invalid date filter.'); params.push(date.toISOString().slice(0, 10)); clauses.push(`"createdAt"::date = $${params.length}::date`); }
  if (query.search) { params.push(`%${String(query.search).trim()}%`); clauses.push(`(id ilike $${params.length} or "entityId" ilike $${params.length} or metadata::text ilike $${params.length} or "correlationId" ilike $${params.length})`); }
  return clauses.length ? `where ${clauses.join(' and ')}` : '';
}

function toJob(row) {
  const duration = row.startedAt ? Math.max(0, Date.parse(row.completedAt || new Date().toISOString()) - Date.parse(row.startedAt)) : null;
  return { ...row, jobId: jobRef(row.source, row.id), durationMs: duration, metadata: sanitizeLogValue(row.metadata || {}), isStuck: row.status === 'PROCESSING' && Date.parse(row.startedAt || 0) < Date.now() - 30 * 60 * 1000 };
}

export async function listSystemQueue(query = {}) {
  const db = database(); const { page, pageSize, offset } = pagination(query); const params = []; const where = buildFilters(query, params);
  const count = await db.query(`with jobs as (${unifiedJobs}) select count(*)::int as total from jobs ${where}`, params);
  params.push(pageSize, offset);
  const { rows } = await db.query(`with jobs as (${unifiedJobs}) select * from jobs ${where} order by "createdAt" desc, id desc limit $${params.length - 1} offset $${params.length}`, params);
  const total = count.rows[0]?.total || 0;
  return { items: rows.map(toJob), pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}

export async function getSystemQueueSummary() {
  const db = database();
  const { rows } = await db.query(`with jobs as (${unifiedJobs}) select
    count(*) filter (where status = 'PROCESSING')::int as "processingNow", count(*) filter (where status in ('QUEUED','SCHEDULED'))::int as "queuedJobs",
    count(*) filter (where status = 'COMPLETED' and "completedAt" >= date_trunc('day', now()))::int as "completedToday",
    count(*) filter (where status = 'FAILED' and coalesce("completedAt", "createdAt") >= date_trunc('day', now()))::int as "failedToday",
    count(*) filter (where status = 'RETRYING')::int as retrying,
    coalesce(round(avg(extract(epoch from ("completedAt" - "startedAt")) * 1000) filter (where status = 'COMPLETED' and "startedAt" is not null)), 0)::int as "averageProcessingMs",
    count(*) filter (where status = 'PROCESSING' and "startedAt" < now() - interval '30 minutes')::int as "stuckJobs"
    from jobs`);
  const workers = await getSystemWorkers();
  return { ...(rows[0] || {}), activeWorkers: workers.filter((worker) => worker.status === 'ONLINE').length, unhealthyWorkers: workers.filter((worker) => worker.status !== 'ONLINE').length, workers };
}

export async function getSystemWorkers() {
  const db = database();
  const { rows } = await db.query(`with latest_worker_heartbeat as (
    select distinct on (worker_name) worker_name, instance_id, last_seen_at, status
    from public.worker_heartbeats
    order by worker_name, last_seen_at desc
  ) select h.worker_name as "workerName", h.instance_id as "workerId", h.last_seen_at as "lastHeartbeat", h.status as "reportedStatus",
    case when h.last_seen_at >= now() - interval '90 seconds' then 'ONLINE' else 'OFFLINE' end as status,
    (select count(*)::int from public.automation_jobs j where j.locked_by = h.instance_id and j.status = 'PROCESSING') as "currentJobs",
    (select count(*)::int from public.automation_jobs j where j.worker_name = h.worker_name and j.status = 'COMPLETED') as "completedJobs",
    (select count(*)::int from public.automation_jobs j where j.worker_name = h.worker_name and j.status = 'FAILED') as "failedJobs"
    from latest_worker_heartbeat h order by h.last_seen_at desc`);
  return rows;
}

export async function getSystemQueueJob(reference) {
  const db = database(); const { source, id } = parseJobRef(reference);
  const { rows } = await db.query(`with jobs as (${unifiedJobs}) select * from jobs where source = $1 and id = $2`, [source, id]);
  if (!rows[0]) throw error('Queue job not found.', 404, 'SYSTEM_QUEUE_JOB_NOT_FOUND');
  const job = toJob(rows[0]);
  const lifecycle = source === 'automation'
    ? (await db.query(`select id, level, message, metadata, created_at as timestamp from public.automation_logs where job_id = $1 order by created_at asc`, [id])).rows
    : [];
  const logs = (await db.query(`select id as "logId", occurred_at as timestamp, level, category, service, action, message, request_id as "requestId" from public.system_logs where job_id = $1 order by occurred_at desc limit 50`, [id])).rows;
  return { ...job, dependencies: job.metadata?.dependencies || [], lifecycle, logs };
}

async function audit(actor, action, reference, next = {}) {
  const { source, id } = parseJobRef(reference);
  try { await writeAuditLog({ actorUserId: actor.profileId || actor.id, action, entityType: `queue_${source}`, entityId: id, newValues: sanitizeLogValue(next) }); } catch { /* System log below is durable when audit table is unavailable. */ }
  await recordSystemLog({ level: 'INFO', category: 'AUDIT', service: 'queue-admin', action, message: 'Super Admin performed a queue administrative action.', user: actor, jobId: id, metadata: { reference, ...next } });
}

export async function retrySystemQueueJob(reference, actor) {
  const db = database(); const { source, id } = parseJobRef(reference);
  if (source === 'automation') {
    const { rows } = await db.query(`update public.automation_jobs set status = 'PENDING', scheduled_for = now(), next_retry_at = null, last_error = null, locked_at = null, locked_by = null, completed_at = null, updated_at = now() where id = $1 and status in ('FAILED','CANCELLED','RETRYING') returning id`, [id]);
    if (!rows[0]) throw error('Only failed, cancelled, or retrying jobs can be retried.', 409, 'SYSTEM_QUEUE_NOT_RETRYABLE');
    await db.query(`insert into public.automation_logs(job_id, level, message, metadata) values ($1,'INFO','Retried by Super Admin.', $2::jsonb)`, [id, JSON.stringify({ actorId: actor.profileId || actor.id })]);
  } else if (source === 'media') {
    const { rows } = await db.query(`update public.media_processing_jobs set status = 'QUEUED', next_attempt_at = now(), locked_at = null, locked_by = null, last_error = null, updated_at = now() where id = $1 and status in ('FAILED','DEAD','CANCELLED') returning id`, [id]);
    if (!rows[0]) throw error('Only failed or cancelled media jobs can be retried.', 409, 'SYSTEM_QUEUE_NOT_RETRYABLE');
  } else {
    const { rows } = await db.query(`update public.photographer_organization_jobs set status = 'QUEUED', error = null, started_at = null, completed_at = null, updated_at = now() where id = $1 and status in ('FAILED','PARTIAL_FAILURE','CANCELLED') returning id`, [id]);
    if (!rows[0]) throw error('Only failed organization jobs can be retried.', 409, 'SYSTEM_QUEUE_NOT_RETRYABLE');
    setImmediate(() => { runQueuedOrganizationJob(id, actor).catch((jobError) => void recordSystemLog({ level: 'ERROR', category: 'QUEUE_ERROR', service: 'organization-dispatcher', action: 'job.retry_failed', message: 'Retried organization job failed.', error: jobError, user: actor, jobId: id, workerName: 'organization-dispatcher' })); });
  }
  await audit(actor, 'system.queue.retry', reference, { source });
  return getSystemQueueJob(reference);
}

export async function cancelSystemQueueJob(reference, actor) {
  const db = database(); const { source, id } = parseJobRef(reference); let changed;
  if (source === 'automation') changed = await db.query(`update public.automation_jobs set status = 'CANCELLED', completed_at = now(), locked_at = null, locked_by = null, updated_at = now() where id = $1 and status in ('PENDING','RETRYING') returning id`, [id]);
  else if (source === 'media') changed = await db.query(`update public.media_processing_jobs set status = 'CANCELLED', updated_at = now() where id = $1 and status = 'QUEUED' returning id`, [id]);
  else changed = await db.query(`update public.photographer_organization_jobs set status = 'CANCELLED', completed_at = now(), updated_at = now() where id = $1 and status = 'QUEUED' returning id`, [id]);
  if (!changed.rows[0]) throw error('This job cannot be safely cancelled after processing has started.', 409, 'SYSTEM_QUEUE_NOT_CANCELLABLE');
  await audit(actor, 'system.queue.cancel', reference, { source });
  return getSystemQueueJob(reference);
}
