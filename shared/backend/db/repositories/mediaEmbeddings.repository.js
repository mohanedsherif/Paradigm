import { getDatabasePool } from '../client.js';

export const MULTIMODAL_EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_MULTIMODAL_EMBEDDING_SPACE = 'ViT-L-14:openai';
export const DEFAULT_EMBEDDING_MODEL_NAME = 'open_clip';
export const DEFAULT_EMBEDDING_MODEL_VERSION = 'ViT-L-14:openai';

function requireDatabase() {
  const database = getDatabasePool();
  if (!database) throw new Error('DATABASE_URL is required for media embedding persistence.');
  return database;
}

export function toVectorLiteral(values) {
  if (!Array.isArray(values) || values.length !== MULTIMODAL_EMBEDDING_DIMENSIONS) {
    throw new Error(`A media embedding must contain exactly ${MULTIMODAL_EMBEDDING_DIMENSIONS} values.`);
  }
  if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) {
    throw new Error('A media embedding may only contain finite numeric values.');
  }
  return `[${values.join(',')}]`;
}

export async function upsertMediaEmbedding({
  mediaId,
  embedding,
  embeddingSpace = DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  embeddingModel = DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  modelName = DEFAULT_EMBEDDING_MODEL_NAME,
  modelVersion = DEFAULT_EMBEDDING_MODEL_VERSION,
  architecture = 'ViT-L-14',
  pretrained = 'openai',
  dimensions = MULTIMODAL_EMBEDDING_DIMENSIONS,
  source = 'image',
  contentSha256 = null,
}) {
  const database = requireDatabase();
  const { rows } = await database.query(
    `insert into public.media_embeddings
       (media_id, embedding_space, embedding_model, source, embedding, content_sha256,
        model_name, architecture, pretrained, model_version, dimensions, is_active, updated_at)
     values ($1, $2, $3, $4, $5::extensions.vector, $6, $7, $8, $9, $10, $11, true, now())
     on conflict (media_id, embedding_space, source) do update
       set embedding_model = excluded.embedding_model,
           embedding = excluded.embedding,
           content_sha256 = excluded.content_sha256,
           model_name = excluded.model_name,
           architecture = excluded.architecture,
           pretrained = excluded.pretrained,
           model_version = excluded.model_version,
           dimensions = excluded.dimensions,
           is_active = true,
           updated_at = now()
     returning *`,
    [
      mediaId, embeddingSpace, embeddingModel, source, toVectorLiteral(embedding), contentSha256,
      modelName, architecture, pretrained, modelVersion, dimensions,
    ],
  );
  await database.query(
    `update public.media
     set embedding_status = 'completed',
           embedding_model_name = $2,
           embedding_model_version = $3,
           embedding_model = $2,
           embedding_version = $3,
           embedding_dimension = $4,
           embedding_source_file_hash = $5,
           embedding_last_error = null,
           embedded_at = now(),
           updated_at = now()
     where id = $1`,
    [mediaId, modelName, modelVersion, dimensions, contentSha256],
  );
  await database.query(
    `update public.media
     set processing_status = case
           when classification_status = 'review' then 'needs_review'
           when classification_status = 'completed' then 'searchable'
           else 'generating_embedding'
         end,
         searchable_at = case when classification_status = 'completed' then now() else searchable_at end,
         processed_at = case when classification_status in ('completed', 'review') then now() else processed_at end,
         updated_at = now()
     where id = $1`,
    [mediaId],
  );
  return rows[0];
}

export async function searchMediaByEmbedding({
  embedding,
  embeddingSpace = DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  limit = 20,
  clientId = null,
  eventId = null,
}) {
  const database = requireDatabase();
  const { rows } = await database.query(
    `select * from public.search_media_by_embedding(
       $1::extensions.vector, $2, $3, $4::uuid, $5::uuid
     )`,
    [toVectorLiteral(embedding), embeddingSpace, limit, clientId, eventId],
  );
  return rows;
}

// Shared by every authorization mode: internal cross-department search scopes
// by role/own-upload ($6 = a uuid or null), while department-scoped search
// (e.g. Account Manager Admin) scopes by an explicit event allowlist instead.
// Every mode still shares the same completeness/status/review-gate/metadata
// filters below so a new caller cannot accidentally skip one of those checks.
function buildMediaSemanticSearchSql(authorizationClause) {
  return `select
       media.id as media_id,
       media.file_name,
       media.extension,
       media.mime_type,
       media.file_size,
       media.width,
       media.height,
       media.folder_path,
       media.onedrive_path,
       media.onedrive_drive_id,
       media.onedrive_item_id,
       media.metadata,
       media.created_at,
       media.uploaded_at,
       media.embedding_status,
       media.sha256,
       media.duplicate_of_media_id,
       media.primary_category,
       media.manual_category,
       media.category,
       media.media_phase,
       media.media_group,
       media.media_type,
       media.design_version,
       media.approval_status,
       media.classification_status,
       media.classification_confidence,
       media.captured_at,
       events.id as event_id,
       events.event_date,
       events.name as event_name,
       events.location as event_location,
       clients.id as client_id,
       clients.name as client_name,
       clients.account_manager_id,
       categories.slug as category_slug,
       categories.name as category_name,
       coalesce(media.manual_category, media.category, media.primary_category, categories.slug) as effective_category,
       coalesce(detection_data.detections, '[]'::jsonb) as detections,
       1 - (embeddings.embedding <=> $1::extensions.vector) as similarity
     from public.media media
     join public.media_embeddings embeddings
       on embeddings.media_id = coalesce(media.duplicate_of_media_id, media.id)
     left join public.events events on events.id = media.event_id
     left join public.clients clients on clients.id = coalesce(media.client_id, events.client_id)
     left join public.media_categories categories on categories.id = media.category_id
     left join lateral (
       select jsonb_agg(jsonb_build_object(
         'className', detections.class_name,
         'confidence', detections.confidence,
         'boundingBox', case when detections.x1 is null then null else jsonb_build_object(
           'x1', detections.x1, 'y1', detections.y1, 'x2', detections.x2, 'y2', detections.y2
         ) end,
         'modelName', detections.model_name,
         'modelVersion', detections.model_version
       ) order by detections.confidence desc) as detections
       from public.media_detections detections
       where detections.media_id = coalesce(media.duplicate_of_media_id, media.id)
     ) detection_data on true
     where embeddings.is_active
       and embeddings.embedding_space = $2
       and media.status = 'ACTIVE'
       and media.source_status = 'available'
       and (media.mime_type like 'image/%' or media.media_type in ('photo', 'design'))
       and (
         media.embedding_status = 'completed'
         or (media.duplicate_of_media_id is not null and embeddings.is_active)
       )
       -- Photographer task media is private to the processing/review queue
       -- until the human approval gate has completed. Other established media
       -- keeps its existing library visibility contract.
       and (media.task_id is null or media.review_status = 'SEARCHABLE')
       and ($4::uuid is null or media.client_id = $4::uuid)
       and ($5::uuid is null or media.event_id = $5::uuid)
       and ($7::text is null or coalesce(events.location, media.metadata->>'location', '') ilike '%' || $7 || '%')
       and ($8::uuid is null or clients.account_manager_id = $8::uuid)
       and ($9::date is null or coalesce(media.captured_at::date, events.event_date, media.uploaded_at::date) >= $9::date)
       and ($10::date is null or coalesce(media.captured_at::date, events.event_date, media.uploaded_at::date) <= $10::date)
       and ($11::text is null or lower(coalesce(media.extension, split_part(media.file_name, '.', 2), media.mime_type)) = lower($11))
       and ($12::text is null or lower(coalesce(media.manual_category, media.category, media.primary_category, categories.slug, categories.name)) = lower($12))
       and ($13::text is null or lower(media.media_phase) = lower($13))
       and ($14::text is null or lower(media.media_group) = lower($14))
       and ($15::text is null or lower(coalesce(media.media_type, '')) = lower($15))
       and ($16::text is null or lower(coalesce(media.approval_status, '')) = lower($16))
       and ($17::text is null or lower(coalesce(media.design_version, '')) = lower($17))
       and ($18::int is null or extract(year from coalesce(media.captured_at, events.event_date::timestamptz, media.uploaded_at)) = $18)
       and ($19::int is null or extract(month from coalesce(media.captured_at, events.event_date::timestamptz, media.uploaded_at)) = $19)
       and ${authorizationClause}
     order by embeddings.embedding <=> $1::extensions.vector
     limit $3`;
}

function semanticSearchFilterValues({
  location, accountManagerId, dateFrom, dateTo, fileType, category, mediaPhase,
  mediaGroup, mediaType, approvalStatus, designVersion, year, month,
}) {
  return [
    location || null,
    accountManagerId || null,
    dateFrom || null,
    dateTo || null,
    fileType ? String(fileType).replace(/^\./, '').toLowerCase() : null,
    category || null,
    mediaPhase || null,
    mediaGroup || null,
    mediaType || null,
    approvalStatus || null,
    designVersion || null,
    year ? Number(year) : null,
    month ? Number(month) : null,
  ];
}

export async function searchAuthorizedMediaByEmbedding({
  actor,
  embedding,
  embeddingSpace = DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  limit = 50,
  clientId = null,
  eventId = null,
  location = null,
  accountManagerId = null,
  dateFrom = null,
  dateTo = null,
  fileType = null,
  category = null,
  mediaPhase = null,
  mediaGroup = null,
  mediaType = null,
  approvalStatus = null,
  designVersion = null,
  year = null,
  month = null,
}) {
  const actorProfileId = actor?.profileId || actor?.id;
  if (!actorProfileId) throw new Error('Authenticated user is required for semantic media search.');
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const requiredPermissions = actor.role === 'manager'
    ? ['media.view_all_departments']
    : actor.role === 'studio'
      ? ['media.view_studio']
      : actor.role === 'studio_admin'
        ? ['media.view_studio', 'studio.media.view_all']
        : actor.role === 'super_admin'
          ? ['*']
          : [];
  const actorPermissions = Array.isArray(actor.permissions) ? actor.permissions : [];
  if (!requiredPermissions.length || !(actorPermissions.includes('*') || actorPermissions.some((permission) => requiredPermissions.includes(permission)))) {
    const error = new Error('Semantic media search is not enabled for this role.');
    error.status = 403;
    error.code = 'SEMANTIC_MEDIA_SEARCH_ROLE_DISABLED';
    throw error;
  }

  const database = requireDatabase();
  const elevated = ['super_admin', 'manager', 'studio_admin'].includes(actor.role);

  const authorizationClause = elevated
    ? '$6::uuid is null'
    : 'media.uploaded_by = $6::uuid';
  const { rows } = await database.query(
    buildMediaSemanticSearchSql(authorizationClause),
    [
      toVectorLiteral(embedding),
      embeddingSpace,
      safeLimit,
      clientId,
      eventId,
      elevated ? null : actorProfileId,
      ...semanticSearchFilterValues({
        location, accountManagerId, dateFrom, dateTo, fileType, category,
        mediaPhase, mediaGroup, mediaType, approvalStatus, designVersion, year, month,
      }),
    ],
  );
  return rows;
}

// Department-scoped search for callers (Account Manager Admin) whose access
// is defined by an explicit list of events they administer rather than by an
// internal cross-department role/own-upload rule. An empty allowlist means
// no accessible events, so it short-circuits instead of running a query that
// would otherwise match `= any('{}')` (i.e. correctly nothing, but pointless).
export async function searchMediaByEmbeddingForEventScope({
  eventIds,
  embedding,
  embeddingSpace = DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  limit = 50,
  clientId = null,
  eventId = null,
  location = null,
  accountManagerId = null,
  dateFrom = null,
  dateTo = null,
  fileType = null,
  category = null,
  mediaPhase = null,
  mediaGroup = null,
  mediaType = null,
  approvalStatus = null,
  designVersion = null,
  year = null,
  month = null,
}) {
  const scopedEventIds = Array.from(new Set((Array.isArray(eventIds) ? eventIds : []).map((value) => String(value || '')).filter(Boolean)));
  if (!scopedEventIds.length) return [];

  const database = requireDatabase();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const { rows } = await database.query(
    buildMediaSemanticSearchSql('media.event_id = any($6::uuid[])'),
    [
      toVectorLiteral(embedding),
      embeddingSpace,
      safeLimit,
      clientId,
      eventId,
      scopedEventIds,
      ...semanticSearchFilterValues({
        location, accountManagerId, dateFrom, dateTo, fileType, category,
        mediaPhase, mediaGroup, mediaType, approvalStatus, designVersion, year, month,
      }),
    ],
  );
  return rows;
}

export async function markMediaEmbeddingStatus(mediaId, status, patch = {}) {
  const database = requireDatabase();
  const allowed = new Set(['pending', 'processing', 'completed', 'failed', 'retrying']);
  if (!allowed.has(status)) throw new Error(`Unsupported media embedding status: ${status}`);
  const { rows } = await database.query(
    `update public.media
       set embedding_status = $2,
           embedding_last_error = $3,
           embedding_retry_count = case when $2 in ('failed', 'retrying') then embedding_retry_count + 1 else embedding_retry_count end,
           embedding_started_at = case when $2 = 'processing' then now() else embedding_started_at end,
           embedding_queued_at = case when $2 in ('pending', 'retrying') then now() else embedding_queued_at end,
           processing_status = case when $2 = 'processing' then 'generating_embedding' when $2 = 'failed' then 'failed' else processing_status end,
           updated_at = now()
     where id = $1
     returning *`,
    [mediaId, status, patch.lastError || null],
  );
  if (status === 'failed') {
    await database.query(
      `update public.media_embeddings
       set is_active = false, updated_at = now()
       where media_id = $1 and is_active`,
      [mediaId],
    );
  }
  return rows[0] || null;
}

export async function findMediaNeedingEmbedding({
  limit = 50,
  embeddingSpace = DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  modelName = DEFAULT_EMBEDDING_MODEL_NAME,
  modelVersion = DEFAULT_EMBEDDING_MODEL_VERSION,
  failedOnly = false,
  eventId = null,
  clientId = null,
  maxRetries = 3,
} = {}) {
  const database = requireDatabase();
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 50));
  const { rows } = await database.query(
    `select media.*
     from public.media media
     where media.status = 'ACTIVE'
       and (media.mime_type like 'image/%' or media.media_type in ('photo', 'design'))
       and media.duplicate_of_media_id is null
       and media.sha256 is not null
       and ($2::uuid is null or media.event_id = $2::uuid)
       and ($3::uuid is null or media.client_id = $3::uuid)
       and (
         ($4::boolean and media.embedding_status in ('failed', 'retrying') and media.embedding_retry_count < $5)
         or (
           not $4::boolean
           and (
             media.embedding_status in ('pending', 'retrying')
             or media.embedding_status is null
             or (
               media.embedding_retry_count < $5
               and (
                 media.embedding_model_name is distinct from $6
                 or media.embedding_model_version is distinct from $7
                 or media.embedding_dimension is distinct from $8
                 or not exists (
                   select 1 from public.media_embeddings embeddings
                   where embeddings.media_id = media.id
                     and embeddings.embedding_space = $9
                     and embeddings.source = 'image'
                     and embeddings.is_active
                 )
               )
             )
           )
         )
       )
     order by media.updated_at asc
     limit $1`,
    [
      safeLimit,
      eventId,
      clientId,
      Boolean(failedOnly),
      maxRetries,
      modelName,
      modelVersion,
      MULTIMODAL_EMBEDDING_DIMENSIONS,
      embeddingSpace,
    ],
  );
  return rows;
}
