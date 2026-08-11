-- Central monitoring extends the durable automation queue; it does not create
-- a second execution queue. The monitoring service normalises this table with
-- media_processing_jobs and photographer_organization_jobs at read time.
alter table public.automation_jobs
  add column if not exists priority smallint not null default 50 check (priority between 1 and 100),
  add column if not exists progress smallint not null default 0 check (progress between 0 and 100),
  add column if not exists requested_by uuid references public.profiles(id) on delete set null,
  add column if not exists correlation_id text,
  add column if not exists worker_name text,
  add column if not exists next_retry_at timestamptz;

-- A cancellation state is needed for safe operator cancellation before a job
-- is claimed. Existing worker queries only claim PENDING/RETRYING rows.
alter table public.media_processing_jobs drop constraint if exists media_processing_jobs_status_check;
alter table public.media_processing_jobs add constraint media_processing_jobs_status_check
  check (status in ('QUEUED','RUNNING','COMPLETED','FAILED','DEAD','CANCELLED'));

create index if not exists automation_jobs_monitoring_idx on public.automation_jobs (status, created_at desc);
create index if not exists automation_jobs_correlation_idx on public.automation_jobs (correlation_id, created_at desc) where correlation_id is not null;
create index if not exists worker_heartbeats_monitoring_idx on public.worker_heartbeats (last_seen_at desc);

insert into public.permissions (key, description) values
  ('system.queue.read', 'Read the central processing queue'),
  ('system.queue.retry', 'Retry failed processing jobs'),
  ('system.queue.cancel', 'Cancel safe processing jobs'),
  ('system.workers.read', 'Read worker health')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in ('system.queue.read', 'system.queue.retry', 'system.queue.cancel', 'system.workers.read')
where r.key = 'super_admin'
on conflict do nothing;
