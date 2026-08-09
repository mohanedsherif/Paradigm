-- Durable AI processing state for OneDrive media. This migration extends the
-- existing media/embedding schema; it does not replace authentication, RBAC,
-- Supabase, OneDrive, or any earlier migration.

alter table public.media
  add column if not exists onedrive_parent_id text,
  add column if not exists extension text,
  add column if not exists sha256 text,
  add column if not exists duplicate_of_media_id uuid references public.media(id) on delete restrict,
  add column if not exists source_status text not null default 'available'
    check (source_status in ('available', 'missing', 'deleted')),
  add column if not exists classification_status text not null default 'pending'
    check (classification_status in ('pending', 'processing', 'completed', 'review', 'failed', 'skipped_duplicate')),
  add column if not exists primary_category text,
  add column if not exists classification_confidence real,
  add column if not exists classification_reason text,
  add column if not exists manual_category text,
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists processing_status text not null default 'queued'
    check (processing_status in ('uploaded', 'queued', 'categorizing', 'generating_embedding', 'organizing', 'searchable', 'needs_review', 'failed', 'skipped_duplicate')),
  add column if not exists processing_error text,
  add column if not exists processing_retry_count integer not null default 0
    check (processing_retry_count >= 0),
  add column if not exists last_attempt_at timestamptz,
  add column if not exists processed_at timestamptz,
  add column if not exists pipeline_version integer not null default 1
    check (pipeline_version > 0);

alter table public.media
  drop constraint if exists media_embedding_status_check;
alter table public.media
  add constraint media_embedding_status_check check (
    embedding_status in ('pending', 'processing', 'completed', 'failed', 'retrying', 'skipped_duplicate')
  );

alter table public.media
  drop constraint if exists media_sha256_format_check;
alter table public.media
  add constraint media_sha256_format_check check (
    sha256 is null or sha256 ~ '^[0-9a-f]{64}$'
  );

alter table public.media
  drop constraint if exists media_duplicate_not_self_check;
alter table public.media
  add constraint media_duplicate_not_self_check check (
    duplicate_of_media_id is null or duplicate_of_media_id <> id
  );

-- One canonical media row owns AI results for each unique binary. Other
-- OneDrive locations link to it through duplicate_of_media_id and remain
-- independently authorizable.
create unique index if not exists media_canonical_sha256_unique_idx
  on public.media (sha256)
  where sha256 is not null and duplicate_of_media_id is null;
create index if not exists media_sha256_idx on public.media (sha256);
create index if not exists media_duplicate_of_idx on public.media (duplicate_of_media_id);
create index if not exists media_classification_queue_idx
  on public.media (classification_status, updated_at);
create index if not exists media_processing_queue_idx
  on public.media (processing_status, updated_at);

create table if not exists public.media_detections (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null references public.media(id) on delete cascade,
  detection_index integer not null check (detection_index >= 0),
  class_name text not null,
  model_label text,
  confidence real not null check (confidence >= 0 and confidence <= 1),
  x1 real,
  y1 real,
  x2 real,
  y2 real,
  area_ratio real,
  model_name text not null,
  model_version text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (media_id, model_name, model_version, detection_index),
  check (
    (x1 is null and y1 is null and x2 is null and y2 is null)
    or (x1 is not null and y1 is not null and x2 is not null and y2 is not null and x2 >= x1 and y2 >= y1)
  )
);

create index if not exists media_detections_media_id_idx
  on public.media_detections (media_id);
create index if not exists media_detections_class_name_idx
  on public.media_detections (class_name);
create index if not exists media_detections_media_class_idx
  on public.media_detections (media_id, class_name);

alter table public.media_embeddings
  add column if not exists model_name text not null default 'open_clip',
  add column if not exists architecture text not null default 'ViT-L-14',
  add column if not exists pretrained text not null default 'openai',
  add column if not exists model_version text not null default 'ViT-L-14:openai',
  add column if not exists dimensions integer not null default 768
    check (dimensions > 0);

-- Earlier rows were produced by the same ViT-L-14/openai model but used a
-- library-specific alias. Canonicalize that proven-identical space before new
-- indexing so text and image requests cannot silently diverge.
update public.media_embeddings
set embedding_space = 'ViT-L-14:openai',
    embedding_model = 'ViT-L-14:openai',
    model_version = 'ViT-L-14:openai',
    updated_at = now()
where embedding_space = 'clip-vit-large-patch14'
  and embedding_model = 'ViT-L-14:openai';

alter table public.media_embeddings
  alter column embedding_space set default 'ViT-L-14:openai',
  alter column embedding_model set default 'ViT-L-14:openai';

create unique index if not exists media_embeddings_content_space_unique_idx
  on public.media_embeddings (content_sha256, embedding_space, source)
  where content_sha256 is not null and is_active;

alter table public.media_detections enable row level security;

-- Browser access remains denied. The trusted backend service role owns all
-- ingestion, review, and search operations.
revoke all on table public.media_detections from anon, authenticated;
grant all on table public.media_detections to service_role;
