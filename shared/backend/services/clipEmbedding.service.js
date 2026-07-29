import { env } from '../config/env.js';
import {
  DEFAULT_EMBEDDING_MODEL_NAME,
  DEFAULT_EMBEDDING_MODEL_VERSION,
  DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
  MULTIMODAL_EMBEDDING_DIMENSIONS,
} from '../db/repositories/mediaEmbeddings.repository.js';

function createError(message, status = 500, code = 'CLIP_EMBEDDING_ERROR') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function getConfig() {
  return {
    endpoint: env.clip.endpoint,
    apiKey: env.clip.apiKey,
    modelName: env.clip.modelName || DEFAULT_EMBEDDING_MODEL_NAME,
    modelVersion: env.clip.modelVersion || DEFAULT_EMBEDDING_MODEL_VERSION,
    embeddingSpace: env.clip.embeddingSpace || DEFAULT_MULTIMODAL_EMBEDDING_SPACE,
    dimensions: env.clip.dimensions || MULTIMODAL_EMBEDDING_DIMENSIONS,
    requestTimeoutMs: env.clip.requestTimeoutMs || 120_000,
  };
}

function requireConfigured(config = getConfig()) {
  if (!config.endpoint) {
    throw createError(
      'CLIP_EMBEDDING_ENDPOINT is required for semantic media embeddings.',
      503,
      'CLIP_EMBEDDING_NOT_CONFIGURED',
    );
  }
}

function endpointUrl(path) {
  const base = getConfig().endpoint.replace(/\/+$/, '');
  return `${base}${path}`;
}

function normalizeEmbedding(values) {
  const length = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  if (!length || !Number.isFinite(length)) {
    throw createError('CLIP service returned a zero or invalid embedding.', 502, 'CLIP_EMBEDDING_INVALID');
  }
  return values.map((value) => value / length);
}

function validateEmbedding(values, dimensions) {
  if (!Array.isArray(values) || values.length !== dimensions) {
    throw createError(
      `CLIP service must return exactly ${dimensions} embedding dimensions.`,
      502,
      'CLIP_EMBEDDING_DIMENSION_MISMATCH',
    );
  }
  if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) {
    throw createError('CLIP service returned non-numeric embedding values.', 502, 'CLIP_EMBEDDING_INVALID');
  }
  return normalizeEmbedding(values);
}

function validateIdentity(payload, config) {
  const responseSpace = String(payload.embeddingSpace || '');
  const responseModel = String(payload.modelName || '');
  const responseVersion = String(payload.modelVersion || `${payload.architecture || ''}:${payload.pretrained || ''}`);
  if (responseSpace !== config.embeddingSpace) {
    throw createError(
      `CLIP embedding space mismatch: expected ${config.embeddingSpace}.`,
      502,
      'CLIP_EMBEDDING_SPACE_MISMATCH',
    );
  }
  if (responseModel !== config.modelName || responseVersion !== config.modelVersion) {
    throw createError('CLIP service model identity does not match backend configuration.', 502, 'CLIP_MODEL_MISMATCH');
  }
  if (Number(payload.dimensions) !== config.dimensions) {
    throw createError('CLIP service reported an unexpected embedding dimension.', 502, 'CLIP_EMBEDDING_DIMENSION_MISMATCH');
  }
}

async function postEmbedding(path, body) {
  const config = getConfig();
  requireConfigured(config);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.requestTimeoutMs);

  try {
    const response = await fetch(endpointUrl(path), {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { 'X-API-Key': config.apiKey } : {}),
      },
      body: JSON.stringify({
        modelName: config.modelName,
        modelVersion: config.modelVersion,
        embeddingSpace: config.embeddingSpace,
        ...body,
      }),
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw createError(
        payload?.detail || payload?.message || payload?.error || `CLIP service returned HTTP ${response.status}.`,
        response.status,
        payload?.code || 'CLIP_EMBEDDING_REQUEST_FAILED',
      );
    }

    validateIdentity(payload, config);
    return {
      embedding: validateEmbedding(payload.embedding || payload.vector, config.dimensions),
      modelName: payload.modelName,
      modelVersion: payload.modelVersion,
      architecture: payload.architecture,
      pretrained: payload.pretrained,
      dimensions: Number(payload.dimensions),
      embeddingSpace: payload.embeddingSpace,
    };
  } catch (error) {
    if (error.name === 'AbortError') {
      throw createError('CLIP embedding request timed out.', 504, 'CLIP_EMBEDDING_TIMEOUT');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function embedText(text) {
  const query = String(text || '').replace(/\s+/g, ' ').trim();
  if (!query) throw createError('Semantic search query is required.', 400, 'SEMANTIC_QUERY_REQUIRED');
  if (query.length > 2_000) throw createError('Semantic search query is too long.', 400, 'SEMANTIC_QUERY_TOO_LONG');
  return postEmbedding('/embed-text', { text: query });
}

export async function embedImageFromUrl(imageUrl) {
  if (!imageUrl) throw createError('An image URL is required for CLIP image embedding.', 400, 'CLIP_IMAGE_URL_REQUIRED');
  return postEmbedding('/embed-image', { imageUrl });
}

export async function embedImageFromBuffer(imageBuffer, mimeType = 'application/octet-stream') {
  if (!Buffer.isBuffer(imageBuffer) || imageBuffer.length === 0) {
    throw createError('Image bytes are required for CLIP image embedding.', 400, 'CLIP_IMAGE_BYTES_REQUIRED');
  }
  return postEmbedding('/embed-image', {
    imageBase64: imageBuffer.toString('base64'),
    mimeType,
  });
}

export async function getEmbeddingHealth() {
  const config = getConfig();
  requireConfigured(config);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(config.requestTimeoutMs, 10_000));
  try {
    const response = await fetch(endpointUrl('/health'), { signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw createError('CLIP health check failed.', 503, 'CLIP_HEALTH_FAILED');
    validateIdentity(payload, config);
    return payload;
  } finally {
    clearTimeout(timeout);
  }
}
