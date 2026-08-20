-- Private, request-scoped conversation records. The API remains the only data
-- access path; browser clients never query these tables or OneDrive IDs directly.
create table if not exists public.request_conversations (
  id uuid primary key default gen_random_uuid(),
  request_id text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  closed_at timestamptz
);

create table if not exists public.request_conversation_members (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.request_conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id),
  member_role text not null check (member_role in ('account_manager', 'studio_admin', 'assigned_employee', 'collaborator')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  last_read_message_id uuid,
  last_read_at timestamptz
);
create unique index if not exists request_conversation_members_active_unique
  on public.request_conversation_members(conversation_id, user_id) where left_at is null;

create table if not exists public.request_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.request_conversations(id) on delete cascade,
  sender_id uuid references public.profiles(id),
  message_type text not null default 'text' check (message_type in ('text', 'attachment', 'system', 'status_change', 'assignment', 'delivery')),
  body text not null default '',
  reply_to_message_id uuid references public.request_messages(id),
  client_message_id text not null,
  read_by jsonb not null default '[]'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  unique(conversation_id, client_message_id)
);
alter table public.request_conversation_members
  add constraint request_conversation_members_last_read_message_fk
  foreign key (last_read_message_id) references public.request_messages(id) on delete set null;
create index if not exists request_messages_conversation_cursor_idx
  on public.request_messages(conversation_id, created_at desc, id desc) where deleted_at is null;

create table if not exists public.request_message_attachments (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.request_conversations(id) on delete cascade,
  message_id uuid references public.request_messages(id) on delete cascade,
  uploaded_by uuid not null references public.profiles(id),
  storage_provider text not null check (storage_provider = 'onedrive'),
  storage_file_id text not null,
  storage_drive_id text not null,
  original_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 12582912),
  thumbnail_reference text,
  created_at timestamptz not null default now()
);

create table if not exists public.request_status_history (
  id uuid primary key default gen_random_uuid(),
  request_id text not null,
  previous_status text not null,
  new_status text not null,
  changed_by uuid not null references public.profiles(id),
  reason text,
  created_at timestamptz not null default now()
);

alter table public.request_conversations enable row level security;
alter table public.request_conversation_members enable row level security;
alter table public.request_messages enable row level security;
alter table public.request_message_attachments enable row level security;
alter table public.request_status_history enable row level security;

-- No direct authenticated policies are intentional. The trusted backend uses
-- its service connection and performs request membership/department checks.
revoke all on public.request_conversations from anon, authenticated;
revoke all on public.request_conversation_members from anon, authenticated;
revoke all on public.request_messages from anon, authenticated;
revoke all on public.request_message_attachments from anon, authenticated;
revoke all on public.request_status_history from anon, authenticated;
