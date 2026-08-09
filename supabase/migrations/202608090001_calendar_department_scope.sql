-- Keep shared calendar and todo records scoped to the owning department.
-- This prevents TEAM/ORGANIZATION visibility from becoming cross-department access.
alter table public.calendar_events add column if not exists department text;
alter table public.todos add column if not exists department text;

update public.calendar_events ce
set department = coalesce(ce.department, p.department)
from public.profiles p
where ce.department is null and p.id = coalesce(ce.assigned_to, ce.created_by);

update public.todos t
set department = coalesce(t.department, p.department)
from public.profiles p
where t.department is null and p.id = coalesce(t.assigned_to, t.owner_id);

create index if not exists calendar_events_department_range_idx on public.calendar_events(department, starts_at, ends_at);
create index if not exists todos_department_due_at_idx on public.todos(department, due_at);
