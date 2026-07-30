alter table public.calendar_events
  add column if not exists location text,
  add column if not exists color text,
  add column if not exists recurrence_rule jsonb,
  add column if not exists recurrence_timezone text,
  add column if not exists reminder_minutes integer
    check (reminder_minutes is null or reminder_minutes in (0, 5, 10, 30, 60, 1440));

create index if not exists calendar_events_visible_range_idx
  on public.calendar_events(starts_at, ends_at);

create index if not exists calendar_events_recurrence_idx
  on public.calendar_events using gin(recurrence_rule);

