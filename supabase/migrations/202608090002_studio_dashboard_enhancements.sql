-- Studio dashboard support: a distinct "ready for delivery" task stage (the existing
-- WAITING_FOR_INFO status is already surfaced to the UI as "changes_requested", so only
-- the delivery-packaging stage is missing) and a request-type classification for
-- "work by request type" reporting, which had no backing column before now.
alter type public.task_status add value if not exists 'READY_FOR_DELIVERY';

alter table public.tasks
  add column if not exists task_type text not null default 'OTHER'
    check (task_type in (
      'PHOTO_EDITING', 'GRAPHIC_DESIGN', 'PROPOSAL_DESIGN',
      'PHOTO_UPDATE', 'STUDIO_REQUEST', 'MEDIA_ORGANIZATION', 'OTHER'
    ));

create index if not exists tasks_status_due_at_idx on public.tasks(status, due_at);
create index if not exists tasks_assigned_to_status_idx on public.tasks(assigned_to, status);
create index if not exists media_event_id_processing_status_idx on public.media(event_id, processing_status);
