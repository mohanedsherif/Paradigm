-- Structured, security-sanitised operational logs. This is deliberately
-- separate from audit_logs: audit_logs tracks business changes while this table
-- stores technical diagnostics that must only be readable by Super Admin IT.
create table if not exists public.system_logs (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  level text not null check (level in ('DEBUG','INFO','WARN','ERROR','CRITICAL')),
  category text not null,
  service text not null,
  action text not null,
  message text not null,
  user_id uuid references public.profiles(id) on delete set null,
  user_role text,
  event_id text,
  task_id text,
  job_id text,
  request_id text,
  correlation_id text,
  http_method text,
  endpoint text,
  status_code integer check (status_code between 100 and 599),
  worker_name text,
  integration_name text,
  error_message text,
  stack_trace text,
  metadata jsonb not null default '{}'::jsonb,
  environment text not null default 'production'
);

create index if not exists system_logs_occurred_at_idx on public.system_logs (occurred_at desc);
create index if not exists system_logs_level_occurred_at_idx on public.system_logs (level, occurred_at desc);
create index if not exists system_logs_service_occurred_at_idx on public.system_logs (service, occurred_at desc);
create index if not exists system_logs_category_occurred_at_idx on public.system_logs (category, occurred_at desc);
create index if not exists system_logs_user_occurred_at_idx on public.system_logs (user_id, occurred_at desc);
create index if not exists system_logs_event_occurred_at_idx on public.system_logs (event_id, occurred_at desc) where event_id is not null;
create index if not exists system_logs_job_occurred_at_idx on public.system_logs (job_id, occurred_at desc) where job_id is not null;
create index if not exists system_logs_request_occurred_at_idx on public.system_logs (request_id, occurred_at desc) where request_id is not null;
create index if not exists system_logs_integration_occurred_at_idx on public.system_logs (integration_name, occurred_at desc) where integration_name is not null;
create index if not exists system_logs_status_occurred_at_idx on public.system_logs (status_code, occurred_at desc) where status_code is not null;

alter table public.system_logs enable row level security;
revoke all on table public.system_logs from anon, authenticated;
grant all on table public.system_logs to service_role;

insert into public.permissions (key, description) values
  ('system.logs.read', 'Read sensitive system logs'),
  ('system.logs.export', 'Export sensitive system logs')
on conflict (key) do nothing;

-- RBAC is enforced again in the API, but grant these capabilities only to the
-- canonical Super Admin role so the database-backed permission snapshot stays
-- aligned with the application role configuration.
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.key in ('system.logs.read', 'system.logs.export')
where r.key = 'super_admin'
on conflict do nothing;
