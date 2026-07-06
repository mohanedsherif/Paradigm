import {
  deleteRows,
  insertRows,
  listRows,
  updateRows
} from './localDatabase.service.js';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function requireString(value, field, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') {
    throw createError(`${field} must be a string.`);
  }

  const normalized = value.trim();
  if (!allowEmpty && normalized.length === 0) {
    throw createError(`${field} is required.`);
  }

  return normalized;
}

function optionalString(value, field) {
  if (value === undefined) return undefined;
  return requireString(value, field, { allowEmpty: true });
}

function optionalBoolean(value, field) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') {
    throw createError(`${field} must be a boolean.`);
  }
  return value;
}

function optionalArrayOfStrings(value, field) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    throw createError(`${field} must be an array of strings.`);
  }

  return [...new Set(value.map((item) => requireString(item, field)).filter(Boolean))];
}

function optionalNullableString(value, field) {
  if (value === undefined || value === null) return value;
  return requireString(value, field, { allowEmpty: true });
}

function getRowById(table, id) {
  return listRows(table, { filters: [{ column: 'id', value: id }], single: true }).data;
}

function ensureFolderExists(id) {
  if (id === null) return null;
  const folder = getRowById('folders', id);
  if (!folder) {
    throw createError('Folder not found.', 404);
  }
  return folder;
}

function ensureAssetExists(id) {
  const asset = getRowById('assets', id);
  if (!asset) {
    throw createError('Asset not found.', 404);
  }
  return asset;
}

function validateFolderPayload(payload, { partial = false, currentFolderId = null } = {}) {
  const data = {};

  if (!partial || payload.name !== undefined) {
    data.name = requireString(payload.name, 'name');
  }

  if (!partial || payload.kind !== undefined) {
    data.kind = requireString(payload.kind, 'kind');
  }

  if (!partial || payload.parentId !== undefined) {
    data.parentId = optionalNullableString(payload.parentId, 'parentId');
    if (data.parentId) {
      ensureFolderExists(data.parentId);
      if (data.parentId === currentFolderId) {
        throw createError('A folder cannot be its own parent.');
      }
    }
  }

  return data;
}

function validateAssetPayload(payload, { partial = false } = {}) {
  const fields = [
    'folderId',
    'name',
    'title',
    'category',
    'project',
    'photographer',
    'shootDate',
    'status',
    'sizeLabel',
    'orientation',
    'description',
    'accent'
  ];

  const data = {};

  for (const field of fields) {
    if (!partial || payload[field] !== undefined) {
      data[field] = requireString(payload[field], field, { allowEmpty: field === 'description' });
    }
  }

  if (data.folderId) {
    ensureFolderExists(data.folderId);
  }

  if (!partial || payload.featured !== undefined) {
    data.featured = optionalBoolean(payload.featured, 'featured');
  }

  return data;
}

function validateSyncJobPayload(payload, { partial = false } = {}) {
  const fields = ['source', 'status', 'tone', 'title', 'detail', 'startedAt'];
  const data = {};

  for (const field of fields) {
    if (!partial || payload[field] !== undefined) {
      data[field] = requireString(payload[field], field, { allowEmpty: field === 'detail' });
    }
  }

  if (!partial || payload.completedAt !== undefined) {
    data.completedAt = optionalNullableString(payload.completedAt, 'completedAt');
  }

  if (!partial || payload.processedCount !== undefined) {
    if (typeof payload.processedCount !== 'number' || Number.isNaN(payload.processedCount) || payload.processedCount < 0) {
      throw createError('processedCount must be a non-negative number.');
    }
    data.processedCount = payload.processedCount;
  }

  return data;
}

function replaceAssetTags(assetId, labels) {
  deleteRows('tags', [{ column: 'assetId', value: assetId }]);

  if (!labels.length) {
    return [];
  }

  const rows = labels.map((label) => ({ assetId, label }));
  return insertRows('tags', rows).data;
}

export function createFolder(payload) {
  const data = validateFolderPayload(payload);
  return insertRows('folders', data).data[0];
}

export function updateFolder(folderId, payload) {
  ensureFolderExists(folderId);
  const data = validateFolderPayload(payload, { partial: true, currentFolderId: folderId });

  if (Object.keys(data).length === 0) {
    throw createError('No folder changes were provided.');
  }

  return updateRows('folders', [{ column: 'id', value: folderId }], data).data[0];
}

export function createAsset(payload) {
  const data = validateAssetPayload(payload);
  return insertRows('assets', data).data[0];
}

export function updateAsset(assetId, payload) {
  ensureAssetExists(assetId);
  const data = validateAssetPayload(payload, { partial: true });

  if (Object.keys(data).length === 0) {
    throw createError('No asset changes were provided.');
  }

  return updateRows('assets', [{ column: 'id', value: assetId }], data).data[0];
}

export function setAssetTags(assetId, payload) {
  ensureAssetExists(assetId);
  const labels = optionalArrayOfStrings(payload.tags, 'tags');

  if (!labels) {
    throw createError('tags is required.');
  }

  return replaceAssetTags(assetId, labels);
}

export function createSyncJob(payload) {
  const data = validateSyncJobPayload(payload);
  return insertRows('sync_jobs', data).data[0];
}

export function updateSyncJob(syncJobId, payload) {
  const current = getRowById('sync_jobs', syncJobId);
  if (!current) {
    throw createError('Sync job not found.', 404);
  }

  const data = validateSyncJobPayload(payload, { partial: true });

  if (Object.keys(data).length === 0) {
    throw createError('No sync job changes were provided.');
  }

  return updateRows('sync_jobs', [{ column: 'id', value: syncJobId }], data).data[0];
}
