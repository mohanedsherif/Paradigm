-- Human review is a separate gate from AI classification.  This migration
-- preserves the model result and embedding while recording the authoritative
-- reviewer decision and the final OneDrive organization outcome.

alter table public.media
  add column if not exists ai_category text,
  add column if not exists ai_confidence real,
  add column if not exists reviewed_category text,
  add column if not exists final_category text,
  add column if not exists review_status text not null default 'NEEDS_REVIEW',
  add column if not exists reviewed_by_user_id text,
  add column if not exists approved_by_user_id text,
  add column if not exists approved_at timestamptz,
  add column if not exists organization_error text,
  add column if not exists onedrive_path text;

alter table public.media
  drop constraint if exists media_review_status_check;
alter table public.media
  add constraint media_review_status_check check (review_status in (
    'AI_PROCESSING', 'NEEDS_REVIEW', 'REVIEWED', 'APPROVED', 'ORGANIZING',
    'SEARCHABLE', 'FAILED', 'ORGANIZATION_FAILED'
  ));

create index if not exists media_review_queue_idx
  on public.media (task_id, review_status, media_group, final_category);

comment on column public.media.ai_category is 'Unmodified model classification retained for analytics.';
comment on column public.media.reviewed_category is 'Human reviewer category; does not move the OneDrive item.';
comment on column public.media.final_category is 'Approved category used only for final organization.';
comment on column public.media.review_status is 'Human review and organization state; never a media category.';
