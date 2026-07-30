-- Repair databases where the studio workflow migration was recorded before
-- task_checklist_items was added to that migration file.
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
