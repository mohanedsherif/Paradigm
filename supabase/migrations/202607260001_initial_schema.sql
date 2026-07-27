-- Paradigm application schema. This migration is the only supported way to create
-- application tables; do not make production-only changes in Studio.
create extension if not exists pgcrypto;

create type public.user_status as enum ('ACTIVE', 'DISABLED', 'INVITED');
create type public.task_status as enum ('PENDING', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_INFO', 'SUBMITTED', 'DONE', 'CANCELLED');
create type public.task_priority as enum ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z_]+$' and key <> 'marketing'),
  label text not null,
  created_at timestamptz not null default now()
);
create table public.permissions (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  description text,
  created_at timestamptz not null default now()
);
create table public.role_permissions (
  role_id uuid not null references public.roles(id) on delete cascade,
  permission_id uuid not null references public.permissions(id) on delete cascade,
  primary key (role_id, permission_id)
);
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete cascade,
  first_name text not null,
  last_name text,
  email text not null unique,
  phone text,
  avatar_url text,
  role_id uuid references public.roles(id),
  department text check (department <> 'marketing'),
  status public.user_status not null default 'ACTIVE',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.clients (
  id uuid primary key default gen_random_uuid(), name text not null, company_name text,
  email text, phone text, status text not null default 'ACTIVE',
  account_manager_id uuid references public.profiles(id),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.events (
  id uuid primary key default gen_random_uuid(), client_id uuid not null references public.clients(id) on delete restrict,
  name text not null, location text, event_date date, start_time time, end_time time, status text not null default 'PENDING',
  created_by uuid references public.profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.tasks (
  id uuid primary key default gen_random_uuid(), event_id uuid references public.events(id) on delete set null,
  title text not null, description text, assigned_by uuid references public.profiles(id), assigned_to uuid references public.profiles(id),
  status public.task_status not null default 'PENDING', priority public.task_priority not null default 'MEDIUM', due_at timestamptz,
  started_at timestamptz, completed_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check ((status <> 'DONE') or completed_at is not null)
);
create table public.task_messages (
  id uuid primary key default gen_random_uuid(), task_id uuid not null references public.tasks(id) on delete cascade,
  sender_id uuid not null references public.profiles(id), message text not null, created_at timestamptz not null default now(), edited_at timestamptz, deleted_at timestamptz
);
create table public.task_attachments (
  id uuid primary key default gen_random_uuid(), task_id uuid not null references public.tasks(id) on delete cascade,
  message_id uuid references public.task_messages(id) on delete set null, uploaded_by uuid not null references public.profiles(id),
  provider text not null default 'onedrive' check (provider = 'onedrive'), onedrive_item_id text, file_name text not null, mime_type text, file_size bigint check (file_size >= 0), created_at timestamptz not null default now()
);
create table public.media_categories (id uuid primary key default gen_random_uuid(), slug text not null unique, name text not null unique, created_at timestamptz not null default now());
create table public.media (
  id uuid primary key default gen_random_uuid(), event_id uuid references public.events(id) on delete set null, client_id uuid references public.clients(id) on delete set null,
  category_id uuid references public.media_categories(id) on delete set null, onedrive_item_id text, onedrive_drive_id text, folder_id text, folder_path text,
  file_name text not null, mime_type text, file_size bigint check (file_size >= 0), width integer, height integer, captured_at timestamptz, uploaded_at timestamptz,
  uploaded_by uuid references public.profiles(id), metadata jsonb not null default '{}'::jsonb, status text not null default 'ACTIVE', created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (onedrive_drive_id, onedrive_item_id)
);
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(), title text not null, description text, event_type text, starts_at timestamptz not null, ends_at timestamptz,
  all_day boolean not null default false, created_by uuid references public.profiles(id), assigned_to uuid references public.profiles(id), related_event_id uuid references public.events(id) on delete set null, related_task_id uuid references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.todos (
  id uuid primary key default gen_random_uuid(), title text not null, description text, owner_id uuid not null references public.profiles(id), assigned_by uuid references public.profiles(id),
  status public.task_status not null default 'PENDING', priority public.task_priority not null default 'MEDIUM', due_at timestamptz, completed_at timestamptz, related_event_id uuid references public.events(id) on delete set null, related_task_id uuid references public.tasks(id) on delete set null,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade, type text not null, title text not null, message text not null,
  entity_type text, entity_id uuid, read_at timestamptz, created_at timestamptz not null default now()
);
create table public.notification_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade, in_app_enabled boolean not null default true, email_enabled boolean not null default true,
  task_assignment boolean not null default true, task_update boolean not null default true, deadline_reminder boolean not null default true, announcement boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.announcements (
  id uuid primary key default gen_random_uuid(), title text not null, message text not null, created_by uuid references public.profiles(id), starts_at timestamptz, expires_at timestamptz,
  created_at timestamptz not null default now(), check (expires_at is null or starts_at is null or expires_at > starts_at)
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(), actor_user_id uuid references public.profiles(id) on delete set null, action text not null, entity_type text not null, entity_id uuid,
  old_values jsonb, new_values jsonb, ip_address inet, user_agent text, created_at timestamptz not null default now()
);

create index tasks_assigned_to_idx on public.tasks(assigned_to); create index tasks_status_idx on public.tasks(status); create index tasks_due_at_idx on public.tasks(due_at);
create index events_client_id_idx on public.events(client_id); create index events_event_date_idx on public.events(event_date);
create index media_event_id_idx on public.media(event_id); create index media_category_id_idx on public.media(category_id); create index media_onedrive_item_id_idx on public.media(onedrive_item_id);
create index notifications_user_id_idx on public.notifications(user_id); create index notifications_read_at_idx on public.notifications(read_at); create index calendar_events_starts_at_idx on public.calendar_events(starts_at);
create index audit_logs_actor_user_id_idx on public.audit_logs(actor_user_id); create index audit_logs_created_at_idx on public.audit_logs(created_at desc);

alter table public.profiles enable row level security; alter table public.clients enable row level security; alter table public.events enable row level security; alter table public.tasks enable row level security; alter table public.media enable row level security;
-- Browser access is intentionally denied until explicit role policies are reviewed. The application backend uses its service key.

insert into public.roles (key, label) values ('super_admin','Super Admin'),('studio_admin','Studio Admin'),('studio','Studio Employee'),('manager','Manager'),('account_manager','Account Manager'),('account_manager_admin','Account Manager Admin'),('client','Client') on conflict (key) do nothing;
insert into public.media_categories (slug, name) values
  ('people','People'),('podium','Podium'),('stage-setups','Stage Setups'),('backdrop','Backdrop'),('signage','Signage'),('logos','Logos'),('gates','Gates'),('registration-counter','Registration Counter'),('ballroom-layouts','Ballroom Layouts'),('chairs-side-tables','Chairs & Side Tables'),('footer-stage-mask','Footer & Stage Mask'),('other','Other'),('lighting-system','Lighting System'),('exhibition-booths','Exhibition Booths'),('mockups','Mockups'),('giveaways','Giveaways') on conflict (slug) do nothing;
