-- Phase 3 persistent automation infrastructure. Workers claim jobs atomically;
-- no browser timer or in-memory queue is part of the delivery contract.
create type public.automation_job_status as enum ('PENDING','PROCESSING','COMPLETED','FAILED','RETRYING','CANCELLED');
create type public.notification_channel as enum ('IN_APP','EMAIL');
create type public.notification_delivery_status as enum ('PENDING','PROCESSING','SENT','FAILED','SKIPPED','CANCELLED');

create table public.automation_jobs (
  id uuid primary key default gen_random_uuid(), job_type text not null, entity_type text, entity_id uuid,
  payload jsonb not null default '{}'::jsonb, idempotency_key text not null unique,
  scheduled_for timestamptz not null default now(), started_at timestamptz, completed_at timestamptz,
  status public.automation_job_status not null default 'PENDING', attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 20), last_error text,
  locked_by text, locked_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.automation_logs (
  id uuid primary key default gen_random_uuid(), job_id uuid references public.automation_jobs(id) on delete cascade,
  level text not null check (level in ('INFO','WARNING','ERROR')), message text not null, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(), notification_id uuid not null references public.notifications(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade, channel public.notification_channel not null,
  status public.notification_delivery_status not null default 'PENDING', attempt_count integer not null default 0 check (attempt_count >= 0), sent_at timestamptz, failed_at timestamptz, error_code text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (notification_id, channel)
);
create table public.reminders (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
  entity_type text not null, entity_id uuid not null, reminder_type text not null, scheduled_for timestamptz not null,
  status text not null default 'SCHEDULED' check (status in ('SCHEDULED','SENT','CANCELLED','FAILED')), notification_id uuid references public.notifications(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique (user_id, entity_type, entity_id, reminder_type, scheduled_for)
);
create table public.worker_heartbeats (
  worker_name text not null, instance_id text not null, last_seen_at timestamptz not null default now(), status text not null default 'HEALTHY', primary key (worker_name, instance_id)
);

create index automation_jobs_due_idx on public.automation_jobs(status, scheduled_for) where status in ('PENDING','RETRYING');
create index notification_deliveries_status_idx on public.notification_deliveries(status, created_at);
create index reminders_due_idx on public.reminders(status, scheduled_for) where status = 'SCHEDULED';
create index automation_logs_job_idx on public.automation_logs(job_id, created_at desc);

alter table public.automation_jobs enable row level security;
alter table public.automation_logs enable row level security;
alter table public.notification_deliveries enable row level security;
alter table public.reminders enable row level security;
alter table public.worker_heartbeats enable row level security;

insert into public.permissions (key, description) values
 ('notifications.read','Read own notifications'),('notifications.manage_preferences','Manage notification preferences'),('notifications.admin','Administer notifications'),
 ('automation.read','Read automation health'),('automation.manage','Manage automation jobs'),('sla.read','Read SLA status'),('sla.manage','Manage SLA policies'),
 ('reports.read','Read reports'),('reports.generate','Generate reports'),('reports.manage','Manage report schedules'),('workload.read','Read workload'),('workload.manage','Manage workload settings'),('failed_jobs.retry','Retry failed automation jobs') on conflict (key) do nothing;
