import { embedText } from './clipEmbedding.service.js';
import { searchAuthorizedMediaByEmbedding } from '../db/repositories/mediaEmbeddings.repository.js';
import { createSignedMediaAccessPath } from './mediaAccessToken.service.js';
import { hybridRank } from './mediaSearchRanking.service.js';
import { env } from '../config/env.js';

const semanticPermissionsByRole = {
  manager: ['media.view_all_departments'],
  studio: ['media.view_studio'],
  studio_admin: ['media.view_studio', 'studio.media.view_all'],
  super_admin: ['*'],
};

export function assertInternalSemanticMediaAccess(actor) {
  const allowedPermissions = semanticPermissionsByRole[actor?.role] || [];
  const actorPermissions = Array.isArray(actor?.permissions) ? actor.permissions : [];
  if (!allowedPermissions.length || !(actorPermissions.includes('*') || actorPermissions.some((permission) => allowedPermissions.includes(permission)))) {
    const error = new Error('Semantic media search is not enabled for this role.');
    error.status = 403;
    error.code = 'SEMANTIC_MEDIA_SEARCH_ROLE_DISABLED';
    throw error;
  }
}

export function clampLimit(limit) {
  const value = Number(limit || 50);
  if (!Number.isFinite(value)) return 50;
  return Math.min(Math.max(Math.trunc(value), 1), 100);
}

function nullableUuid(value) {
  const text = String(value || '').trim();
  if (text && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    const error = new Error('Invalid UUID search filter.');
    error.status = 400;
    error.code = 'SEMANTIC_FILTER_INVALID';
    throw error;
  }
  return text || null;
}

function oneDriveWebUrl(row) {
  const metadata = row.metadata || {};
  return metadata.webUrl || metadata.oneDriveWebUrl || metadata.web_url || '';
}

export function toResult(row, actor) {
  const previewUrl = createSignedMediaAccessPath(row.media_id, 'preview', actor);
  const downloadUrl = createSignedMediaAccessPath(row.media_id, 'download', actor);
  return {
    id: row.media_id,
    mediaId: row.media_id,
    name: row.file_name,
    mimeType: row.mime_type,
    size: row.file_size,
    width: row.width,
    height: row.height,
    folderPath: row.folder_path,
    // onedrive_path is only ever written after runPhotographerTaskOrganizationCore
    // confirms the OneDrive move (media.repository.js updateOneDriveMediaReview).
    // folder_path is the pre-organization staging location and is kept as a
    // fallback only for media never routed through that workflow (e.g. direct
    // OneDrive sync ingestion of already-organized library content).
    finalPath: row.onedrive_path || row.folder_path,
    oneDrive: {
      driveId: row.onedrive_drive_id,
      itemId: row.onedrive_item_id,
      webUrl: oneDriveWebUrl(row),
    },
    previewUrl,
    authorizedPreviewUrl: previewUrl,
    downloadUrl,
    allowDownload: true,
    event: row.event_id ? {
      id: row.event_id,
      name: row.event_name,
      location: row.event_location,
      date: row.event_date,
    } : null,
    client: row.client_id ? {
      id: row.client_id,
      name: row.client_name,
    } : null,
    similarity: Number(row.similarity || 0),
    primaryCategory: row.primary_category,
    manualCategory: row.manual_category,
    mediaPhase: row.media_phase,
    mediaGroup: row.media_group,
    mediaType: row.media_type,
    designVersion: row.design_version,
    approvalStatus: row.approval_status,
    category: row.effective_category,
    classificationStatus: row.classification_status,
    classificationConfidence: row.classification_confidence == null ? null : Number(row.classification_confidence),
    detections: Array.isArray(row.detections) ? row.detections : [],
    capturedAt: row.captured_at,
    fileType: row.extension || String(row.file_name || '').split('.').pop().toLowerCase(),
    embeddingStatus: row.embedding_status,
    createdAt: row.created_at,
    uploadedAt: row.uploaded_at,
    metadata: row.metadata || {},
  };
}

export function cleanOptional(value, maxLength = 200) {
  const text = String(value || '').trim();
  if (text.length > maxLength) {
    const error = new Error('Search filter is too long.');
    error.status = 400;
    error.code = 'SEMANTIC_FILTER_INVALID';
    throw error;
  }
  return text || null;
}

export function cleanDate(value) {
  const text = cleanOptional(value, 10);
  if (text && !/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const error = new Error('Date filters must use YYYY-MM-DD.');
    error.status = 400;
    error.code = 'SEMANTIC_FILTER_INVALID';
    throw error;
  }
  return text;
}

export function cleanIntegerFilter(value, { min, max, label }) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    const error = new Error(`${label} filter is invalid.`);
    error.status = 400;
    error.code = 'SEMANTIC_FILTER_INVALID';
    throw error;
  }
  return number;
}

export async function searchMediaSemantically(input, actor) {
  assertInternalSemanticMediaAccess(actor);
  const startedAt = performance.now();
  const trimmedQuery = String(input.query || '').replace(/\s+/g, ' ').trim();
  if (!trimmedQuery) {
    const error = new Error('A semantic search query is required.');
    error.status = 400;
    error.code = 'SEMANTIC_QUERY_REQUIRED';
    throw error;
  }
  if (trimmedQuery.length > 2_000) {
    const error = new Error('Semantic search query is too long.');
    error.status = 400;
    error.code = 'SEMANTIC_QUERY_TOO_LONG';
    throw error;
  }

  const resultLimit = clampLimit(input.limit);
  const embeddingStartedAt = performance.now();
  const embedded = await embedText(trimmedQuery);
  const textEmbeddingMs = performance.now() - embeddingStartedAt;
  const vectorStartedAt = performance.now();
  const rows = await searchAuthorizedMediaByEmbedding({
    actor,
    embedding: embedded.embedding,
    embeddingSpace: embedded.embeddingSpace,
    limit: Math.min(100, resultLimit * Math.max(1, env.mediaSearch.candidateMultiplier)),
    clientId: nullableUuid(input.clientId),
    eventId: nullableUuid(input.eventId),
    location: cleanOptional(input.location),
    accountManagerId: nullableUuid(input.accountManagerId),
    dateFrom: cleanDate(input.dateFrom),
    dateTo: cleanDate(input.dateTo),
    fileType: cleanOptional(input.fileType, 20),
    category: cleanOptional(input.category),
    mediaPhase: cleanOptional(input.mediaPhase),
    mediaGroup: cleanOptional(input.mediaGroup),
    mediaType: cleanOptional(input.mediaType),
    approvalStatus: cleanOptional(input.approvalStatus),
    designVersion: cleanOptional(input.designVersion),
    year: cleanIntegerFilter(input.year, { min: 1970, max: 2200, label: 'Year' }),
    month: cleanIntegerFilter(input.month, { min: 1, max: 12, label: 'Month' }),
  });
  const vectorSearchMs = performance.now() - vectorStartedAt;
  const items = hybridRank(
    rows.map((row) => toResult(row, actor)),
    trimmedQuery,
    {
      vector: env.mediaSearch.vectorWeight,
      metadata: env.mediaSearch.metadataWeight,
    },
  ).slice(0, resultLimit);
  const metrics = {
    textEmbeddingMs: Math.round(textEmbeddingMs * 100) / 100,
    vectorSearchMs: Math.round(vectorSearchMs * 100) / 100,
    totalMs: Math.round((performance.now() - startedAt) * 100) / 100,
  };
  console.log(JSON.stringify({
    event: 'semantic_media_search_completed',
    actorId: actor?.profileId || actor?.id,
    actorRole: actor?.role,
    resultCount: items.length,
    embeddingSpace: embedded.embeddingSpace,
    ...metrics,
  }));

  const response = {
    query: trimmedQuery,
    modelName: embedded.modelName,
    modelVersion: embedded.modelVersion,
    embeddingSpace: embedded.embeddingSpace,
    searchMode: 'hybrid_semantic_metadata_text',
    items,
    total: items.length,
  };
  if (input.debug && ['super_admin', 'manager', 'studio_admin'].includes(actor?.role)) {
    response.diagnostics = {
      weights: {
        vector: env.mediaSearch.vectorWeight,
        metadata: env.mediaSearch.metadataWeight,
      },
      metrics,
    };
  }
  return response;
}
