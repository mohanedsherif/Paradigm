import { getDatabasePool } from '../client.js';

export async function createMediaMetadata(input) {
  const db = getDatabasePool();
  const { rows } = await db.query(`insert into public.media (event_id,client_id,category_id,onedrive_item_id,onedrive_drive_id,folder_id,folder_path,file_name,mime_type,file_size,uploaded_by,metadata)
    values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb) returning *`, [input.eventId || null, input.clientId || null, input.categoryId || null, input.oneDriveItemId || null, input.oneDriveDriveId || null, input.folderId || null, input.folderPath || null, input.fileName, input.mimeType || null, input.fileSize || null, input.uploadedBy || null, JSON.stringify(input.metadata || {})]);
  return rows[0];
}
