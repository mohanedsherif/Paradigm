-- Links a Studio task back to the Account Manager Studio Request it fulfills so a
-- request workspace can show "N tasks, X complete" and every task can be traced to
-- its parent request. studio_requests currently lives in the JSON-shim/application_records
-- tier (not a relational table yet), so this is a soft reference matched by id string,
-- not a foreign key.
alter table public.tasks
  add column if not exists source_request_id text;

create index if not exists tasks_source_request_id_idx on public.tasks(source_request_id);
