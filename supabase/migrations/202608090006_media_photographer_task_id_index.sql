-- listMediaWithDetectionsByPhotographerTask (mediaDetections.repository.js) filters
-- on media.metadata->>'photographerTaskId', which had no index and forced a full
-- sequential scan of public.media on every photographer-task detail page load.

create index if not exists media_metadata_photographer_task_id_idx
  on public.media ((metadata ->> 'photographerTaskId'));
