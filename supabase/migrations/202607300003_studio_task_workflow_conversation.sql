create sequence if not exists public.task_number_seq start 1;

alter table public.tasks
  add column if not exists task_number text,
  add column if not exists instructions text,
  add column if not exists created_by_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists account_manager_id uuid references public.profiles(id) on delete set null,
  add column if not exists studio_admin_id uuid references public.profiles(id) on delete set null,
  add column if not exists progress_percentage integer not null default 0 check (progress_percentage between 0 and 100),
  add column if not exists submitted_at timestamptz,
  add column if not exists reviewed_at timestamptz,
  add column if not exists closed_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists parent_task_id uuid references public.tasks(id) on delete set null,
  add column if not exists related_request_id text,
  add column if not exists onedrive_folder_id text,
  add column if not exists onedrive_folder_url text;

update public.tasks
set
  created_by_user_id = coalesce(created_by_user_id, assigned_by),
  studio_admin_id = coalesce(studio_admin_id, assigned_by)
where created_by_user_id is null
   or studio_admin_id is null;

with numbered as (
  select
    id,
    format(
      'TSK-%s-%s',
      extract(year from created_at)::int,
      lpad(row_number() over (partition by extract(year from created_at)::int order by created_at, id)::text, 5, '0')
    ) as generated_number
  from public.tasks
  where task_number is null
)
update public.tasks t
set task_number = numbered.generated_number
from numbered
where t.id = numbered.id;

alter table public.tasks
  alter column task_number set not null;

create unique index if not exists tasks_task_number_key on public.tasks(task_number);
create index if not exists tasks_account_manager_id_idx on public.tasks(account_manager_id);
create index if not exists tasks_studio_admin_id_idx on public.tasks(studio_admin_id);
create index if not exists tasks_archived_at_idx on public.tasks(archived_at);
create index if not exists tasks_parent_task_id_idx on public.tasks(parent_task_id);

select setval(
  'public.task_number_seq',
  greatest(
    1,
    coalesce((
      select max((regexp_match(task_number, 'TSK-[0-9]{4}-([0-9]+)'))[1]::int)
      from public.tasks
      where task_number ~ '^TSK-[0-9]{4}-[0-9]+$'
    ), 0) + 1
  ),
  false
);

alter table public.task_messages
  add column if not exists message_type text not null default 'TEXT' check (message_type in ('TEXT', 'FILE', 'SYSTEM', 'SUBMISSION', 'STATUS_CHANGE')),
  add column if not exists reply_to_message_id uuid references public.task_messages(id) on delete set null;

create table if not exists public.task_message_reads (
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (task_id, user_id)
);

create index if not exists task_messages_task_id_created_at_idx on public.task_messages(task_id, created_at desc);
create index if not exists task_messages_reply_to_message_id_idx on public.task_messages(reply_to_message_id);

create table if not exists public.task_checklist_items (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  label text not null check (length(trim(label)) > 0),
  position integer not null default 0,
  is_completed boolean not null default false,
  completed_by uuid references public.profiles(id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (is_completed and completed_at is not null)
    or (not is_completed and completed_at is null)
  )
);

create index if not exists task_checklist_items_task_position_idx
  on public.task_checklist_items(task_id, position, created_at);
