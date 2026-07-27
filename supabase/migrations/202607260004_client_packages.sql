-- Phase 4 controlled client delivery. Package versions are immutable once sent.
create type public.client_user_status as enum ('INVITED','ACTIVE','SUSPENDED','REMOVED');
create type public.package_status as enum ('DRAFT','INTERNAL_REVIEW','READY_FOR_CLIENT','CLIENT_REVIEW','CHANGES_REQUESTED','APPROVED','PUBLISHED','ARCHIVED');
create type public.package_version_status as enum ('DRAFT','CLIENT_REVIEW','CHANGES_REQUESTED','APPROVED','SUPERSEDED');
create type public.package_feedback_visibility as enum ('CLIENT_VISIBLE','INTERNAL_ONLY');

create table public.client_users (
 id uuid primary key default gen_random_uuid(), client_id uuid not null references public.clients(id) on delete cascade, profile_id uuid not null references public.profiles(id) on delete cascade,
 status public.client_user_status not null default 'INVITED', created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(client_id, profile_id)
);
create table public.media_packages (
 id uuid primary key default gen_random_uuid(), legacy_id text unique, client_id uuid not null references public.clients(id) on delete restrict, event_id uuid not null references public.events(id) on delete restrict,
 name text not null check (char_length(name) between 1 and 200), description text, status public.package_status not null default 'DRAFT',
 created_by uuid references public.profiles(id), assigned_account_manager_id uuid references public.profiles(id), current_version_id uuid, review_due_at timestamptz, available_until timestamptz,
 published_at timestamptz, approved_at timestamptz, approved_by uuid references public.profiles(id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.media_package_versions (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.media_packages(id) on delete cascade, version_number integer not null check(version_number > 0),
 status public.package_version_status not null default 'DRAFT', change_summary text, created_by uuid references public.profiles(id), submitted_for_review_at timestamptz, approved_at timestamptz, immutable_at timestamptz, created_at timestamptz not null default now(), unique(package_id, version_number)
);
alter table public.media_packages add constraint media_packages_current_version_fk foreign key (current_version_id) references public.media_package_versions(id) on delete set null;
create table public.media_package_items (
 id uuid primary key default gen_random_uuid(), package_version_id uuid not null references public.media_package_versions(id) on delete cascade, media_id uuid references public.media(id) on delete restrict,
 legacy_media_id text, sort_order integer not null default 0, caption text, client_visible boolean not null default true, download_allowed boolean not null default false,
 review_status text not null default 'PENDING' check(review_status in ('PENDING','APPROVED','CHANGE_REQUESTED','REJECTED','COMMENTED')), created_at timestamptz not null default now(),
 unique(package_version_id, media_id), check(media_id is not null or legacy_media_id is not null)
);
create table public.package_feedback (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.media_packages(id) on delete restrict, package_version_id uuid not null references public.media_package_versions(id) on delete restrict,
 media_id uuid references public.media(id) on delete set null, package_item_id uuid references public.media_package_items(id) on delete set null, author_profile_id uuid references public.profiles(id) on delete set null,
 external_reviewer_name text, external_reviewer_email text, parent_feedback_id uuid references public.package_feedback(id) on delete restrict, comment text not null default '',
 feedback_type text not null check(feedback_type in ('COMMENT','CHANGE_REQUEST','APPROVED','QUESTION')), visibility public.package_feedback_visibility not null default 'CLIENT_VISIBLE', status text not null default 'OPEN', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.package_approvals (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.media_packages(id) on delete restrict, package_version_id uuid not null references public.media_package_versions(id) on delete restrict,
 approved_by_profile_id uuid references public.profiles(id), external_reviewer_name text, external_reviewer_email text, approval_type text not null default 'PACKAGE', metadata jsonb not null default '{}'::jsonb, approved_at timestamptz not null default now(), created_at timestamptz not null default now(), unique(package_version_id, approval_type)
);
create table public.package_access_links (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.media_packages(id) on delete cascade, package_version_id uuid not null references public.media_package_versions(id) on delete cascade,
 token_hash text not null unique, created_by uuid references public.profiles(id), expires_at timestamptz not null, revoked_at timestamptz, max_uses integer check(max_uses is null or max_uses > 0), used_count integer not null default 0, require_auth boolean not null default false, created_at timestamptz not null default now(), last_accessed_at timestamptz
);
create table public.package_activity (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.media_packages(id) on delete cascade, package_version_id uuid references public.media_package_versions(id) on delete set null,
 actor_profile_id uuid references public.profiles(id) on delete set null, action text not null, metadata jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create table public.package_downloads (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.media_packages(id) on delete restrict, package_version_id uuid not null references public.media_package_versions(id) on delete restrict,
 package_item_id uuid references public.media_package_items(id) on delete set null, profile_id uuid references public.profiles(id) on delete set null, access_link_id uuid references public.package_access_links(id) on delete set null, download_type text not null, created_at timestamptz not null default now()
);
create index media_packages_client_status_idx on public.media_packages(client_id,status); create index media_packages_event_idx on public.media_packages(event_id); create index media_package_versions_package_idx on public.media_package_versions(package_id,version_number desc); create index media_package_items_version_idx on public.media_package_items(package_version_id,sort_order); create index package_feedback_version_idx on public.package_feedback(package_version_id,created_at); create index package_access_links_expiry_idx on public.package_access_links(expires_at); create index package_activity_package_idx on public.package_activity(package_id,created_at desc);
alter table public.client_users enable row level security; alter table public.media_packages enable row level security; alter table public.media_package_versions enable row level security; alter table public.media_package_items enable row level security; alter table public.package_feedback enable row level security; alter table public.package_approvals enable row level security; alter table public.package_access_links enable row level security; alter table public.package_activity enable row level security; alter table public.package_downloads enable row level security;
insert into public.permissions(key,description) values ('packages.read','Read scoped packages'),('packages.create','Create packages'),('packages.update','Update draft packages'),('packages.submit','Submit package for client review'),('packages.publish','Publish approved package'),('packages.manage_links','Manage secure review links'),('packages.view_feedback','View package feedback'),('client_portal.access','Access client portal'),('client_packages.read','Read client packages'),('client_packages.approve','Approve shared packages'),('client_packages.request_changes','Request package changes'),('client_packages.download','Download approved package items'),('client_feedback.create','Create client feedback'),('client_feedback.read','Read client-visible feedback') on conflict(key) do nothing;
