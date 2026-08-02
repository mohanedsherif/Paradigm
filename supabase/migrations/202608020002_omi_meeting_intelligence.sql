-- Omi meeting intelligence. Browser access stays disabled; the backend service
-- role is the only production data path for transcripts and provider secrets.
create table if not exists public.omi_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null default 'omi',
  provider_user_id text,
  encrypted_access_token text,
  encrypted_refresh_token text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  status text not null default 'CONNECTED' check (status in ('CONNECTED','EXPIRED','DISCONNECTED','ERROR')),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table if not exists public.omi_sync_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('RUNNING','SUCCEEDED','FAILED')),
  correlation_id text not null,
  imported_count integer not null default 0,
  duplicate_count integer not null default 0,
  error_code text,
  error_message text,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);

create table if not exists public.meeting_sessions (
  id uuid primary key default gen_random_uuid(),
  omi_conversation_id text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  client_id uuid references public.clients(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  title text not null,
  language text,
  started_at timestamptz,
  ended_at timestamptz,
  status text not null default 'PROCESSING' check (status in ('RECORDING','PROCESSING','READY_FOR_REVIEW','REVIEWED','FAILED','ARCHIVED')),
  processing_status text not null default 'PROCESSING',
  review_status text not null default 'PENDING' check (review_status in ('PENDING','DRAFT','REVIEWED')),
  raw_provider_metadata jsonb not null default '{}'::jsonb,
  processing_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, omi_conversation_id)
);

create table if not exists public.meeting_transcript_segments (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meeting_sessions(id) on delete cascade,
  provider_segment_id text,
  speaker text,
  text text not null,
  started_at numeric,
  ended_at numeric,
  sequence_number integer not null,
  created_at timestamptz not null default now(),
  unique (meeting_id, sequence_number)
);

create table if not exists public.meeting_participants (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meeting_sessions(id) on delete cascade,
  display_name text not null,
  email text,
  role text,
  provider_participant_id text,
  created_at timestamptz not null default now(),
  unique (meeting_id, provider_participant_id)
);

create table if not exists public.meeting_event_links (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meeting_sessions(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  link_type text not null default 'CONFIRMED' check (link_type in ('SUGGESTED','CONFIRMED','REJECTED')),
  confidence numeric(4,3) check (confidence is null or confidence between 0 and 1),
  confirmed_by uuid references public.profiles(id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (meeting_id, event_id)
);

create table if not exists public.meeting_summaries (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meeting_sessions(id) on delete cascade,
  summary text not null,
  extraction jsonb not null,
  schema_version integer not null default 1,
  language text,
  generation_status text not null default 'COMPLETED',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.extracted_requirements (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meeting_sessions(id) on delete cascade,
  category text not null,
  value text not null,
  confidence numeric(4,3) not null check (confidence between 0 and 1),
  source_segment_id uuid references public.meeting_transcript_segments(id) on delete set null,
  source_reference text,
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED','NEEDS_INFORMATION')),
  reviewed_value text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.extracted_action_items (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meeting_sessions(id) on delete cascade,
  title text not null,
  description text,
  department text,
  suggested_assignee_id uuid references public.profiles(id) on delete set null,
  due_date timestamptz,
  original_date_text text,
  priority text not null default 'MEDIUM',
  confidence numeric(4,3) not null check (confidence between 0 and 1),
  source_segment_id uuid references public.meeting_transcript_segments(id) on delete set null,
  source_reference text,
  approval_status text not null default 'PENDING' check (approval_status in ('PENDING','APPROVED','REJECTED','NEEDS_INFORMATION')),
  created_task_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meeting_reviews (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meeting_sessions(id) on delete cascade,
  reviewer_id uuid references public.profiles(id) on delete set null,
  status text not null default 'DRAFT' check (status in ('DRAFT','REVIEWED')),
  notes text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meeting_recordings (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meeting_sessions(id) on delete cascade,
  storage_provider text not null,
  provider_file_id text,
  storage_item_id text,
  file_name text,
  mime_type text,
  file_size bigint check (file_size is null or file_size >= 0),
  duration_seconds integer,
  secure_url text,
  upload_status text not null default 'REFERENCED',
  checksum text,
  retention_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meeting_reports (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null unique references public.meeting_sessions(id) on delete cascade,
  summary text not null,
  important_points jsonb not null default '[]'::jsonb,
  decisions jsonb not null default '[]'::jsonb,
  risks jsonb not null default '[]'::jsonb,
  missing_information jsonb not null default '[]'::jsonb,
  report_file_id text,
  generation_status text not null default 'COMPLETED',
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meeting_report_recipients (
  id uuid primary key default gen_random_uuid(),
  meeting_report_id uuid not null references public.meeting_reports(id) on delete cascade,
  recipient_profile_id uuid references public.profiles(id) on delete cascade,
  recipient_email text,
  delivery_channel text not null default 'IN_APP' check (delivery_channel in ('IN_APP','EMAIL','LINK')),
  delivery_status text not null default 'PENDING' check (delivery_status in ('PENDING','SENT','DELIVERED','FAILED','REVOKED')),
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  check (recipient_profile_id is not null or recipient_email is not null)
);

create table if not exists public.proposed_calendar_items (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meeting_sessions(id) on delete cascade,
  extracted_action_item_id uuid references public.extracted_action_items(id) on delete set null,
  title text not null,
  description text,
  original_date_text text,
  proposed_start_at timestamptz,
  proposed_end_at timestamptz,
  all_day boolean not null default false,
  due_at timestamptz,
  department text,
  proposed_assignee_id uuid references public.profiles(id) on delete set null,
  client_id uuid references public.clients(id) on delete set null,
  event_id uuid references public.events(id) on delete set null,
  priority text not null default 'MEDIUM',
  confidence numeric(4,3) not null check (confidence between 0 and 1),
  date_confidence numeric(4,3) check (date_confidence is null or date_confidence between 0 and 1),
  requires_confirmation boolean not null default true,
  reminder_minutes integer,
  destination_calendar text not null default 'PARADIGM',
  approval_status text not null default 'PENDING_APPROVAL' check (approval_status in ('PENDING_APPROVAL','ACCEPTED','EDITED_AND_ACCEPTED','REJECTED','NEEDS_INFORMATION','EXPIRED')),
  reviewer_id uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  rejection_reason text,
  created_calendar_event_id uuid references public.calendar_events(id) on delete set null,
  created_task_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.client_knowledge (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  content text not null,
  source_meeting_id uuid not null references public.meeting_sessions(id) on delete restrict,
  created_by uuid references public.profiles(id) on delete set null,
  approved_by uuid references public.profiles(id) on delete set null,
  status text not null default 'APPROVED' check (status in ('DRAFT','APPROVED','ARCHIVED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.omi_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider_event_id text not null unique,
  verification_status text not null,
  payload_hash text not null,
  processing_status text not null default 'RECEIVED',
  received_at timestamptz not null default now(),
  processed_at timestamptz
);

create table if not exists public.integration_audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  meeting_id uuid references public.meeting_sessions(id) on delete set null,
  action text not null,
  metadata jsonb not null default '{}'::jsonb,
  correlation_id text,
  created_at timestamptz not null default now()
);

create index if not exists meeting_sessions_owner_status_idx on public.meeting_sessions(user_id, review_status, started_at desc);
create index if not exists meeting_segments_meeting_sequence_idx on public.meeting_transcript_segments(meeting_id, sequence_number);
create index if not exists meeting_participants_meeting_idx on public.meeting_participants(meeting_id);
create index if not exists meeting_event_links_event_idx on public.meeting_event_links(event_id, link_type);
create index if not exists extracted_requirements_meeting_idx on public.extracted_requirements(meeting_id, status);
create index if not exists extracted_actions_meeting_idx on public.extracted_action_items(meeting_id, approval_status);
create index if not exists calendar_proposals_meeting_status_idx on public.proposed_calendar_items(meeting_id, approval_status);
create index if not exists client_knowledge_client_status_idx on public.client_knowledge(client_id, status);
create index if not exists meeting_report_recipients_report_idx on public.meeting_report_recipients(meeting_report_id, delivery_status);

alter table public.omi_connections enable row level security;
alter table public.omi_sync_runs enable row level security;
alter table public.meeting_sessions enable row level security;
alter table public.meeting_transcript_segments enable row level security;
alter table public.meeting_participants enable row level security;
alter table public.meeting_event_links enable row level security;
alter table public.meeting_summaries enable row level security;
alter table public.extracted_requirements enable row level security;
alter table public.extracted_action_items enable row level security;
alter table public.meeting_reviews enable row level security;
alter table public.meeting_recordings enable row level security;
alter table public.meeting_reports enable row level security;
alter table public.meeting_report_recipients enable row level security;
alter table public.proposed_calendar_items enable row level security;
alter table public.client_knowledge enable row level security;
alter table public.omi_webhook_events enable row level security;
alter table public.integration_audit_logs enable row level security;
