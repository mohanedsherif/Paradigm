import { getDatabasePool } from '../client.js';

export const MULTIMODAL_EMBEDDING_DIMENSIONS = 768;
export const DEFAULT_MULTIMODAL_EMBEDDING_SPACE = 'clip-vit-large-patch14';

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
