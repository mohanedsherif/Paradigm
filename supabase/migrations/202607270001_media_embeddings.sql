-- Multimodal media search. Image bytes are kept in Supabase Storage; PostgreSQL
-- stores the durable media record and its searchable vector representation.
--
-- All vectors in this table use the same image/text embedding space. The default
-- is CLIP ViT-L/14 (768 dimensions), so a text query can find related images.
create extension if not exists vector with schema extensions;

alter table public.media
  add column if not exists storage_bucket text,
  add column if not exists storage_object_path text,
  add column if not exists storage_etag text,
  add column if not exists storage_uploaded_at timestamptz,
  add column if not exists embedding_status text not null default 'pending'
    check (embedding_status in ('pending', 'processing', 'completed', 'failed', 'retrying')),
  add column if not exists embedding_model_name text,
  add column if not exists embedding_model_version text,
  add column if not exists embedding_dimension integer,
  add column if not exists embedding_source_file_hash text,
  add column if not exists embedding_retry_count integer not null default 0 check (embedding_retry_count >= 0),
  add column if not exists embedding_last_error text,
  add column if not exists embedding_queued_at timestamptz,
  add column if not exists embedding_started_at timestamptz,
  add column if not exists embedded_at timestamptz;

alter table public.media
  drop constraint if exists media_supabase_storage_location_check;
alter table public.media
  add constraint media_supabase_storage_location_check check (
    (storage_bucket is null and storage_object_path is null)
    or (storage_bucket is not null and storage_object_path is not null)
  );

-- This bucket is private. Browser clients must use a signed URL produced by the
-- application backend after its normal permission check.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'media',
  'media',
  false,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.media_embeddings (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  -- A model name alone is not enough: text and image vectors may only be
  -- compared when they are produced by the exact same multimodal vector space.
  embedding_space text not null default 'clip-vit-large-patch14',
  embedding_model text not null default 'clip-vit-large-patch14',
  source text not null default 'image' check (source in ('image', 'caption', 'ocr')),
  embedding extensions.vector(768) not null,
  content_sha256 text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (media_id, embedding_space, source)
);

create index if not exists media_embeddings_media_id_idx
  on public.media_embeddings (media_id);
create index if not exists media_embeddings_active_space_idx
  on public.media_embeddings (embedding_space)
  where is_active;
create index if not exists media_embedding_status_idx
  on public.media (embedding_status, updated_at);
create index if not exists media_embedding_model_idx
  on public.media (embedding_model_name, embedding_model_version);

-- HNSW gives fast approximate nearest-neighbour search. It is a practical
-- sub-linear index for large collections; exact vector search cannot be O(1).
create index if not exists media_embeddings_hnsw_cosine_idx
  on public.media_embeddings using hnsw (embedding extensions.vector_cosine_ops)
  with (m = 16, ef_construction = 64)
  where is_active;

create or replace function public.search_media_by_embedding(
  query_embedding extensions.vector(768),
  query_embedding_space text default 'clip-vit-large-patch14',
  match_limit integer default 20,
  filter_client_id uuid default null,
  filter_event_id uuid default null
)
returns table (
  media_id uuid,
  file_name text,
  mime_type text,
  storage_bucket text,
  storage_object_path text,
  onedrive_drive_id text,
  onedrive_item_id text,
  folder_path text,
  event_id uuid,
  client_id uuid,
  event_name text,
  client_name text,
  similarity double precision
)
language sql
stable
set search_path = public, extensions
as $$
  select
    media.id,
    media.file_name,
    media.mime_type,
    media.storage_bucket,
    media.storage_object_path,
    media.onedrive_drive_id,
    media.onedrive_item_id,
    media.folder_path,
    media.event_id,
    media.client_id,
    events.name,
    clients.name,
    1 - (embeddings.embedding <=> query_embedding) as similarity
  from public.media_embeddings embeddings
  join public.media media on media.id = embeddings.media_id
  left join public.events events on events.id = media.event_id
  left join public.clients clients on clients.id = media.client_id
  where embeddings.is_active
    and embeddings.embedding_space = query_embedding_space
    and media.status = 'ACTIVE'
    and (filter_client_id is null or media.client_id = filter_client_id)
    and (filter_event_id is null or media.event_id = filter_event_id)
  order by embeddings.embedding <=> query_embedding
  limit least(greatest(match_limit, 1), 100);
$$;

-- The function is for the trusted application backend only. Do not expose a
-- generic vector-search endpoint to anonymous browser clients.
revoke all on function public.search_media_by_embedding(extensions.vector, text, integer, uuid, uuid) from public;
grant execute on function public.search_media_by_embedding(extensions.vector, text, integer, uuid, uuid) to service_role;
