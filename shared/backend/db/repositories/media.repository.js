import { getDatabasePool, withTransaction } from '../client.js';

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
  database();
  const sha256 = String(input.sha256 || '').trim().toLowerCase() || null;
  if (sha256 && !/^[0-9a-f]{64}$/.test(sha256)) {
    throw new Error('OneDrive media SHA-256 must be 64 lowercase hexadecimal characters.');
  }

  return withTransaction(async (db) => {
    if (sha256) {
      await db.query('select pg_advisory_xact_lock(hashtext($1))', [sha256]);
    }

    const existingLocation = await db.query(
      `select id from public.media
       where onedrive_drive_id = $1 and onedrive_item_id = $2
       limit 1`,
      [input.oneDriveDriveId, input.oneDriveItemId],
    );
    const canonical = sha256
      ? await db.query(
        `select id from public.media
         where sha256 = $1
           and duplicate_of_media_id is null
           and ($2::uuid is null or id <> $2::uuid)
         order by created_at
         limit 1`,
        [sha256, existingLocation.rows[0]?.id || null],
      )
      : { rows: [] };
    const duplicateOfMediaId = canonical.rows[0]?.id || null;

    const { rows } = await db.query(
      `insert into public.media (
       event_id,
       client_id,
       category_id,
       onedrive_item_id,
       onedrive_drive_id,
       onedrive_parent_id,
       folder_id,
       folder_path,
       file_name,
       extension,
       mime_type,
       file_size,
       width,
       height,
       captured_at,
       uploaded_at,
       uploaded_by,
       metadata,
       sha256,
       duplicate_of_media_id,
       status,
       embedding_status,
       classification_status,
       processing_status,
       embedding_queued_at,
       updated_at
     )
     values (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
       $11, $12, $13, $14, $15, $16, $17, $18::jsonb, $19, $20,
       'ACTIVE',
       case when $20::uuid is null then 'pending' else 'skipped_duplicate' end,
       case when $20::uuid is null then 'pending' else 'skipped_duplicate' end,
       case when $20::uuid is null then 'queued' else 'skipped_duplicate' end,
       case when $20::uuid is null then now() else null end,
       now()
     )
     on conflict (onedrive_drive_id, onedrive_item_id) do update
       set event_id = coalesce(excluded.event_id, public.media.event_id),
           client_id = coalesce(excluded.client_id, public.media.client_id),
           category_id = coalesce(excluded.category_id, public.media.category_id),
           onedrive_parent_id = excluded.onedrive_parent_id,
           folder_id = excluded.folder_id,
           folder_path = excluded.folder_path,
           file_name = excluded.file_name,
           extension = excluded.extension,
           mime_type = excluded.mime_type,
           file_size = excluded.file_size,
           width = excluded.width,
           height = excluded.height,
           captured_at = coalesce(excluded.captured_at, public.media.captured_at),
           uploaded_at = coalesce(excluded.uploaded_at, public.media.uploaded_at),
           uploaded_by = coalesce(excluded.uploaded_by, public.media.uploaded_by),
           metadata = public.media.metadata || excluded.metadata,
           sha256 = excluded.sha256,
           duplicate_of_media_id = excluded.duplicate_of_media_id,
           status = case when public.media.source_status = 'deleted' then public.media.status else 'ACTIVE' end,
           embedding_status = case
             when excluded.duplicate_of_media_id is not null then 'skipped_duplicate'
             when public.media.sha256 is not distinct from excluded.sha256
             then public.media.embedding_status
             else 'pending'
           end,
           embedding_retry_count = case
             when public.media.sha256 is not distinct from excluded.sha256
             then public.media.embedding_retry_count else 0
           end,
           embedding_last_error = case
             when public.media.sha256 is not distinct from excluded.sha256
             then public.media.embedding_last_error else null
           end,
           classification_status = case
             when excluded.duplicate_of_media_id is not null then 'skipped_duplicate'
             when public.media.sha256 is not distinct from excluded.sha256
             then public.media.classification_status
             else 'pending'
           end,
           processing_status = case
             when excluded.duplicate_of_media_id is not null then 'skipped_duplicate'
             when public.media.sha256 is not distinct from excluded.sha256
             then public.media.processing_status
             else 'queued'
           end,
           embedding_queued_at = case
             when excluded.duplicate_of_media_id is not null then null
             when public.media.sha256 is not distinct from excluded.sha256
             then public.media.embedding_queued_at else now()
           end,
           updated_at = now()
     returning *`,
      [
        input.eventId || null,
        input.clientId || null,
        input.categoryId || null,
        input.oneDriveItemId,
        input.oneDriveDriveId,
        input.oneDriveParentId || null,
        input.folderId || null,
        input.folderPath || null,
        input.fileName,
        input.extension || null,
        input.mimeType || null,
        input.fileSize || null,
        input.width || null,
        input.height || null,
        input.capturedAt || null,
        input.uploadedAt || null,
        input.uploadedBy || null,
        JSON.stringify(input.metadata || {}),
        sha256,
        duplicateOfMediaId,
      ],
    );
    if (sha256 && !duplicateOfMediaId) {
      if (rows[0].embedding_status === 'pending') {
        await db.query(
          `update public.media_embeddings
           set is_active = false, updated_at = now()
           where media_id = $1 and content_sha256 is distinct from $2`,
          [rows[0].id, sha256],
        );
      } else {
        await db.query(
          `update public.media_embeddings
           set content_sha256 = $2, updated_at = now()
           where media_id = $1 and content_sha256 is null`,
          [rows[0].id, sha256],
        );
      }
    }
    if (input.requestId || input.taskId || input.mediaPhase || input.mediaGroup || input.category || input.mediaType || input.designType || input.designVersion || input.approvalStatus) {
      const enriched = await db.query(
        `update public.media
         set request_id = coalesce($2, request_id),
             task_id = coalesce($3, task_id),
             media_phase = coalesce($4, media_phase),
             media_group = coalesce($5, media_group),
             category = coalesce($6, category),
             media_type = coalesce($7, media_type),
             design_type = coalesce($8, design_type),
             design_version = coalesce($9, design_version),
             approval_status = coalesce($10, approval_status),
             updated_at = now()
         where id = $1
         returning *`,
        [
          rows[0].id,
          input.requestId || null,
          input.taskId || null,
          input.mediaPhase || null,
          input.mediaGroup || null,
          input.category || null,
          input.mediaType || null,
          input.designType || null,
          input.designVersion || null,
          input.approvalStatus || null,
        ],
      );
      return enriched.rows[0] || rows[0];
    }
    return rows[0];
  });
}

export async function updateOneDriveMediaWorkflowLocation({ driveId, itemId, categoryKey, parentDriveItemId }) {
  if (!driveId || !itemId) return null;
  const db = getDatabasePool();
  if (!db) return null;
  const { rows } = await db.query(
    `update public.media
     set onedrive_parent_id = coalesce($3, onedrive_parent_id),
         folder_id = coalesce($3, folder_id),
         metadata = metadata || jsonb_build_object('intakeCategory', $4::text),
         updated_at = now()
     where onedrive_drive_id = $1 and onedrive_item_id = $2
     returning *`,
    [driveId, itemId, parentDriveItemId || null, categoryKey || null],
  );
  return rows[0] || null;
}

export async function updateOneDriveMediaReview({ driveId, itemId, aiCategory, aiConfidence, reviewedCategory, finalCategory, reviewStatus, reviewedBy, approvedBy, approvedAt, canonicalFilename, onedrivePath, organizationError }) {
  if (!driveId || !itemId) return null;
  const db = getDatabasePool();
  if (!db) return null;
  const { rows } = await db.query(
    `update public.media
     set ai_category = coalesce($3, ai_category),
         ai_confidence = coalesce($4, ai_confidence),
         reviewed_category = coalesce($5, reviewed_category),
         final_category = coalesce($6, final_category),
         review_status = coalesce($7, review_status),
         reviewed_by_user_id = coalesce($8, reviewed_by_user_id),
         approved_by_user_id = coalesce($9, approved_by_user_id),
         approved_at = coalesce($10::timestamptz, approved_at),
         canonical_filename = coalesce($11, canonical_filename),
         onedrive_path = coalesce($12, onedrive_path),
         organization_error = $13,
         category = coalesce($6, $5, category),
         category_source = case when coalesce($6, $5) is null then category_source else 'manual' end,
         processing_status = case when $7 = 'SEARCHABLE' then 'searchable' when $7 = 'ORGANIZATION_FAILED' then 'failed' else processing_status end,
         searchable_at = case when $7 = 'SEARCHABLE' then now() else searchable_at end,
         approval_status = case when $7 in ('APPROVED', 'ORGANIZING', 'SEARCHABLE') then 'approved' else approval_status end,
         updated_at = now()
     where onedrive_drive_id = $1 and onedrive_item_id = $2
     returning *`,
    [driveId, itemId, aiCategory || null, Number.isFinite(Number(aiConfidence)) ? Number(aiConfidence) : null, reviewedCategory || null, finalCategory || null, reviewStatus || null, reviewedBy || null, approvedBy || null, approvedAt || null, canonicalFilename || null, onedrivePath || null, organizationError || null],
  );
  return rows[0] || null;
}

export async function markOneDriveMediaWorkflowDeleted({ driveId, itemId }) {
  if (!driveId || !itemId) return null;
  const db = getDatabasePool();
  if (!db) return null;
  const { rows } = await db.query(
    `update public.media
     set status = 'INACTIVE',
         source_status = 'deleted',
         metadata = metadata || jsonb_build_object('workflowDeleted', true),
         updated_at = now()
     where onedrive_drive_id = $1 and onedrive_item_id = $2
     returning *`,
    [driveId, itemId],
  );
  return rows[0] || null;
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
