-- PostgreSQL home for legacy-shaped workflow records while domain services are
-- incrementally normalized. Runtime production code never reads database.json.
create table if not exists public.application_records (
  collection text not null,
  record_key text not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (collection, record_key),
  check (collection ~ '^[a-z][a-z0-9_]*$')
);

create index if not exists application_records_collection_created_idx
  on public.application_records (collection, created_at);
create index if not exists application_records_data_idx
  on public.application_records using gin (data jsonb_path_ops);

create table if not exists public.application_storage_objects (
  bucket text not null,
  object_path text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (bucket, object_path)
);

alter table public.application_records enable row level security;
alter table public.application_storage_objects enable row level security;
-- No browser policies are granted. Only the backend database role may access
-- these records, matching the rest of the production persistence boundary.

