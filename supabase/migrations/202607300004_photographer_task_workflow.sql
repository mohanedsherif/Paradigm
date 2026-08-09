-- Durable photographer delivery workflow. Events, clients, users, media,
-- OneDrive binaries, classifications, and embeddings remain the existing
-- Paradigm systems.

create sequence if not exists public.photographer_task_number_seq;

create table if not exists public.photographer_tasks (
  id uuid primary key default gen_random_uuid(),
  task_number text not null unique default (
    'PHT-' || extract(year from now())::integer || '-' ||
    lpad(nextval('public.photographer_task_number_seq')::text, 5, '0')
  ),
  event_id uuid not null references public.events(id) on delete restrict,
  client_id uuid not null references public.clients(id) on delete restrict,
  account_manager_id uuid not null references public.profiles(id) on delete restrict,
  photographer_name text not null,
  photographer_email text,
  photographer_phone text,
  photographer_agency text,
  instructions text,
  notes text,
  upload_deadline timestamptz not null,
  status text not null default 'LINK_ACTIVE' check (status in (
    'DRAFT','LINK_ACTIVE','UPLOADING','SUBMITTED','PROCESSING',
    'PARTIALLY_READY','READY','FAILED','EXPIRED','REVOKED'
  )),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.photographer_upload_links (
  id uuid primary key default gen_random_uuid(),
  photographer_task_id uuid not null references public.photographer_tasks(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','EXPIRED','REVOKED','SUBMITTED')),
  expires_at timestamptz not null,
  opened_at timestamptz,
  submitted_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  check (expires_at > created_at)
);

create unique index if not exists photographer_upload_links_one_active_idx
  on public.photographer_upload_links (photographer_task_id)
  where status = 'ACTIVE';

create table if not exists public.photographer_media (
  id uuid primary key default gen_random_uuid(),
  photographer_task_id uuid not null references public.photographer_tasks(id) on delete cascade,
  media_id uuid not null references public.media(id) on delete restrict,
  intake_category text not null check (intake_category in ('SETUP','GENERAL')),
  original_filename text not null,
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  onedrive_drive_id text not null,
  onedrive_item_id text not null,
  upload_status text not null default 'UPLOADED',
  processing_status text not null default 'QUEUED' check (processing_status in (
    'UPLOADED','QUEUED','CATEGORIZING','GENERATING_EMBEDDING','ORGANIZING',
    'SEARCHABLE','NEEDS_REVIEW','FAILED'
  )),
  processing_error text,
  retry_count integer not null default 0 check (retry_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (photographer_task_id, media_id),
  unique (onedrive_drive_id, onedrive_item_id)
);

create table if not exists public.media_classifications (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  label text not null,
  confidence real not null check (confidence between 0 and 1),
  is_primary boolean not null default false,
  source text not null default 'AI' check (source in ('AI','MANUAL')),
  model_name text,
  model_version text,
  corrected_by uuid references public.profiles(id) on delete set null,
  corrected_at timestamptz,
  created_at timestamptz not null default now()
);

create unique index if not exists media_classifications_one_primary_idx
  on public.media_classifications (media_id)
  where is_primary;

create table if not exists public.media_processing_jobs (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  job_type text not null check (job_type in ('VALIDATE','CLASSIFY','EMBED','INDEX')),
  status text not null default 'QUEUED' check (status in ('QUEUED','RUNNING','COMPLETED','FAILED','DEAD')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts > 0),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (media_id, job_type)
);

create table if not exists public.photographer_task_audit (
  id uuid primary key default gen_random_uuid(),
  photographer_task_id uuid not null references public.photographer_tasks(id) on delete cascade,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_type text not null check (actor_type in ('USER','PHOTOGRAPHER_TOKEN','WORKER','SYSTEM')),
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists photographer_tasks_event_idx on public.photographer_tasks (event_id, created_at desc);
create index if not exists photographer_tasks_manager_idx on public.photographer_tasks (account_manager_id, status);
create index if not exists photographer_tasks_deadline_idx on public.photographer_tasks (upload_deadline);
create index if not exists photographer_media_task_status_idx on public.photographer_media (photographer_task_id, processing_status);
create index if not exists media_processing_jobs_queue_idx on public.media_processing_jobs (status, next_attempt_at);
create index if not exists photographer_task_audit_task_idx on public.photographer_task_audit (photographer_task_id, created_at desc);

alter table public.photographer_tasks enable row level security;
alter table public.photographer_upload_links enable row level security;
alter table public.photographer_media enable row level security;
alter table public.media_classifications enable row level security;
alter table public.media_processing_jobs enable row level security;
alter table public.photographer_task_audit enable row level security;

revoke all on public.photographer_tasks, public.photographer_upload_links,
  public.photographer_media, public.media_classifications,
  public.media_processing_jobs, public.photographer_task_audit
  from anon, authenticated;
grant all on public.photographer_tasks, public.photographer_upload_links,
  public.photographer_media, public.media_classifications,
  public.media_processing_jobs, public.photographer_task_audit
  to service_role;
