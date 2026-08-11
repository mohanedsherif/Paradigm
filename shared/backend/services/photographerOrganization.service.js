import { getDatabasePool } from '../db/client.js';
import { updateRows } from './dataStore.service.js';
import { accountManagerError, assertOwnedPhotographerTask } from './accountManagerPolicy.service.js';
import { recordAccountManagerAction } from './accountManagerActivity.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import {
  assertOrganizableTaskStatus,
  assertReviewableTask,
  resolveOrganizationCandidates,
  runPhotographerTaskOrganizationCore
} from './accountManagerCommercial.service.js';

function nowIso() { return new Date().toISOString(); }

function database() {
  const pool = getDatabasePool();
  if (!pool) throw accountManagerError('ORGANIZATION_QUEUE_UNAVAILABLE', 'Asynchronous event organization requires a configured database connection.', 503);
  return pool;
}

function mediaIdList(value) {
  return Array.isArray(value) ? [...new Set(value.filter((item) => item !== null && item !== undefined).map(String))] : [];
}

async function loadActiveJob(pool, taskId) {
  const { rows } = await pool.query(
    "select * from public.photographer_organization_jobs where task_id = $1 and status in ('QUEUED','ORGANIZING') order by created_at desc limit 1",
    [String(taskId)]
  );
  return rows[0] || null;
}

async function markJobFailed(pool, jobId, error) {
  await pool.query(
    "update public.photographer_organization_jobs set status = 'FAILED', error = $2, completed_at = now(), updated_at = now() where id = $1",
    [jobId, String(error?.message || error).slice(0, 500)]
  );
}

// Validates and queues an organization run without ever touching OneDrive in
// the request path. The partial unique index on photographer_organization_jobs
// (task_id where status in QUEUED/ORGANIZING) is the actual concurrency
// guard: a losing concurrent insert gets a 23505 here, and this function
// returns the winner's job instead of creating a second one.
export async function enqueuePhotographerTaskOrganization(actor, taskId, payload = {}, options = {}) {
  const task = assertReviewableTask(actor, taskId);
  assertOrganizableTaskStatus(task);
  const candidates = resolveOrganizationCandidates(task, payload, actor);
  const pool = database();

  let job;
  let created = true;
  try {
    const { rows } = await pool.query(
      `insert into public.photographer_organization_jobs
         (task_id, status, approved_only, media_ids, total_approved, created_by)
       values ($1, 'QUEUED', $2, $3::jsonb, $4, $5)
       returning *`,
      [String(task.id), payload.approvedOnly === true, JSON.stringify(mediaIdList(payload.mediaIds)), candidates.length, String(actor.id)]
    );
    job = rows[0];
  } catch (error) {
    if (error?.code !== '23505') throw error;
    job = await loadActiveJob(pool, task.id);
    created = false;
    if (!job) throw error;
  }

  if (created) {
    recordAccountManagerAction({
      actor,
      action: 'ACCOUNT_MANAGER_MEDIA_ORGANIZE_QUEUED',
      resourceType: 'photographer_tasks',
      resourceId: task.id,
      next: { jobId: job.id, totalApproved: job.total_approved },
      detail: `Queued organization of ${candidates.length} approved photography image(s).`
    });
    // Dispatched in-process rather than to the separate automation.worker.js
    // process: photographer_tasks/media_files live in dataStore.service.js's
    // per-process in-memory snapshot, which that worker process boots once
    // and never re-syncs (see its own "do not scale horizontally" warning).
    // Running the handler in the same process that just validated the review
    // state keeps reads/writes consistent; photographer_organization_jobs
    // itself is still a real Postgres table, so progress survives a crash
    // and the DB-level uniqueness guard above still holds across instances.
    // options.autoStart is test-only: it lets tests drive runQueuedOrganizationJob
    // explicitly and deterministically instead of racing this dispatch.
    if (options.autoStart !== false) {
      setImmediate(() => {
        runQueuedOrganizationJob(job.id, actor, options).catch((error) => {
          console.error('Photographer organization job failed unexpectedly.', { jobId: job.id, taskId: task.id, message: error?.message });
        });
      });
    }
  }

  return { jobId: job.id, status: job.status, created };
}

// The worker handler: claims a QUEUED row, re-derives candidates from live
// review state (not a stale enqueue-time snapshot), and delegates the actual
// move loop to runPhotographerTaskOrganizationCore — the same function the
// synchronous AM-owner route uses, so there is one implementation of the
// safety-critical logic. Exported so tests can invoke it directly instead of
// waiting on the setImmediate dispatch above.
export async function runQueuedOrganizationJob(jobId, actor, options = {}) {
  const pool = database();
  const claimed = await pool.query(
    "update public.photographer_organization_jobs set status = 'ORGANIZING', started_at = coalesce(started_at, now()), updated_at = now() where id = $1 and status = 'QUEUED' returning *",
    [jobId]
  );
  const job = claimed.rows[0];
  if (!job) return null;

  let task;
  try {
    task = assertReviewableTask(actor, job.task_id);
  } catch (error) {
    await markJobFailed(pool, jobId, error);
    return null;
  }

  let candidates;
  try {
    candidates = resolveOrganizationCandidates(task, { approvedOnly: job.approved_only, mediaIds: job.media_ids }, actor);
  } catch (error) {
    await markJobFailed(pool, jobId, error);
    return null;
  }

  updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'organizing', updatedAt: nowIso() });

  let result;
  try {
    result = await runPhotographerTaskOrganizationCore(task, candidates, {
      storageService: options.storageService || new OneDriveStorageService(),
      onProgress: async ({ total, processed, succeeded, failed }) => {
        await pool.query(
          'update public.photographer_organization_jobs set total_approved = $2, processed = $3, succeeded = $4, failed = $5, updated_at = now() where id = $1',
          [jobId, total, processed, succeeded, failed]
        );
      }
    });
  } catch (error) {
    await markJobFailed(pool, jobId, error);
    updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'completed_with_errors', updatedAt: nowIso() });
    recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_ORGANIZE_FAILED', resourceType: 'photographer_tasks', resourceId: task.id, next: { jobId, message: error?.message }, detail: 'Photography organization job failed before completing.' });
    return null;
  }

  const finalStatus = result.failed && result.organized ? 'PARTIAL_FAILURE' : result.failed ? 'FAILED' : 'COMPLETE';
  await pool.query(
    'update public.photographer_organization_jobs set status = $2, total_approved = $3, processed = $4, succeeded = $5, failed = $6, completed_at = now(), updated_at = now() where id = $1',
    [jobId, finalStatus, result.total, result.organized + result.failed + result.skipped, result.organized, result.failed]
  );
  const taskFinalStatus = result.failed ? 'completed_with_errors' : 'completed';
  updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: taskFinalStatus, completedAt: result.failed ? null : nowIso(), updatedAt: nowIso() });
  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_ORGANIZED', resourceType: 'photographer_tasks', resourceId: task.id, next: result, detail: `Organized ${result.organized} of ${result.total} approved photography image(s).` });
  return { jobId, status: finalStatus, ...result };
}

// Never leaks Graph error text/internal details — only counts and status.
export async function getPhotographerTaskOrganizationStatus(actor, taskId) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const pool = database();
  const { rows } = await pool.query('select * from public.photographer_organization_jobs where task_id = $1 order by created_at desc limit 1', [String(task.id)]);
  const job = rows[0];
  if (!job) return { status: 'IDLE', total: 0, processed: 0, succeeded: 0, failed: 0, startedAt: null, completedAt: null };
  return {
    jobId: job.id,
    status: job.status,
    total: job.total_approved,
    processed: job.processed,
    succeeded: job.succeeded,
    failed: job.failed,
    startedAt: job.started_at,
    completedAt: job.completed_at,
    hasError: Boolean(job.error)
  };
}
