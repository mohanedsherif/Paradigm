-- Async "Approve & Organize Event" jobs for the photographer review page.
-- photographer_tasks/media_files still live in the generic application_records
-- JSONB collection store (see dataStore.service.js), which is loaded into an
-- in-memory snapshot per process and has no unique-constraint capability, so
-- it cannot enforce "at most one active organize job per task". This table is
-- a real, first-class Postgres table used purely for that DB-level guarantee
-- and for persisted progress tracking; the review data itself is unaffected.
create table public.photographer_organization_jobs (
  id uuid primary key default gen_random_uuid(),
  task_id text not null,
  status text not null default 'QUEUED'
    check (status in ('QUEUED','ORGANIZING','PARTIAL_FAILURE','COMPLETE','FAILED','CANCELLED')),
  approved_only boolean not null default false,
  media_ids jsonb not null default '[]'::jsonb,
  total_approved integer not null default 0,
  processed integer not null default 0,
  succeeded integer not null default 0,
  failed integer not null default 0,
  error text,
  created_by text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- The actual concurrency guard: two concurrent inserts for the same task
-- while one job is still QUEUED/ORGANIZING race on this index — Postgres
-- lets exactly one succeed, the other gets a 23505 unique violation that the
-- service layer catches and turns into "return the existing active job".
create unique index photographer_organization_jobs_active_idx
  on public.photographer_organization_jobs(task_id)
  where status in ('QUEUED','ORGANIZING');

create index photographer_organization_jobs_task_idx
  on public.photographer_organization_jobs(task_id, created_at desc);

alter table public.photographer_organization_jobs enable row level security;
revoke all on table public.photographer_organization_jobs from anon, authenticated;
grant all on table public.photographer_organization_jobs to service_role;
