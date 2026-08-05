import { getDatabasePool, withTransaction } from '../client.js';

function requireDatabase() {
  const database = getDatabasePool();
  if (!database) throw new Error('DATABASE_URL is required for YOLO detection persistence.');
  return database;
}

function finiteOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizeDetection(detection = {}, index) {
  const box = detection.bbox || detection.boundingBox || {};
  const confidence = Number(detection.score ?? detection.confidence);
  if (!String(detection.category || detection.class_name || '').trim()) {
    throw new Error(`YOLO detection ${index} is missing a category.`);
  }
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new Error(`YOLO detection ${index} has an invalid confidence.`);
  }
  return {
    index,
    className: String(detection.category || detection.class_name).trim().toLowerCase(),
    modelLabel: String(detection.model_label || detection.modelLabel || '').trim() || null,
    confidence,
    x1: finiteOrNull(box.xmin ?? box.x1),
    y1: finiteOrNull(box.ymin ?? box.y1),
    x2: finiteOrNull(box.xmax ?? box.x2),
    y2: finiteOrNull(box.ymax ?? box.y2),
    areaRatio: finiteOrNull(detection.area_ratio),
    metadata: {
      source: detection.source || null,
      rawScore: finiteOrNull(detection.raw_score),
      smallObjectFallback: Boolean(detection.small_object_fallback),
      visualValidation: detection.visual_validation || null,
    },
  };
}

export async function replaceMediaDetections({
  mediaId,
  detections,
  primaryCategory,
  classificationReason = null,
  categoryScores = {},
  modelName,
  modelVersion,
}) {
  const normalized = (detections || []).map(normalizeDetection);
  const category = String(primaryCategory || '').trim().toLowerCase() || 'review';
  const status = category === 'review' ? 'review' : 'completed';
  const confidenceValues = Object.values(categoryScores || {}).map(Number).filter(Number.isFinite);
  const confidence = confidenceValues.length ? Math.min(1, Math.max(...confidenceValues)) : null;

  return withTransaction(async (client) => {
    const canonical = await client.query(
      `select coalesce(duplicate_of_media_id, id) as media_id
       from public.media where id = $1::uuid for update`,
      [mediaId],
    );
    if (!canonical.rowCount) throw new Error(`Media ${mediaId} was not found.`);
    const canonicalMediaId = canonical.rows[0].media_id;

    await client.query(
      `delete from public.media_detections
       where media_id = $1 and model_name = $2 and model_version = $3`,
      [canonicalMediaId, modelName, modelVersion],
    );

    for (const item of normalized) {
      await client.query(
        `insert into public.media_detections
          (media_id, detection_index, class_name, model_label, confidence,
           x1, y1, x2, y2, area_ratio, model_name, model_version, metadata)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)`,
        [
          canonicalMediaId, item.index, item.className, item.modelLabel, item.confidence,
          item.x1, item.y1, item.x2, item.y2, item.areaRatio, modelName, modelVersion,
          JSON.stringify(item.metadata),
        ],
      );
    }

    const { rows } = await client.query(
      `update public.media
       set classification_status = $2,
           primary_category = $3,
           classification_confidence = $4,
           classification_reason = $5,
           metadata = metadata || jsonb_build_object('yoloCategoryScores', $6::jsonb),
           processing_status = case when embedding_status = 'completed' then 'completed' else 'partial' end,
           processing_error = null,
           processed_at = case when embedding_status = 'completed' then now() else processed_at end,
           updated_at = now()
       where id = $1
       returning *`,
      [canonicalMediaId, status, category, confidence, classificationReason, JSON.stringify(categoryScores || {})],
    );
    return { media: rows[0], detections: normalized };
  });
}

// Resolves a media_files row (submissionId + originalFileName) to its
// ingested public.media counterpart, using the same join key documented in
// accountManagerCommercial.service.js's enrichMediaWithDetections().
export async function findMediaBySubmissionAndFileName(submissionId, originalFileName) {
  const database = getDatabasePool();
  if (!database || submissionId === undefined || submissionId === null || !originalFileName) return null;
  const { rows } = await database.query(
    `select canonical.*
     from public.media location
     join public.media canonical on canonical.id = coalesce(location.duplicate_of_media_id, location.id)
     where location.metadata->>'submissionId' = $1
       and location.metadata->>'originalFileName' = $2
       and location.status = 'ACTIVE'
       and location.source_status = 'available'
     order by location.created_at desc
     limit 1`,
    [String(submissionId), originalFileName],
  );
  return rows[0] || null;
}

export async function findActiveMediaByOneDriveLocation(driveId, itemId) {
  const database = getDatabasePool();
  if (!database || !driveId || !itemId) return null;
  const { rows } = await database.query(
    `select canonical.*
     from public.media location
     join public.media canonical on canonical.id = coalesce(location.duplicate_of_media_id, location.id)
     where location.onedrive_drive_id = $1
       and location.onedrive_item_id = $2
       and location.status = 'ACTIVE'
       and location.source_status = 'available'
     limit 1`,
    [driveId, itemId],
  );
  return rows[0] || null;
}

export async function findMediaForYoloArtifact(fileName) {
  const database = requireDatabase();
  const { rows } = await database.query(
    `select * from public.media
     where lower(file_name) = lower($1)
        or lower(regexp_replace(file_name, '\\([0-9]+\\)(\\.[^.]+)$', '\\1')) =
           lower(regexp_replace($1, '\\([0-9]+\\)(\\.[^.]+)$', '\\1'))
     order by duplicate_of_media_id nulls first, created_at
     limit 1`,
    [fileName],
  );
  return rows[0] || null;
}

export async function findMediaNeedingClassification({ limit = 16, failedOnly = false, maxRetries = 3 } = {}) {
  const database = requireDatabase();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 16));
  const { rows } = await database.query(
    `select * from public.media
     where status = 'ACTIVE'
       and source_status = 'available'
       and mime_type in ('image/jpeg', 'image/png', 'image/webp')
       and duplicate_of_media_id is null
       and sha256 is not null
       and (
         ($2::boolean and classification_status = 'failed' and processing_retry_count < $3)
         or (not $2::boolean and classification_status in ('pending', 'failed') and processing_retry_count < $3)
       )
     order by updated_at
     limit $1`,
    [safeLimit, Boolean(failedOnly), maxRetries],
  );
  return rows;
}

// Bridges the AI pipeline (public.media/public.media_detections) into the
// Account Manager photography review screen, which otherwise only sees the
// generic-collection media_files rows with no YOLO signal at all.
// ingestOneDriveMediaItem() (oneDriveMediaIngestion.service.js) stamps
// metadata.photographerTaskId/submissionId/originalFileName on every media
// row it creates for a photographer upload — the same join key already used
// by mediaEmbeddingScheduler.worker.js's refreshPhotographerTaskProcessingState().
export async function listMediaWithDetectionsByPhotographerTask(photographerTaskId) {
  const database = getDatabasePool();
  if (!database) return [];
  const { rows } = await database.query(
    `select
       location.id,
       canonical.classification_status,
       canonical.primary_category,
       canonical.manual_category,
       canonical.classification_confidence,
       location.metadata,
       coalesce(
         json_agg(
           json_build_object('label', d.class_name, 'confidence', d.confidence)
           order by d.confidence desc
         ) filter (where d.id is not null),
         '[]'::json
       ) as detections
     from public.media location
     join public.media canonical on canonical.id = coalesce(location.duplicate_of_media_id, location.id)
     left join public.media_detections d on d.media_id = canonical.id
     where location.metadata->>'photographerTaskId' = $1
       and location.status = 'ACTIVE'
       and location.source_status = 'available'
     group by location.id, canonical.id`,
    [String(photographerTaskId)],
  );
  return rows;
}

export async function markMediaClassificationStatus(mediaId, status, lastError = null) {
  const allowed = new Set(['pending', 'processing', 'completed', 'review', 'failed', 'skipped_duplicate']);
  if (!allowed.has(status)) throw new Error(`Unsupported classification status: ${status}`);
  const database = requireDatabase();
  const { rows } = await database.query(
    `update public.media
     set classification_status = $2,
         processing_status = case
           when $2 = 'processing' then 'processing'
           when $2 = 'failed' and embedding_status = 'completed' then 'partial'
           when $2 = 'failed' then 'failed'
           else processing_status
         end,
         processing_error = $3,
         processing_retry_count = case when $2 = 'failed' then processing_retry_count + 1 else processing_retry_count end,
         last_attempt_at = case when $2 = 'processing' then now() else last_attempt_at end,
         updated_at = now()
     where id = $1
     returning *`,
    [mediaId, status, lastError],
  );
  return rows[0] || null;
}
