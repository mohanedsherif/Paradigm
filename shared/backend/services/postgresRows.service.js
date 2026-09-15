import { getDatabasePool } from '../db/client.js';

const tableNames = new Set([
  'users', 'sessions', 'departments', 'tasks', 'task_messages', 'comments', 'requests', 'studies',
  'clients', 'events', 'categories', 'event_categories', 'event_assignments', 'event_brief_attachments',
  'storage_operations', 'photo_update_requests', 'approval_history', 'event_references', 'record_history',
  'documents', 'catering_services', 'app_settings', 'notifications', 'user_preferences',
  'notification_preferences', 'announcements', 'announcement_audiences', 'announcement_recipients',
  'audit_log', 'folders', 'assets', 'tags', 'sync_jobs',
  'studio_task_versions', 'studio_media_files', 'studio_activity_logs', 'studio_tickets',
  'studio_ticket_messages', 'studio_event_assignments', 'studio_task_categories', 'studio_upload_batches',
  'studio_media_assets', 'studio_media_versions', 'studio_media_metadata', 'studio_pr_packages',
  'studio_pr_package_versions', 'studio_pr_package_items', 'studio_review_requests',
  'studio_review_comments', 'studio_internal_notes', 'event_area_categories', 'work_submissions',
  'work_submission_categories', 'work_submission_files', 'submission_reviews',
  'submission_review_comments', 'storage_connections', 'storage_folders', 'storage_items',
  'event_storage_folders', 'photographer_upload_requests', 'photographer_submissions', 'media_files',
  'graph_upload_sessions', 'storage_sync_state', 'storage_audit_logs', 'storage_events',
  'account_manager_assignments', 'account_manager_task_status_history', 'account_manager_announcements',
  'account_manager_announcement_recipients', 'studio_announcements', 'studio_announcement_recipients',
  'studio_announcement_reads',
  'studio_requests', 'studio_request_categories', 'shared_request_messages', 'request_conversations',
  'request_conversation_members', 'request_messages', 'request_message_attachments', 'request_status_history', 'package_feedback',
  'photo_update_items', 'photographer_tasks', 'photographer_task_messages', 'photography_categories',
  'photography_deliveries', 'photography_change_requests', 'photography_change_items', 'proposals',
  'proposal_media_items', 'task_attachments', 'omi_connections', 'omi_sync_runs', 'meeting_sessions',
  'meeting_transcript_segments', 'meeting_summaries', 'extracted_requirements',
  'extracted_action_items', 'meeting_reviews', 'meeting_recordings', 'meeting_reports',
  'proposed_calendar_items', 'client_knowledge', 'integration_audit_logs', 'omi_webhook_events',
  'account_manager_admin_dashboard_snapshots', 'account_manager_team_performance_snapshots',
  'user_onboarding_progress'
]);

const rowsByTable = new Map([...tableNames].map((name) => [name, []]));
const nextIds = new Map([...tableNames].map((name) => [name, 1]));
const storage = new Map();
let writeChain = Promise.resolve();

function failure(code, message, status = 500) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  return error;
}

function database() {
  const pool = getDatabasePool();
  if (!pool) throw failure('DATABASE_UNAVAILABLE', 'PostgreSQL persistence is required in production.', 503);
  return pool;
}

function assertTable(table) {
  if (!tableNames.has(table)) throw failure('TABLE_NOT_FOUND', `Unknown table: ${table}`, 404);
}

function recordKey(row) {
  if (row.id === undefined || row.id === null || row.id === '') {
    throw failure('INVALID_RECORD_ID', 'PostgreSQL workflow records require an id.');
  }
  return String(row.id);
}

function enqueue(work) {
  writeChain = writeChain.then(work, work);
  // The request write barrier observes this rejection. This handler prevents a
  // process-level unhandled-rejection race before the response is finalized.
  writeChain.catch(() => {});
}

function enqueueUpsert(table, row) {
  const key = recordKey(row);
  const payload = JSON.stringify(row);
  enqueue(() => database().query(
    `insert into public.application_records (collection, record_key, data)
     values ($1, $2, $3::jsonb)
     on conflict (collection, record_key) do update
       set data = excluded.data, updated_at = now()`,
    [table, key, payload]
  ));
}

function normalizeValue(value) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (value !== '' && !Number.isNaN(Number(value))) return Number(value);
  return value;
}

function applyFilters(rows, filters = []) {
  return filters.reduce((filtered, filter) => {
    const expected = normalizeValue(filter.value);
    if (filter.op === 'ilike') {
      const needle = String(filter.value || '').replaceAll('%', '').toLowerCase();
      return filtered.filter((row) => String(row[filter.column] || '').toLowerCase().includes(needle));
    }
    return filtered.filter((row) => row[filter.column] === expected);
  }, rows);
}

function selectColumns(rows, columns) {
  if (!columns || columns === '*') return rows;
  const wanted = columns.split(',').map((column) => column.trim()).filter(Boolean);
  return rows.map((row) => Object.fromEntries(wanted.map((column) => [column, row[column]])));
}

// WARNING: this loads every row into an in-memory snapshot ONCE, at boot, and
// nothing here ever re-syncs it from Postgres afterward. Every read/write
// below is served from that snapshot, not a live query. Running more than one
// process against the same database (a second web replica, a rolling-deploy
// overlap, or a worker process) WILL diverge silently — a write made by one
// process is invisible to another until it restarts, and concurrent writes to
// the same row are last-write-wins with no merge. Do not scale this service
// horizontally, and do not add a second consumer of these exports, until this
// is re-architected to read/write through Postgres directly. See
// PRODUCTION_READINESS_REVIEW.md, finding B2.
export async function initializePostgresRows() {
  const pool = database();
  const [records, objects] = await Promise.all([
    pool.query('select collection, data from public.application_records order by collection, created_at, record_key'),
    pool.query('select bucket, object_path, payload from public.application_storage_objects')
  ]);
  for (const { collection, data } of records.rows) {
    if (!tableNames.has(collection)) continue;
    rowsByTable.get(collection).push(data);
    const numericId = Number(data?.id);
    if (Number.isSafeInteger(numericId)) nextIds.set(collection, Math.max(nextIds.get(collection), numericId + 1));
  }
  for (const row of objects.rows) storage.set(`${row.bucket}/${row.object_path}`, row.payload);
}

export async function flushDataStoreWrites() {
  await writeChain;
}

export function listRows(table, query = {}) {
  assertTable(table);
  const source = rowsByTable.get(table);
  let rows = applyFilters([...source], query.filters);
  const count = rows.length;
  if (query.order?.column) {
    const { column, ascending = true } = query.order;
    rows.sort((a, b) => ((a[column] ?? '') > (b[column] ?? '') ? 1 : (a[column] ?? '') < (b[column] ?? '') ? -1 : 0) * (ascending ? 1 : -1));
  }
  if (Number.isInteger(query.from) && Number.isInteger(query.to)) rows = rows.slice(query.from, query.to + 1);
  else if (Number.isInteger(query.limit)) rows = rows.slice(0, query.limit);
  rows = selectColumns(rows, query.columns);
  return { data: query.single ? rows[0] || null : rows, count: query.count ? count : undefined };
}

export function insertRows(table, input) {
  assertTable(table);
  const now = new Date().toISOString();
  const created = (Array.isArray(input) ? input : [input]).map((row) => {
    const id = row.id ?? nextIds.get(table);
    const numericId = Number(id);
    if (Number.isSafeInteger(numericId)) nextIds.set(table, Math.max(nextIds.get(table), numericId + 1));
    const result = { id, created_at: row.created_at || now, ...row, id };
    rowsByTable.get(table).push(result);
    enqueueUpsert(table, result);
    return result;
  });
  return { data: created };
}

export function updateRows(table, filters, patch) {
  assertTable(table);
  const now = new Date().toISOString();
  const updated = [];
  const rows = rowsByTable.get(table);
  for (let index = 0; index < rows.length; index += 1) {
    if (!applyFilters([rows[index]], filters).length) continue;
    rows[index] = { ...rows[index], ...patch, id: rows[index].id, updated_at: patch.updated_at || now };
    updated.push(rows[index]);
    enqueueUpsert(table, rows[index]);
  }
  return { data: updated };
}

export function deleteRows(table, filters) {
  assertTable(table);
  const removed = [];
  const kept = rowsByTable.get(table).filter((row) => {
    if (!applyFilters([row], filters).length) return true;
    removed.push(row);
    return false;
  });
  rowsByTable.set(table, kept);
  for (const row of removed) {
    enqueue(() => database().query(
      'delete from public.application_records where collection = $1 and record_key = $2',
      [table, recordKey(row)]
    ));
  }
  return { data: removed };
}

export function upsertRow(table, row, key = 'key') {
  assertTable(table);
  const existing = rowsByTable.get(table).find((candidate) => candidate[key] === row[key]);
  if (!existing) return insertRows(table, row);
  return updateRows(table, [{ column: 'id', value: existing.id }], row);
}

export function saveStorageObject(bucket, objectPath, payload) {
  const value = { bucket, path: objectPath, ...payload, updated_at: new Date().toISOString() };
  storage.set(`${bucket}/${objectPath}`, value);
  enqueue(() => database().query(
    `insert into public.application_storage_objects (bucket, object_path, payload)
     values ($1, $2, $3::jsonb) on conflict (bucket, object_path) do update
       set payload = excluded.payload, updated_at = now()`,
    [bucket, objectPath, JSON.stringify(value)]
  ));
  return { path: objectPath, publicUrl: `/api/storage/${encodeURIComponent(bucket)}/${encodeURIComponent(objectPath)}` };
}

export function getStorageObject(bucket, objectPath) {
  return storage.get(`${bucket}/${objectPath}`) || null;
}

export function removeStorageObjects(bucket, paths) {
  for (const objectPath of paths) storage.delete(`${bucket}/${objectPath}`);
  enqueue(() => database().query(
    'delete from public.application_storage_objects where bucket = $1 and object_path = any($2::text[])',
    [bucket, paths]
  ));
  return { data: paths };
}
