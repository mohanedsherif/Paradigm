-- Paradigm media pipeline: categorization + compatible image/text embeddings.
-- Business metadata remains authoritative; this migration intentionally has no
-- OCR fields, jobs, sources, ranking signals, or search filters.

alter table public.media
  add column if not exists request_id text,
  add column if not exists task_id text,
  add column if not exists media_phase text,
  add column if not exists media_group text,
  add column if not exists category text,
  add column if not exists canonical_filename text,
  add column if not exists classification_model text,
  add column if not exists classification_version text,
  add column if not exists category_source text not null default 'ai',
  add column if not exists searchable_at timestamptz,
  add column if not exists media_type text,
  add column if not exists design_type text,
  add column if not exists design_version text,
  add column if not exists approval_status text,
  add column if not exists embedding_model text,
  add column if not exists embedding_version text;

alter table public.media
  drop constraint if exists media_processing_status_check;
update public.media
set processing_status = case
  when processing_status = 'processing' and classification_status = 'completed' and embedding_status = 'completed' then 'searchable'
  when processing_status = 'processing' and classification_status = 'completed' then 'generating_embedding'
  when processing_status in ('completed', 'partial') and embedding_status = 'completed' then 'searchable'
  when processing_status in ('completed', 'partial') then 'queued'
  else processing_status
end;
alter table public.media
  add constraint media_processing_status_check check (processing_status in (
    'uploaded', 'queued', 'categorizing', 'generating_embedding', 'organizing',
    'searchable', 'needs_review', 'failed', 'skipped_duplicate'
  ));

alter table public.photographer_media
  drop constraint if exists photographer_media_processing_status_check;
update public.photographer_media
set processing_status = case
  when processing_status in ('VALIDATING', 'CLASSIFYING') then 'CATEGORIZING'
  when processing_status = 'EMBEDDING' then 'GENERATING_EMBEDDING'
  when processing_status = 'INDEXING' or processing_status = 'READY' then 'SEARCHABLE'
  else processing_status
end;
alter table public.photographer_media
  add constraint photographer_media_processing_status_check check (processing_status in (
    'UPLOADED', 'QUEUED', 'CATEGORIZING', 'GENERATING_EMBEDDING',
    'ORGANIZING', 'SEARCHABLE', 'NEEDS_REVIEW', 'FAILED'
  ));

alter table public.media
  drop constraint if exists media_media_phase_check,
  drop constraint if exists media_media_group_check,
  drop constraint if exists media_category_source_check;

alter table public.media
  add constraint media_media_phase_check check (media_phase is null or media_phase in ('pre_event', 'post_event')),
  add constraint media_media_group_check check (media_group is null or media_group in ('setup', 'general')),
  add constraint media_category_source_check check (category_source in ('ai', 'manual'));

-- Existing records retain their useful classification state while the new
-- public workflow vocabulary is used by newly processed records.
update public.media
set category = coalesce(category, manual_category, primary_category),
    category_source = case when manual_category is not null then 'manual' else category_source end,
    media_group = coalesce(media_group, case
      when lower(coalesce(manual_category, primary_category, '')) in ('people', 'other') then 'general'
      else 'setup'
    end),
    media_phase = coalesce(media_phase, case
      when lower(coalesce(folder_path, '')) like '%pre_event%' then 'pre_event'
      else 'post_event'
    end),
    searchable_at = case when embedding_status = 'completed' then coalesce(searchable_at, now()) else searchable_at end
where category is null or media_group is null or media_phase is null;

alter table public.media_processing_jobs
  drop constraint if exists media_processing_jobs_job_type_check;
alter table public.media_processing_jobs
  add constraint media_processing_jobs_job_type_check check (job_type in ('VALIDATE', 'CLASSIFY', 'EMBED', 'INDEX'));
delete from public.media_processing_jobs where job_type = 'OCR';

alter table public.media_embeddings
  drop constraint if exists media_embeddings_source_check;
update public.media_embeddings set source = 'text' where source = 'caption';
delete from public.media_embeddings where source = 'ocr';
alter table public.media_embeddings
  add constraint media_embeddings_source_check check (source in ('image', 'text'));

create index if not exists media_hybrid_metadata_idx
  on public.media (client_id, event_id, media_phase, media_group, category, media_type, approval_status);
create index if not exists media_searchable_idx
  on public.media (searchable_at, processing_status)
  where status = 'ACTIVE';

comment on column public.media.category is 'Authoritative effective category; category_source distinguishes AI from manual correction.';
comment on column public.media.media_group is 'setup or general; category is never inferred only from a folder name.';
comment on column public.media.embedding_model is 'Model used for the stored image vector; text queries must use the same embedding space.';
