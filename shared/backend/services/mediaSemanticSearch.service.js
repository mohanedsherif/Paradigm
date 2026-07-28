import { embedText } from './clipEmbedding.service.js';
import { searchAuthorizedMediaByEmbedding } from '../db/repositories/mediaEmbeddings.repository.js';
import { createSignedMediaAccessPath } from './mediaAccessToken.service.js';
import { searchOneDriveMedia } from './oneDriveMediaSearch.service.js';

function clampLimit(limit) {
  const value = Number(limit || 50);
  if (!Number.isFinite(value)) return 50;
  return Math.min(Math.max(Math.trunc(value), 1), 100);
}

function nullableUuid(value) {
  const text = String(value || '').trim();
  return text || null;
}

function oneDriveWebUrl(row) {
  const metadata = row.metadata || {};
  return metadata.webUrl || metadata.oneDriveWebUrl || metadata.web_url || '';
}

function toResult(row, actor) {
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
    } : null,
    client: row.client_id ? {
      id: row.client_id,
      name: row.client_name,
    } : null,
    similarity: Number(row.similarity || 0),
    embeddingStatus: row.embedding_status,
    createdAt: row.created_at,
    uploadedAt: row.uploaded_at,
    metadata: row.metadata || {},
  };
}

function toOneDriveFallbackResult(item = {}) {
  return {
    id: `onedrive:${item.id}`,
    mediaId: '',
    name: item.name,
    mimeType: item.mimeType,
    size: item.size,
    width: null,
    height: null,
    folderPath: item.folderPath,
    oneDrive: {
      driveId: item.driveId,
      itemId: item.id,
      webUrl: item.webUrl,
    },
    thumbnailUrl: item.thumbnailUrl,
    previewUrl: item.thumbnailUrl,
    authorizedPreviewUrl: item.thumbnailUrl,
    downloadUrl: item.downloadUrl,
    allowDownload: Boolean(item.downloadUrl),
    event: item.event ? {
      id: '',
      name: item.event,
      location: item.location,
    } : null,
    client: null,
    similarity: 1,
    embeddingStatus: 'onedrive_keyword_fallback',
    createdAt: item.createdAt,
    uploadedAt: item.createdAt,
    metadata: {
      fallback: 'onedrive_keyword',
      category: item.category,
      date: item.date,
    },
  };
}

function shouldUseOneDriveFallback(error) {
  return error?.code === 'CLIP_EMBEDDING_NOT_CONFIGURED'
    || error?.code === 'CLIP_EMBEDDING_REQUEST_FAILED'
    || error?.code === 'CLIP_EMBEDDING_TIMEOUT'
    || error?.code === 'CLIP_EMBEDDING_DIMENSION_MISMATCH'
    || error?.code === 'CLIP_EMBEDDING_INVALID'
    || error?.code === '42P01'
    || error?.code === '42703'
    || error?.code === '42883';
}

async function searchOneDriveFallback(trimmedQuery, limit) {
  const fallback = await searchOneDriveMedia({
    q: trimmedQuery,
    limit: clampLimit(limit),
  });

  return {
    query: trimmedQuery,
    modelName: 'OneDrive',
    modelVersion: 'keyword fallback',
    embeddingSpace: 'onedrive-keyword',
    searchMode: 'onedrive_keyword_fallback',
    items: (fallback.items || [])
      .filter((item) => item.type !== 'folder')
      .map(toOneDriveFallbackResult),
    total: fallback.total || 0,
  };
}

export async function searchMediaSemantically({ query, limit, clientId, eventId }, actor) {
  const trimmedQuery = String(query || '').trim();
  if (!trimmedQuery) {
    const error = new Error('A semantic search query is required.');
    error.status = 400;
    error.code = 'SEMANTIC_QUERY_REQUIRED';
    throw error;
  }

  let embedded;
  let rows;

  try {
    embedded = await embedText(trimmedQuery);
    rows = await searchAuthorizedMediaByEmbedding({
      actor,
      embedding: embedded.embedding,
      embeddingSpace: embedded.embeddingSpace,
      limit: clampLimit(limit),
      clientId: nullableUuid(clientId),
      eventId: nullableUuid(eventId),
    });
  } catch (error) {
    if (shouldUseOneDriveFallback(error)) {
      return searchOneDriveFallback(trimmedQuery, limit);
    }
    throw error;
  }

  if (!rows.length) {
    return searchOneDriveFallback(trimmedQuery, limit);
  }

  return {
    query: trimmedQuery,
    modelName: embedded.modelName,
    modelVersion: embedded.modelVersion,
    embeddingSpace: embedded.embeddingSpace,
    items: rows.map((row) => toResult(row, actor)),
    total: rows.length,
  };
}
