import crypto from 'crypto';
import { getDatabasePool } from '../db/client.js';
import { env } from '../config/env.js';
import { getRequestContext } from '../middleware/requestContext.middleware.js';

const LEVELS = new Set(['DEBUG', 'INFO', 'WARN', 'ERROR', 'CRITICAL']);
const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|api[_-]?key|encryption|credential|private[_-]?key/i;
const QUERY_SECRET = /([?&](?:access_token|refresh_token|token|code|client_secret|api_key)=)[^&\s]+/gi;
let lastRetentionRun = 0;

function bounded(value, limit) {
  return String(value ?? '').replace(QUERY_SECRET, '$1[REDACTED]').slice(0, limit);
}

export function sanitizeLogValue(value, depth = 0) {
  if (value == null) return value;
  if (depth > 5) return '[TRUNCATED]';
  if (value instanceof Error) return { name: value.name, message: bounded(value.message, 4000) };
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeLogValue(item, depth + 1));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 100).map(([key, item]) => [
      key,
      SECRET_KEY.test(key) ? '[REDACTED]' : sanitizeLogValue(item, depth + 1)
    ]));
  }
  return typeof value === 'string' ? bounded(value, 4000) : value;
}

function toUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(value || '')) ? value : null;
}

function normalizedEntry(input = {}) {
  const context = getRequestContext();
  const error = input.error;
  const stack = error?.stack || input.stackTrace;
  return {
    id: input.logId || crypto.randomUUID(),
    level: LEVELS.has(String(input.level || '').toUpperCase()) ? String(input.level).toUpperCase() : 'ERROR',
    category: bounded(input.category || 'UNEXPECTED_EXCEPTION', 100),
    service: bounded(input.service || 'api', 100),
    action: bounded(input.action || 'unknown', 160),
    message: bounded(input.message || error?.message || 'Unexpected system event.', 4000),
    userId: toUuid(input.userId || input.user?.profileId || input.user?.id),
    userRole: bounded(input.userRole || input.user?.role || '', 80) || null,
    eventId: bounded(input.eventId, 160) || null,
    taskId: bounded(input.taskId, 160) || null,
    jobId: bounded(input.jobId, 160) || null,
    requestId: bounded(input.requestId || context.requestId, 128) || null,
    correlationId: bounded(input.correlationId || context.requestId, 128) || null,
    method: bounded(input.method, 16) || null,
    endpoint: bounded(input.endpoint, 500) || null,
    statusCode: Number.isInteger(Number(input.statusCode)) ? Number(input.statusCode) : null,
    workerName: bounded(input.workerName, 120) || null,
    integrationName: bounded(input.integrationName, 120) || null,
    errorMessage: bounded(input.errorMessage || error?.message, 4000) || null,
    stackTrace: stack ? bounded(stack, 12000) : null,
    metadata: sanitizeLogValue(input.metadata || {}),
    environment: bounded(input.environment || env.paradigmEnvironment || process.env.NODE_ENV || 'development', 50)
  };
}

async function applyRetention(db) {
  const now = Date.now();
  if (now - lastRetentionRun < 24 * 60 * 60 * 1000) return;
  lastRetentionRun = now;
  const days = Math.max(7, Math.min(3650, Number(process.env.SYSTEM_LOG_RETENTION_DAYS) || 90));
  await db.query(`delete from public.system_logs where occurred_at < now() - ($1 * interval '1 day')`, [days]);
}

export async function recordSystemLog(input) {
  const entry = normalizedEntry(input);
  const db = getDatabasePool();
  // Logging must never turn an otherwise useful response into an outage.
  if (!db) {
    console.error(JSON.stringify({ type: 'system_log', ...entry, stackTrace: entry.stackTrace || undefined }));
    return entry.id;
  }
  try {
    await db.query(`insert into public.system_logs
      (id, level, category, service, action, message, user_id, user_role, event_id, task_id, job_id, request_id, correlation_id, http_method, endpoint, status_code, worker_name, integration_name, error_message, stack_trace, metadata, environment)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::jsonb,$22)`, [
      entry.id, entry.level, entry.category, entry.service, entry.action, entry.message, entry.userId, entry.userRole,
      entry.eventId, entry.taskId, entry.jobId, entry.requestId, entry.correlationId, entry.method, entry.endpoint,
      entry.statusCode, entry.workerName, entry.integrationName, entry.errorMessage, entry.stackTrace,
      JSON.stringify(entry.metadata), entry.environment
    ]);
    await applyRetention(db);
  } catch (writeError) {
    // Avoid recursive database logging. The JSON console line remains consumable by platform log collection.
    console.error(JSON.stringify({ type: 'system_log_write_failed', logId: entry.id, message: sanitizeLogValue(writeError?.message) }));
  }
  return entry.id;
}

function categoryForError(error, fallback) {
  const fingerprint = `${error?.code || ''} ${error?.message || ''}`.toLowerCase();
  if (/postgres|database|\bsql\b|\b57p|\b235/.test(fingerprint)) return 'POSTGRESQL_ERROR';
  if (/graph|onedrive|microsoft|storage/.test(fingerprint)) return 'INTEGRATION_FAILURE';
  if (/yolo|cuda|grounding.dino/.test(fingerprint)) return 'YOLO_ERROR';
  if (/clip|embedding|openclip|semantic/.test(fingerprint)) return 'EMBEDDING_ERROR';
  if (/queue|bullmq|job/.test(fingerprint)) return 'QUEUE_ERROR';
  if (/upload/.test(fingerprint)) return 'UPLOAD_ERROR';
  if (/download/.test(fingerprint)) return 'DOWNLOAD_ERROR';
  if (/notification|email|mail/.test(fingerprint)) return 'NOTIFICATION_ERROR';
  return fallback;
}

export function systemLogFromError(error, req, overrides = {}) {
  const { category, service, action, message, metadata, ...extra } = overrides;
  return recordSystemLog({
    level: (error?.status || 500) >= 500 ? 'ERROR' : 'WARN',
    category: category || categoryForError(error, (error?.status || 500) >= 500 ? 'API_ERROR' : 'SECURITY'),
    service: service || 'api',
    action: action || 'request.failed',
    message: message || error?.message || 'Request failed',
    error,
    user: req?.user,
    method: req?.method,
    endpoint: req?.originalUrl?.split('?')[0],
    statusCode: error?.status || 500,
    metadata: { code: error?.code || null, ...(metadata || {}) },
    ...extra
  });
}

function pagination(query = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize || query.limit, 10) || 50));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function buildFilters(query, params) {
  const where = [];
  const add = (field, value) => { if (String(value || '').trim()) { params.push(String(value).trim()); where.push(`${field} = $${params.length}`); } };
  const addDate = (value, operator) => {
    if (!value) return;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) { const error = new Error('Invalid date filter.'); error.status = 400; error.expose = true; throw error; }
    params.push(date.toISOString()); where.push(`occurred_at ${operator} $${params.length}`);
  };
  addDate(query.from, '>='); addDate(query.to, '<=');
  add('level', query.level); add('service', query.service); add('category', query.category); add('event_id', query.eventId); add('job_id', query.jobId); add('request_id', query.requestId); add('integration_name', query.integration);
  if (query.statusCode) { params.push(Number(query.statusCode)); where.push(`status_code = $${params.length}`); }
  if (query.user) { params.push(`%${String(query.user).trim()}%`); where.push(`(p.email ilike $${params.length} or concat_ws(' ', p.first_name, p.last_name) ilike $${params.length} or l.user_id::text = $${params.length})`); }
  if (query.search) { params.push(`%${String(query.search).trim()}%`); where.push(`(l.id::text ilike $${params.length} or l.request_id ilike $${params.length} or l.job_id ilike $${params.length} or l.event_id ilike $${params.length} or l.message ilike $${params.length} or l.error_message ilike $${params.length})`); }
  return where.length ? `where ${where.join(' and ')}` : '';
}

const baseSelect = `select l.id as "logId", l.occurred_at as timestamp, l.level, l.category, l.service, l.action, l.message,
  l.user_id as "userId", l.user_role as "userRole", coalesce(nullif(concat_ws(' ', p.first_name, p.last_name), ''), p.email) as "userName",
  l.event_id as "eventId", l.task_id as "taskId", l.job_id as "jobId", l.request_id as "requestId", l.correlation_id as "correlationId",
  l.http_method as "method", l.endpoint, l.status_code as "statusCode", l.worker_name as "workerName", l.integration_name as "integrationName",
  l.error_message as "errorMessage", l.stack_trace as "stackTrace", l.metadata, l.environment
  from public.system_logs l left join public.profiles p on p.id = l.user_id`;

export async function listSystemLogs(query) {
  const db = getDatabasePool();
  if (!db) { const error = new Error('System log database is unavailable.'); error.status = 503; error.code = 'SYSTEM_LOG_DATABASE_UNAVAILABLE'; throw error; }
  const { page, pageSize, offset } = pagination(query);
  const params = [];
  const where = buildFilters(query, params);
  const count = await db.query(`select count(*)::int as total from public.system_logs l left join public.profiles p on p.id = l.user_id ${where}`, params);
  params.push(pageSize, offset);
  const { rows } = await db.query(`${baseSelect} ${where} order by l.occurred_at desc, l.id desc limit $${params.length - 1} offset $${params.length}`, params);
  return { items: rows, pagination: { page, pageSize, total: count.rows[0]?.total || 0, totalPages: Math.ceil((count.rows[0]?.total || 0) / pageSize) } };
}

export async function getSystemLog(logId) {
  const db = getDatabasePool();
  const { rows } = await db.query(`${baseSelect} where l.id = $1`, [logId]);
  if (!rows[0]) { const error = new Error('System log entry not found.'); error.status = 404; error.expose = true; throw error; }
  return rows[0];
}

export async function getSystemLogSummary() {
  const db = getDatabasePool();
  const { rows } = await db.query(`select
    count(*) filter (where level in ('ERROR','CRITICAL') and occurred_at >= date_trunc('day', now()))::int as "errorsToday",
    count(*) filter (where level = 'WARN' and occurred_at >= date_trunc('day', now()))::int as "warningsToday",
    count(*) filter (where level = 'CRITICAL' and occurred_at >= now() - interval '24 hours')::int as "criticalErrors",
    count(*) filter (where integration_name is not null and level in ('ERROR','CRITICAL') and occurred_at >= now() - interval '24 hours')::int as "failedIntegrations",
    count(*) filter (where worker_name is not null and level in ('ERROR','CRITICAL') and occurred_at >= now() - interval '24 hours')::int as "failedBackgroundJobs"
    from public.system_logs`);
  const issues = await db.query(`${baseSelect} where l.category in ('AUTHENTICATION','SECURITY') and l.level in ('WARN','ERROR','CRITICAL') order by l.occurred_at desc limit 5`);
  return { ...(rows[0] || {}), recentSecurityIssues: issues.rows };
}

export async function exportSystemLogs(query) {
  const db = getDatabasePool();
  const params = [];
  const where = buildFilters(query, params);
  // Export is intentionally bounded; operators can narrow dates and run several exports.
  const { rows } = await db.query(`${baseSelect} ${where} order by l.occurred_at desc, l.id desc limit 10000`, params);
  return rows;
}
