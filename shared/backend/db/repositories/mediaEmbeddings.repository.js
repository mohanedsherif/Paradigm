import { getDatabasePool } from '../client.js';

export const MULTIMODAL_EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_MULTIMODAL_EMBEDDING_SPACE = 'clip-vit-large-patch14';
export const DEFAULT_EMBEDDING_MODEL_NAME = 'open_clip';
export const DEFAULT_EMBEDDING_MODEL_VERSION = 'ViT-L-14:clip-vit-large-patch14';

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
  source = 'image',
  contentSha256 = null,
}) {
  const database = requireDatabase();
  const { rows } = await database.query(
    `insert into public.media_embeddings
       (media_id, embedding_space, embedding_model, source, embedding, content_sha256, is_active, updated_at)
     values ($1, $2, $3, $4, $5::extensions.vector, $6, true, now())
     on conflict (media_id, embedding_space, source) do update
       set embedding_model = excluded.embedding_model,
           embedding = excluded.embedding,
           content_sha256 = excluded.content_sha256,
           is_active = true,
           updated_at = now()
     returning *`,
    [mediaId, embeddingSpace, embeddingModel, source, toVectorLiteral(embedding), contentSha256],
  );
  await database.query(
    `update public.media
       set embedding_status = 'completed',
           embedding_model_name = $2,
           embedding_model_version = $3,
           embedding_dimension = $4,
           embedding_source_file_hash = $5,
           embedding_last_error = null,
           embedded_at = now(),
           updated_at = now()
     where id = $1`,
    [mediaId, modelName, modelVersion, MULTIMODAL_EMBEDDING_DIMENSIONS, contentSha256],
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

export async function searchAuthorizedMediaByEmbedding({
  actor,
  embedding,
  embeddingSpace = DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  limit = 50,
  clientId = null,
  eventId = null,
}) {
  const actorProfileId = actor?.profileId || actor?.id;
  if (!actorProfileId) throw new Error('Authenticated user is required for semantic media search.');
  const database = requireDatabase();
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const elevated = ['super_admin', 'manager', 'studio_admin', 'account_manager_admin'].includes(actor.role);
  if (!elevated && !['studio', 'account_manager'].includes(actor.role)) {
    const error = new Error('Semantic media search is not enabled for this role.');
    error.status = 403;
    error.code = 'SEMANTIC_MEDIA_SEARCH_ROLE_DISABLED';
    throw error;
  }

  const authorizationClause = elevated
    ? 'true'
    : actor.role === 'studio'
      ? 'media.uploaded_by = $6::uuid'
      : 'clients.account_manager_id = $6::uuid';
  const values = [
    toVectorLiteral(embedding),
    embeddingSpace,
    safeLimit,
    clientId,
    eventId,
  ];
  if (!elevated) values.push(actorProfileId);
  const { rows } = await database.query(
    `select
       media.id as media_id,
       media.file_name,
       media.mime_type,
       media.file_size,
       media.width,
       media.height,
       media.folder_path,
       media.onedrive_drive_id,
       media.onedrive_item_id,
       media.metadata,
       media.created_at,
       media.uploaded_at,
       media.embedding_status,
       events.id as event_id,
       events.name as event_name,
       events.location as event_location,
       clients.id as client_id,
       clients.name as client_name,
       1 - (embeddings.embedding <=> $1::extensions.vector) as similarity
     from public.media_embeddings embeddings
     join public.media media on media.id = embeddings.media_id
     left join public.events events on events.id = media.event_id
     left join public.clients clients on clients.id = coalesce(media.client_id, events.client_id)
     where embeddings.is_active
       and embeddings.embedding_space = $2
       and media.status = 'ACTIVE'
       and media.mime_type like 'image/%'
       and ($4::uuid is null or media.client_id = $4::uuid)
       and ($5::uuid is null or media.event_id = $5::uuid)
       and ${authorizationClause}
     order by embeddings.embedding <=> $1::extensions.vector
     limit $3`,
    values,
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
           updated_at = now()
     where id = $1
     returning *`,
    [mediaId, status, patch.lastError || null],
  );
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
       and media.mime_type like 'image/%'
       and ($2::uuid is null or media.event_id = $2::uuid)
       and ($3::uuid is null or media.client_id = $3::uuid)
       and (
         ($4::boolean and media.embedding_status in ('failed', 'retrying') and media.embedding_retry_count < $5)
         or (
           not $4::boolean
           and (
             media.embedding_status in ('pending', 'retrying')
             or media.embedding_status is null
             or media.embedding_model_name is distinct from $6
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
