-- Company communications and actionable notification infrastructure.
-- Announcements remain separate from per-user notifications. Recipients are
-- snapshotted when an announcement is published so delivery/read/acknowledgment
-- analytics remain stable even when department membership later changes.

alter table public.notifications
  alter column entity_id type text using entity_id::text,
  add column if not exists category text not null default 'SYSTEM',
  add column if not exists actor_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists expires_at timestamptz,
  add column if not exists dismissed_at timestamptz;

alter table public.automation_jobs alter column entity_id type text using entity_id::text;
alter table public.reminders alter column entity_id type text using entity_id::text;

update public.notifications set priority = 'IMPORTANT' where priority = 'HIGH';
update public.notifications set priority = 'NORMAL' where priority = 'LOW';
alter table public.notifications drop constraint if exists notifications_priority_check;
alter table public.notifications add constraint notifications_priority_check check (priority in ('NORMAL','IMPORTANT','URGENT'));

alter table public.notifications drop constraint if exists notifications_category_check;
alter table public.notifications add constraint notifications_category_check check (
  category in ('TASK','EVENT','STUDIO','PHOTOGRAPHY','MEDIA','PROPOSAL','FEEDBACK','ANNOUNCEMENT','CALENDAR','SYSTEM')
);

alter table public.announcements
  add column if not exists category text not null default 'GENERAL',
  add column if not exists priority text not null default 'NORMAL',
  add column if not exists status text not null default 'DRAFT',
  add column if not exists publish_at timestamptz,
  add column if not exists published_at timestamptz,
  add column if not exists published_by uuid references public.profiles(id) on delete set null,
  add column if not exists publisher_department text,
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references public.profiles(id) on delete set null,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists requires_acknowledgment boolean not null default false,
  add column if not exists related_entity_type text,
  add column if not exists related_entity_id text,
  add column if not exists related_url text,
  add column if not exists revision_number integer not null default 1,
  add column if not exists supersedes_id uuid references public.announcements(id) on delete set null,
  add column if not exists updated_at timestamptz not null default now();

update public.announcements
set publish_at = coalesce(publish_at, starts_at, created_at),
    published_at = case when coalesce(starts_at, created_at) <= now() then coalesce(published_at, starts_at, created_at) else published_at end,
    status = case when coalesce(starts_at, created_at) > now() then 'SCHEDULED' else 'PUBLISHED' end
where publish_at is null;

alter table public.announcements drop constraint if exists announcements_status_check;
alter table public.announcements drop constraint if exists announcements_priority_check;
alter table public.announcements drop constraint if exists announcements_category_check;
alter table public.announcements add constraint announcements_status_check check (status in ('DRAFT','SCHEDULED','PUBLISHED','ARCHIVED'));
alter table public.announcements add constraint announcements_priority_check check (priority in ('NORMAL','IMPORTANT','URGENT'));
alter table public.announcements add constraint announcements_category_check check (category in ('GENERAL','COMPANY','DEPARTMENT','OPERATIONS','EVENT','POLICY','HR_ADMINISTRATION','MAINTENANCE','EMERGENCY','OTHER'));
alter table public.announcements add constraint announcements_revision_check check (revision_number >= 1);
alter table public.announcements add constraint announcements_publish_expiry_check check (expires_at is null or publish_at is null or expires_at > publish_at);

create table if not exists public.announcement_audiences (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements(id) on delete cascade,
  audience_type text not null check (audience_type in ('COMPANY','DEPARTMENT','ROLE','USER')),
  department text,
  role_key text,
  user_id uuid references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (
    (audience_type = 'COMPANY' and department is null and role_key is null and user_id is null)
    or (audience_type = 'DEPARTMENT' and department is not null and role_key is null and user_id is null)
    or (audience_type = 'ROLE' and role_key is not null and user_id is null)
    or (audience_type = 'USER' and user_id is not null)
  )
);

create table if not exists public.announcement_recipients (
  announcement_id uuid not null references public.announcements(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  delivered_at timestamptz not null default now(),
  viewed_at timestamptz,
  acknowledged_at timestamptz,
  dismissed_banner_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

create index if not exists notifications_user_unread_idx on public.notifications(user_id, created_at desc) where read_at is null and dismissed_at is null;
create index if not exists notifications_user_category_created_idx on public.notifications(user_id, category, created_at desc);
create index if not exists notifications_entity_reference_idx on public.notifications(entity_type, entity_id);
create index if not exists notifications_expires_at_idx on public.notifications(expires_at) where expires_at is not null;
create index if not exists announcements_status_publish_idx on public.announcements(status, publish_at);
create index if not exists announcements_active_expiry_idx on public.announcements(expires_at) where expires_at is not null;
create index if not exists announcements_created_by_idx on public.announcements(created_by, created_at desc);
create index if not exists announcement_audiences_announcement_idx on public.announcement_audiences(announcement_id);
create index if not exists announcement_audiences_department_role_idx on public.announcement_audiences(department, role_key);
create index if not exists announcement_recipients_user_idx on public.announcement_recipients(user_id, delivered_at desc);
create index if not exists announcement_recipients_pending_ack_idx on public.announcement_recipients(announcement_id, acknowledged_at) where acknowledged_at is null;

alter table public.announcement_audiences enable row level security;
alter table public.announcement_recipients enable row level security;

insert into public.permissions (key, description) values
  ('announcements.read', 'Read announcements addressed to the current user'),
  ('announcements.publish_department', 'Manage announcements for the current department'),
  ('announcements.publish_company', 'Manage company-wide and cross-department announcements'),
  ('announcements.analytics', 'Read announcement delivery and acknowledgment analytics')
on conflict (key) do nothing;

insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on (
  (r.key in ('studio_admin','account_manager_admin') and p.key in ('announcements.read','announcements.publish_department','announcements.analytics'))
  or (r.key in ('studio','account_manager','manager') and p.key = 'announcements.read')
  or (r.key = 'super_admin' and p.key in ('announcements.read','announcements.publish_department','announcements.publish_company','announcements.analytics'))
)
on conflict do nothing;
