import { getDatabasePool } from '../client.js';

function database() {
  const db = getDatabasePool();
  if (!db) throw new Error('DATABASE_URL is required for media metadata persistence.');
  return db;
}

export async function createMediaMetadata(input) {
  const db = database();
  const { rows } = await db.query(`insert into public.media (event_id,client_id,category_id,onedrive_item_id,onedrive_drive_id,folder_id,folder_path,file_name,mime_type,file_size,uploaded_by,metadata)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) returning *`, [input.eventId || null, input.clientId || null, input.categoryId || null, input.oneDriveItemId || null, input.oneDriveDriveId || null, input.folderId || null, input.folderPath || null, input.fileName, input.mimeType || null, input.fileSize || null, input.uploadedBy || null, JSON.stringify(input.metadata || {})]);
  return rows[0];
}

export async function upsertOneDriveMediaMetadata(input) {
  const db = database();
  const { rows } = await db.query(
    `insert into public.media (
       event_id,
       client_id,
       category_id,
       onedrive_item_id,
       onedrive_drive_id,
       folder_id,
       folder_path,
       file_name,
       mime_type,
       file_size,
       width,
       height,
       captured_at,
       uploaded_at,
       uploaded_by,
       metadata,
       status,
       embedding_status,
       embedding_queued_at,
       updated_at
     )
     values (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
       $11, $12, $13, $14, $15, $16::jsonb, 'ACTIVE', 'pending', now(), now()
     )
     on conflict (onedrive_drive_id, onedrive_item_id) do update
       set event_id = coalesce(excluded.event_id, public.media.event_id),
           client_id = coalesce(excluded.client_id, public.media.client_id),
           category_id = coalesce(excluded.category_id, public.media.category_id),
           folder_id = excluded.folder_id,
           folder_path = excluded.folder_path,
           file_name = excluded.file_name,
           mime_type = excluded.mime_type,
           file_size = excluded.file_size,
           width = excluded.width,
           height = excluded.height,
           captured_at = coalesce(excluded.captured_at, public.media.captured_at),
           uploaded_at = coalesce(excluded.uploaded_at, public.media.uploaded_at),
           uploaded_by = coalesce(excluded.uploaded_by, public.media.uploaded_by),
           metadata = public.media.metadata || excluded.metadata,
           status = 'ACTIVE',
           embedding_status = case
             when public.media.embedding_status = 'completed'
              and public.media.file_size is not distinct from excluded.file_size
              and public.media.metadata->>'eTag' is not distinct from excluded.metadata->>'eTag'
             then public.media.embedding_status
             else 'pending'
           end,
           embedding_queued_at = case
             when public.media.embedding_status = 'completed'
              and public.media.file_size is not distinct from excluded.file_size
              and public.media.metadata->>'eTag' is not distinct from excluded.metadata->>'eTag'
             then public.media.embedding_queued_at
             else now()
           end,
           updated_at = now()
     returning *`,
    [
      input.eventId || null,
      input.clientId || null,
      input.categoryId || null,
      input.oneDriveItemId,
      input.oneDriveDriveId,
      input.folderId || null,
      input.folderPath || null,
      input.fileName,
      input.mimeType || null,
      input.fileSize || null,
      input.width || null,
      input.height || null,
      input.capturedAt || null,
      input.uploadedAt || null,
      input.uploadedBy || null,
      JSON.stringify(input.metadata || {}),
    ],
  );
  return rows[0];
}

export async function getMediaMetadataById(mediaId) {
  const db = database();
  const { rows } = await db.query(
    `select
       media.*,
       events.name as event_name,
       events.location as event_location,
       clients.name as client_name,
       clients.account_manager_id as client_account_manager_id
     from public.media media
     left join public.events events on events.id = media.event_id
     left join public.clients clients on clients.id = coalesce(media.client_id, events.client_id)
     where media.id = $1::uuid
     limit 1`,
    [mediaId],
  );
  return rows[0] || null;
}
