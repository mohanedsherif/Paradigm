import crypto from 'node:crypto';
import { getDatabasePool } from '../db/client.js';

function database() { const pool = getDatabasePool(); if (!pool) throw new Error('DATABASE_URL is required for automation workers.'); return pool; }
function backoff(attempt) { return Math.min(3600, 30 * (2 ** Math.max(0, attempt - 1))); }

export async function enqueueAutomationJob({ jobType, entityType = null, entityId = null, payload = {}, scheduledFor = new Date(), maxAttempts = 3, idempotencyKey, priority = 50, requestedBy = null, correlationId = null }) {
  if (!jobType || !idempotencyKey) throw new Error('jobType and idempotencyKey are required.');
  const { rows } = await database().query(`insert into public.automation_jobs (job_type,entity_type,entity_id,payload,scheduled_for,max_attempts,idempotency_key,priority,requested_by,correlation_id)
    values ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10) on conflict (idempotency_key) do update set scheduled_for = least(public.automation_jobs.scheduled_for, excluded.scheduled_for), updated_at = now()
    returning *`, [jobType, entityType, entityId, JSON.stringify(payload), scheduledFor, maxAttempts, idempotencyKey, Math.min(100, Math.max(1, Number(priority) || 50)), requestedBy, correlationId]);
  return rows[0];
}

export async function claimDueJob(workerId) {
  const { rows } = await database().query(`with candidate as (
    select id from public.automation_jobs where status in ('PENDING','RETRYING') and scheduled_for <= now() order by priority desc, scheduled_for for update skip locked limit 1
  ) update public.automation_jobs job set status = 'PROCESSING', started_at = coalesce(started_at, now()), locked_at = now(), locked_by = $1, worker_name = split_part($1, '-', 1), attempt_count = attempt_count + 1, updated_at = now()
  from candidate where job.id = candidate.id returning job.*`, [workerId]);
  return rows[0] || null;
}

export async function completeJob(jobId, message = 'Completed') {
  await database().query("update public.automation_jobs set status = 'COMPLETED', progress = 100, completed_at = now(), locked_at = null, locked_by = null, updated_at = now() where id = $1", [jobId]);
  await database().query("insert into public.automation_logs (job_id,level,message) values ($1,'INFO',$2)", [jobId, message]);
}

export async function failJob(job, error) {
  const retry = job.attempt_count < job.max_attempts; const status = retry ? 'RETRYING' : 'FAILED'; const scheduledFor = new Date(Date.now() + backoff(job.attempt_count) * 1000);
  await database().query(`update public.automation_jobs set status = $2, scheduled_for = $3, next_retry_at = case when $2 = 'RETRYING' then $3 else null end, last_error = $4, locked_at = null, locked_by = null, updated_at = now() where id = $1`, [job.id, status, scheduledFor, String(error?.message || error).slice(0, 500)]);
  await database().query("insert into public.automation_logs (job_id,level,message) values ($1,'ERROR',$2)", [job.id, String(error?.message || error).slice(0, 500)]);
}

export async function heartbeat(workerName, instanceId, status = 'HEALTHY') {
  await database().query(`insert into public.worker_heartbeats (worker_name,instance_id,last_seen_at,status) values ($1,$2,now(),$3)
    on conflict (worker_name,instance_id) do update set last_seen_at = now(), status = excluded.status`, [workerName, instanceId, status]);
}

export function newWorkerId() { return `${process.env.HOSTNAME || 'worker'}-${crypto.randomUUID()}`; }
