-- Preserves the Account Manager's original (possibly non-UUID) event reference on a
-- Studio task, mirroring source_request_id (202608090003_task_request_link.sql), since
-- AM-created events live in the generic-collection store and event_id stays NULL when
-- the id isn't a real UUID FK into public.events (see eventForeignKeyOrNull in
-- productionTaskWorkflow.service.js).
alter table public.tasks
  add column if not exists source_event_id text;

create index if not exists tasks_source_event_id_idx on public.tasks(source_event_id);
