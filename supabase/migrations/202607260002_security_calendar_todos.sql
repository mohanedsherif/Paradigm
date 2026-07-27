-- Phase 2: maps the current application identity to PostgreSQL and adds the
-- server-persisted calendar, todo, settings, and security/audit query support.
alter table public.profiles add column if not exists legacy_user_id text unique;
alter table public.calendar_events add column if not exists related_client_id uuid references public.clients(id) on delete set null;
alter table public.calendar_events add column if not exists visibility text not null default 'PRIVATE' check (visibility in ('PRIVATE','TEAM','ORGANIZATION'));
alter table public.calendar_events add column if not exists reminder_at timestamptz;
alter table public.todos add column if not exists assigned_to uuid references public.profiles(id) on delete set null;
alter table public.todos add column if not exists related_client_id uuid references public.clients(id) on delete set null;
alter table public.todos add column if not exists reopen_reason text;
alter table public.todos add column if not exists reopened_at timestamptz;

create table if not exists public.system_settings (
  key text primary key, category text not null check (category in ('SECURITY','FILES','NOTIFICATIONS','TASKS','LOCALIZATION')),
  value jsonb not null, updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.security_sessions (
  id uuid primary key default gen_random_uuid(), profile_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text not null unique, expires_at timestamptz not null, last_seen_at timestamptz not null default now(),
  ip_address inet, user_agent text, revoked_at timestamptz, created_at timestamptz not null default now()
);

create index if not exists profiles_legacy_user_id_idx on public.profiles(legacy_user_id);
create index if not exists calendar_events_assigned_to_idx on public.calendar_events(assigned_to);
create index if not exists calendar_events_ends_at_idx on public.calendar_events(ends_at);
create index if not exists todos_owner_status_idx on public.todos(owner_id, status);
create index if not exists todos_assigned_to_idx on public.todos(assigned_to);
create index if not exists todos_due_at_idx on public.todos(due_at);
create index if not exists audit_logs_entity_idx on public.audit_logs(entity_type, entity_id);
create index if not exists announcements_expires_at_idx on public.announcements(expires_at);

insert into public.permissions (key, description) values
 ('users.read','Read users'),('users.create','Create users'),('users.update','Update users'),('users.disable','Disable users'),
 ('roles.read','Read roles'),('roles.manage','Manage roles and permissions'),
 ('calendar.read','Read calendar events'),('calendar.create','Create calendar events'),('calendar.update','Update calendar events'),('calendar.delete','Delete calendar events'),
 ('todos.read','Read todos'),('todos.create','Create todos'),('todos.update','Update todos'),('todos.complete','Complete todos'),('todos.assign','Assign todos'),
 ('audit.read','Read audit history'),('settings.read','Read settings'),('settings.update','Update settings'),
 ('tasks.reopen','Reopen completed tasks') on conflict (key) do nothing;

-- Explicitly deny browser access by default. The application API enforces
-- role and ownership checks and connects with server credentials.
alter table public.calendar_events enable row level security;
alter table public.todos enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notifications enable row level security;
alter table public.announcements enable row level security;
alter table public.system_settings enable row level security;
