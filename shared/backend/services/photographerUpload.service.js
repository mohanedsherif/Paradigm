import crypto from 'crypto';
import path from 'path';
import { env } from '../config/env.js';
import { getPhotographerCategories, storageTaxonomy } from '../config/storageTaxonomy.js';
import { buildFileStorageName, normalizeRelativeUploadPath } from '../utils/storageNaming.js';
import { createUploadSession, getItemById, simpleUpload } from './graphDrive.service.js';
import { insertRows, listRows, updateRows } from './localDatabase.service.js';
import { ensureSubmissionFolders, nextSubmissionCode } from './storageProvisioning.service.js';
import { createStorageEvent, writeStorageAuditLog } from './storageAudit.service.js';

const defaultMaximumFiles = 5000;
const defaultMaximumTotalBytes = 200 * 1024 * 1024 * 1024;
const defaultAllowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff'];
const safePublicFailure = 'This upload link is invalid, expired, revoked, or unavailable.';
const imageMimeByExtension = {
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.webp': ['image/webp'],
  '.tif': ['image/tiff'],
  '.tiff': ['image/tiff']
};

function createError(message, status = 400, code = 'UPLOAD_FAILED') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function nowIso() {
  return new Date().toISOString();
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function generatePublicToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function parseJsonArray(value, fallback = []) {
  if (Array.isArray(value)) return value;
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (_error) {
    return fallback;
  }
}

function safeCompareHash(left, right) {
  const a = Buffer.from(String(left || ''), 'hex');
  const b = Buffer.from(String(right || ''), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getEvent(eventId) {
  const event = listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data;
  if (!event) throw createError('Event not found.', 404, 'EVENT_NOT_FOUND');
  return event;
}

function getClient(clientId) {
  return listRows('clients', { filters: [{ column: 'id', value: clientId }], single: true }).data || null;
}

function getRequestById(requestId) {
  const request = listRows('photographer_upload_requests', { filters: [{ column: 'id', value: requestId }], single: true }).data;
  if (!request) throw createError('Photographer upload request not found.', 404);
  return request;
}

function getSubmission(uploadRequestId) {
  return listRows('photographer_submissions', {
    filters: [{ column: 'upload_request_id', value: uploadRequestId }],
    single: true
  }).data;
}

function serializeArray(value) {
  return JSON.stringify(Array.isArray(value) ? value : []);
}

function requestAllowedExtensions(request) {
  return parseJsonArray(request.allowed_extensions, defaultAllowedExtensions).map((extension) => extension.toLowerCase());
}

function requestCategoryRestrictions(request) {
  return parseJsonArray(request.category_restrictions, []);
}

function publicUploadUrl(token) {
  return `/photographer-upload/${encodeURIComponent(token)}`;
}

function toRequestContract(request, token = null) {
  return {
    id: request.id,
    submissionCode: request.submission_code,
    uploadUrl: token ? publicUploadUrl(token) : undefined,
    expiresAt: request.expires_at,
    status: request.status
  };
}

function assertManager(actor) {
  if (!['super_admin', 'manager', 'studio_admin', 'account_manager_admin'].includes(actor?.role)) {
    throw createError('You do not have permission to manage photographer upload links.', 403);
  }
}

function validateCategory(request, categoryKey) {
  const category = storageTaxonomy.categories[categoryKey];
  const restrictions = requestCategoryRestrictions(request);
  if (!category?.photographerUpload || (restrictions.length && !restrictions.includes(categoryKey))) {
    throw createError('This category is not available for this upload request.', 400, 'FILE_TYPE_NOT_ALLOWED');
  }
  return category;
}

function validateFileMetadata(request, payload) {
  const originalFilename = String(payload.filename || payload.originalFilename || '').trim();
  if (!originalFilename) throw createError('filename is required.', 400);
  normalizeRelativeUploadPath(payload.relativePath || originalFilename);
  const extension = path.extname(originalFilename).toLowerCase();
  const allowedExtensions = requestAllowedExtensions(request);
  if (!allowedExtensions.includes(extension)) {
    throw createError('This file type is not allowed for this upload link.', 400, 'FILE_TYPE_NOT_ALLOWED');
  }
  const allowedMimes = imageMimeByExtension[extension] || [];
  if (payload.mimeType && allowedMimes.length && !allowedMimes.includes(String(payload.mimeType).toLowerCase())) {
    throw createError('The file MIME type does not match the allowed image formats.', 400, 'FILE_TYPE_NOT_ALLOWED');
  }
  const fileSizeBytes = Number(payload.size || payload.fileSizeBytes || 0);
  if (!Number.isInteger(fileSizeBytes) || fileSizeBytes <= 0) {
    throw createError('Files must be non-empty.', 400, 'FILE_TOO_LARGE');
  }
  if (fileSizeBytes > Number(request.maximum_total_bytes || defaultMaximumTotalBytes)) {
    throw createError('File exceeds the configured upload size limit.', 400, 'FILE_TOO_LARGE');
  }
  return { originalFilename, extension, fileSizeBytes };
}

function calculateProgress(submission) {
  const files = listRows('media_files').data.filter((file) => String(file.submission_id) === String(submission.id));
  const totalBytes = files.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0);
  const uploadedBytes = files.reduce((sum, file) => sum + Number(file.bytes_uploaded || (file.upload_status === 'completed' ? file.file_size_bytes : 0) || 0), 0);
  const completedFiles = files.filter((file) => file.upload_status === 'completed').length;
  const failedFiles = files.filter((file) => ['failed', 'verification_failed'].includes(file.upload_status)).length;
  const byCategory = {};

  for (const file of files) {
    const current = byCategory[file.category_key] || { totalFiles: 0, completedFiles: 0, failedFiles: 0, totalBytes: 0, uploadedBytes: 0, percentage: 0 };
    current.totalFiles += 1;
    current.completedFiles += file.upload_status === 'completed' ? 1 : 0;
    current.failedFiles += ['failed', 'verification_failed'].includes(file.upload_status) ? 1 : 0;
    current.totalBytes += Number(file.file_size_bytes || 0);
    current.uploadedBytes += Number(file.bytes_uploaded || (file.upload_status === 'completed' ? file.file_size_bytes : 0) || 0);
    current.percentage = current.totalBytes ? Math.floor((current.uploadedBytes / current.totalBytes) * 100) : 0;
    byCategory[file.category_key] = current;
  }

  return {
    expectedFiles: Number(submission.total_files_expected || files.length),
    completedFiles,
    failedFiles,
    totalBytes,
    uploadedBytes,
    percentage: totalBytes ? Math.floor((uploadedBytes / totalBytes) * 100) : 0,
    currentStatus: submission.upload_status,
    categories: byCategory
  };
}

export async function createPhotographerUploadRequest(eventId, payload, actor, { fetchImpl } = {}) {
  assertManager(actor);
  const event = getEvent(eventId);
  const token = generatePublicToken();
  const submissionCode = payload.submissionCode || nextSubmissionCode(event.id);
  const expiresAt = payload.expiresAt || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const categoryRestrictions = Array.isArray(payload.categoryRestrictions) ? payload.categoryRestrictions : [];
  const request = insertRows('photographer_upload_requests', {
    event_id: event.id,
    photographer_id: payload.photographerId || null,
    photographer_name: String(payload.photographerName || '').trim(),
    photographer_email: String(payload.photographerEmail || '').trim(),
    token_hash: sha256(token),
    submission_code: submissionCode,
    expires_at: expiresAt,
    maximum_files: Number(payload.maximumFiles || defaultMaximumFiles),
    maximum_total_bytes: Number(payload.maximumTotalBytes || defaultMaximumTotalBytes),
    allowed_extensions: serializeArray(payload.allowedExtensions || defaultAllowedExtensions),
    category_restrictions: serializeArray(categoryRestrictions),
    notes: String(payload.notes || ''),
    status: 'active',
    one_drive_submission_folder_item_id: '',
    created_by: actor.id,
    created_at: nowIso(),
    opened_at: null,
    started_at: null,
    submitted_at: null,
    revoked_at: null
  }).data[0];

  const folders = await ensureSubmissionFolders(
    { ...request, category_restrictions: categoryRestrictions },
    { fetchImpl }
  );
  updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], {
    one_drive_submission_folder_item_id: folders.submissionFolder.id
  });

  insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: event.id,
    photographer_name: request.photographer_name,
    drive_id: folders.driveId,
    root_folder_item_id: folders.submissionFolder.id,
    category_folder_item_ids: JSON.stringify(Object.fromEntries(Object.entries(folders.categories).map(([key, item]) => [key, item.id]))),
    total_files_expected: 0,
    total_files_uploaded: 0,
    total_bytes_expected: 0,
    total_bytes_uploaded: 0,
    upload_status: 'created',
    validation_status: 'pending',
    processing_status: 'pending',
    embedding_status: 'not_ready',
    manifest_item_id: '',
    started_at: null,
    completed_at: null,
    submitted_at: null,
    created_at: nowIso()
  });

  writeStorageAuditLog({
    actorType: 'user',
    actorId: actor.id,
    action: 'photographer_upload_request.created',
    eventId: event.id,
    requestId: request.id,
    metadata: { submissionCode, categoryRestrictions }
  });

  return toRequestContract({ ...request, one_drive_submission_folder_item_id: folders.submissionFolder.id }, token);
}

export function listPhotographerUploadRequests(eventId) {
  return listRows('photographer_upload_requests').data
    .filter((request) => String(request.event_id) === String(eventId))
    .map((request) => toRequestContract(request));
}

export function getPhotographerUploadRequest(requestId) {
  return toRequestContract(getRequestById(requestId));
}

export function revokePhotographerUploadRequest(requestId, actor) {
  assertManager(actor);
  const request = getRequestById(requestId);
  const updated = updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], {
    status: 'revoked',
    revoked_at: nowIso()
  }).data[0];
  writeStorageAuditLog({ actorType: 'user', actorId: actor.id, action: 'photographer_upload_request.revoked', eventId: request.event_id, requestId: request.id });
  return toRequestContract(updated);
}

export function extendPhotographerUploadRequest(requestId, payload, actor) {
  assertManager(actor);
  const request = getRequestById(requestId);
  const updated = updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], {
    expires_at: payload.expiresAt,
    status: request.status === 'expired' ? 'active' : request.status
  }).data[0];
  writeStorageAuditLog({ actorType: 'user', actorId: actor.id, action: 'photographer_upload_request.extended', eventId: request.event_id, requestId: request.id });
  return toRequestContract(updated);
}

export function resendPhotographerUploadRequest(requestId, actor) {
  assertManager(actor);
  const request = getRequestById(requestId);
  writeStorageAuditLog({ actorType: 'user', actorId: actor.id, action: 'photographer_upload_request.resend_requested', eventId: request.event_id, requestId: request.id });
  return { ...toRequestContract(request), deliveryStatus: 'queued_for_email_integration' };
}

export function findUploadRequestByPublicToken(publicToken, { markOpened = false } = {}) {
  const tokenHash = sha256(publicToken);
  const request = listRows('photographer_upload_requests').data.find((candidate) => safeCompareHash(candidate.token_hash, tokenHash));
  if (!request || request.status === 'revoked' || request.status === 'submitted' || Date.parse(request.expires_at) <= Date.now()) {
    throw createError(safePublicFailure, 404, request?.status === 'revoked' ? 'SUBMISSION_REVOKED' : 'SUBMISSION_EXPIRED');
  }
  if (markOpened && !request.opened_at) {
    updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], { opened_at: nowIso() });
  }
  return request;
}

export function getPublicUploadContext(publicToken) {
  const request = findUploadRequestByPublicToken(publicToken, { markOpened: true });
  const event = getEvent(request.event_id);
  const client = getClient(event.clientId);
  const submission = getSubmission(request.id);
  const restrictions = requestCategoryRestrictions(request);
  const categories = getPhotographerCategories()
    .filter((category) => !restrictions.length || restrictions.includes(category.key))
    .map((category) => ({
      key: category.key,
      displayName: category.displayName,
      folderName: category.folderName,
      required: category.required,
      allowedExtensions: category.allowedExtensions,
      description: category.description,
      synonyms: category.synonyms
    }));

  return {
    event: {
      id: event.id,
      name: event.name,
      date: event.date,
      venue: event.venue || '',
      clientName: client?.name || ''
    },
    photographer: { name: request.photographer_name },
    expiresAt: request.expires_at,
    limits: {
      maximumFiles: Number(request.maximum_files || defaultMaximumFiles),
      maximumTotalBytes: Number(request.maximum_total_bytes || defaultMaximumTotalBytes),
      allowedExtensions: requestAllowedExtensions(request)
    },
    categories,
    progress: submission ? calculateProgress(submission) : {}
  };
}

export async function initializePublicUploadFile(publicToken, payload, { fetchImpl } = {}) {
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  if (!submission) throw createError('Submission record was not found.', 404);
  if (submission.submitted_at) throw createError('This submission has already been finalized.', 409, 'SUBMISSION_ALREADY_FINALIZED');

  const category = validateCategory(request, payload.categoryKey);
  const { originalFilename, extension, fileSizeBytes } = validateFileMetadata(request, payload);
  const existingFiles = listRows('media_files').data.filter((file) => String(file.submission_id) === String(submission.id));
  if (existingFiles.length + 1 > Number(request.maximum_files || defaultMaximumFiles)) {
    throw createError('This submission has reached its maximum file count.', 400, 'SUBMISSION_LIMIT_EXCEEDED');
  }
  const currentBytes = existingFiles.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0);
  if (currentBytes + fileSizeBytes > Number(request.maximum_total_bytes || defaultMaximumTotalBytes)) {
    throw createError('This submission has reached its maximum total upload size.', 400, 'SUBMISSION_LIMIT_EXCEEDED');
  }

  const categoryFolderIds = JSON.parse(submission.category_folder_item_ids || '{}');
  const parentDriveItemId = categoryFolderIds[payload.categoryKey];
  if (!parentDriveItemId) throw createError('Category folder has not been provisioned.', 409);

  const localSha256 = payload.sha256 || '';
  const storedFilename = buildFileStorageName({ originalFilename, sha256: localSha256 });
  const duplicateStatus = localSha256 && existingFiles.some((file) => file.local_sha256 === localSha256)
    ? 'duplicate_in_submission'
    : 'unique';
  const mediaFile = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    category_key: payload.categoryKey,
    duplicate_status: duplicateStatus,
    original_filename: originalFilename,
    stored_filename: storedFilename,
    relative_source_path: normalizeRelativeUploadPath(payload.relativePath || originalFilename),
    mime_type: payload.mimeType || 'application/octet-stream',
    extension,
    file_size_bytes: fileSizeBytes,
    width: payload.width || null,
    height: payload.height || null,
    local_sha256: localSha256,
    drive_id: submission.drive_id,
    drive_item_id: '',
    parent_drive_item_id: parentDriveItemId,
    e_tag: '',
    c_tag: '',
    web_url: '',
    remote_path: `${category.folderName}/${storedFilename}`,
    upload_status: 'preparing_upload',
    upload_attempts: 0,
    upload_error_code: '',
    upload_error_message: '',
    embedding_status: 'not_ready',
    bytes_uploaded: 0,
    created_at: nowIso()
  }).data[0];

  const uploadMode = fileSizeBytes <= 10 * 1024 * 1024 && env.oneDriveUpload.mode === 'backend_proxy'
    ? 'simple'
    : 'resumable';

  if (uploadMode === 'resumable') {
    const session = await createUploadSession(submission.drive_id, parentDriveItemId, storedFilename, { fetchImpl, conflictBehavior: 'rename' });
    insertRows('graph_upload_sessions', {
      media_file_id: mediaFile.id,
      encrypted_upload_url: '',
      expiration_time: session.expirationDateTime,
      next_expected_ranges: JSON.stringify(session.nextExpectedRanges),
      bytes_uploaded: 0,
      chunk_size: env.oneDriveUpload.chunkSizeBytes,
      status: 'active',
      last_error: '',
      created_at: nowIso()
    });
    updateRows('media_files', [{ column: 'id', value: mediaFile.id }], { upload_status: 'uploading' });
    updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], {
      upload_status: 'uploading',
      started_at: submission.started_at || nowIso(),
      total_files_expected: existingFiles.length + 1,
      total_bytes_expected: currentBytes + fileSizeBytes
    });
    return {
      mediaFileId: mediaFile.id,
      uploadMode,
      chunkSizeBytes: env.oneDriveUpload.chunkSizeBytes,
      expiresAt: session.expirationDateTime,
      uploadUrl: session.uploadUrl,
      duplicateStatus
    };
  }

  return {
    mediaFileId: mediaFile.id,
    uploadMode,
    chunkSizeBytes: env.oneDriveUpload.chunkSizeBytes,
    duplicateStatus
  };
}

export async function completePublicUploadFile(publicToken, mediaFileId, payload, { fetchImpl } = {}) {
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  const file = listRows('media_files', { filters: [{ column: 'id', value: mediaFileId }], single: true }).data;
  if (!file || String(file.submission_id) !== String(submission.id)) throw createError('File not found.', 404);

  const itemId = payload.driveItemId || payload.id;
  const item = itemId ? await getItemById(submission.drive_id, itemId, { fetchImpl }) : payload.driveItem;
  if (!item?.id || Number(item.size || 0) !== Number(file.file_size_bytes)) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'verification_failed',
      upload_error_code: 'UPLOAD_VERIFICATION_FAILED',
      upload_error_message: 'Remote file size or item ID did not match expected metadata.'
    });
    throw createError('Upload verification failed.', 409, 'UPLOAD_VERIFICATION_FAILED');
  }

  const updated = updateRows('media_files', [{ column: 'id', value: file.id }], {
    drive_item_id: item.id,
    parent_drive_item_id: item.parentReference?.id || file.parent_drive_item_id,
    e_tag: item.eTag || '',
    c_tag: item.cTag || '',
    web_url: item.webUrl || '',
    upload_status: 'completed',
    bytes_uploaded: file.file_size_bytes,
    embedding_status: 'pending',
    uploaded_at: nowIso()
  }).data[0];
  updateRows('graph_upload_sessions', [{ column: 'media_file_id', value: file.id }], {
    encrypted_upload_url: '',
    status: 'completed',
    bytes_uploaded: file.file_size_bytes
  });
  const files = listRows('media_files').data.filter((candidate) => String(candidate.submission_id) === String(submission.id));
  updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], {
    total_files_uploaded: files.filter((candidate) => candidate.upload_status === 'completed' || String(candidate.id) === String(file.id)).length,
    total_bytes_uploaded: files.reduce((sum, candidate) => sum + Number(candidate.upload_status === 'completed' || String(candidate.id) === String(file.id) ? candidate.file_size_bytes : candidate.bytes_uploaded || 0), 0)
  });
  createStorageEvent('IMAGE_STORAGE_COMPLETED', {
    mediaFileId: updated.id,
    eventId: updated.event_id,
    submissionId: updated.submission_id,
    categoryKey: updated.category_key,
    driveId: updated.drive_id,
    driveItemId: updated.drive_item_id,
    fileSizeBytes: updated.file_size_bytes,
    mimeType: updated.mime_type,
    embeddingStatus: 'pending'
  });
  return { mediaFileId: updated.id, status: updated.upload_status };
}

export async function uploadSmallFileViaBackend(publicToken, mediaFileId, contentBase64, { fetchImpl } = {}) {
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  const file = listRows('media_files', { filters: [{ column: 'id', value: mediaFileId }], single: true }).data;
  if (!file || String(file.submission_id) !== String(submission.id)) throw createError('File not found.', 404);
  const body = Buffer.from(String(contentBase64 || ''), 'base64');
  if (body.byteLength !== Number(file.file_size_bytes)) throw createError('Uploaded bytes do not match declared file size.', 400);
  const item = await simpleUpload(file.drive_id, file.parent_drive_item_id, file.stored_filename, body, {
    fetchImpl,
    contentType: file.mime_type
  });
  return completePublicUploadFile(publicToken, mediaFileId, { driveItem: item }, { fetchImpl });
}

export function reportPublicUploadProgress(publicToken, mediaFileId, payload) {
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  const file = listRows('media_files', { filters: [{ column: 'id', value: mediaFileId }], single: true }).data;
  if (!file || String(file.submission_id) !== String(submission.id)) throw createError('File not found.', 404);
  const bytesUploaded = Math.min(Number(payload.bytesUploaded || 0), Number(file.file_size_bytes || 0));
  const updated = updateRows('media_files', [{ column: 'id', value: file.id }], {
    bytes_uploaded: bytesUploaded,
    upload_status: payload.status || file.upload_status
  }).data[0];
  return { mediaFileId: updated.id, status: updated.upload_status, bytesUploaded };
}

function buildSubmissionManifest(request, submission) {
  const event = getEvent(request.event_id);
  const client = getClient(event.clientId);
  const files = listRows('media_files').data.filter((file) => String(file.submission_id) === String(submission.id));
  const categories = {};
  for (const file of files) {
    const current = categories[file.category_key] || { files: 0, bytes: 0 };
    current.files += 1;
    current.bytes += Number(file.file_size_bytes || 0);
    categories[file.category_key] = current;
  }
  return {
    schemaVersion: 1,
    submissionCode: request.submission_code,
    eventCode: event.eventCode || event.code || event.id,
    clientCode: client?.clientCode || client?.code || client?.id || '',
    photographer: { name: request.photographer_name },
    submittedAt: nowIso(),
    totals: {
      files: files.length,
      bytes: files.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0),
      categories: Object.keys(categories).length
    },
    categories,
    files: files.map((file) => ({
      mediaFileId: file.id,
      category: file.category_key,
      originalFilename: file.original_filename,
      storedFilename: file.stored_filename,
      fileSizeBytes: file.file_size_bytes,
      sha256: file.local_sha256,
      driveItemId: file.drive_item_id,
      parentDriveItemId: file.parent_drive_item_id,
      status: file.upload_status
    }))
  };
}

export function finalizePublicSubmission(publicToken) {
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  if (submission.submitted_at) throw createError('This submission has already been finalized.', 409, 'SUBMISSION_ALREADY_FINALIZED');
  const files = listRows('media_files').data.filter((file) => String(file.submission_id) === String(submission.id));
  if (files.some((file) => ['uploading', 'preparing_upload', 'paused', 'retrying', 'verifying'].includes(file.upload_status))) {
    throw createError('Uploads are still in progress.', 409);
  }
  if (files.some((file) => ['failed', 'verification_failed'].includes(file.upload_status))) {
    throw createError('Resolve failed files before submitting.', 409);
  }
  const manifest = buildSubmissionManifest(request, submission);
  const timestamp = nowIso();
  updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], {
    upload_status: 'submitted',
    validation_status: 'valid',
    processing_status: 'ready_for_embedding',
    embedding_status: 'pending',
    manifest_json: JSON.stringify(manifest),
    submitted_at: timestamp,
    completed_at: timestamp
  });
  updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], {
    status: 'submitted',
    submitted_at: timestamp
  });
  for (const file of files) {
    updateRows('media_files', [{ column: 'id', value: file.id }], { embedding_status: 'pending' });
  }
  createStorageEvent('SUBMISSION_READY_FOR_EMBEDDING', {
    eventId: submission.event_id,
    submissionId: submission.id,
    submissionCode: request.submission_code,
    fileCount: files.length
  });
  writeStorageAuditLog({
    actorType: 'photographer_token',
    action: 'photographer_submission.finalized',
    eventId: submission.event_id,
    submissionId: submission.id,
    requestId: request.id
  });
  return {
    receiptCode: `${request.submission_code}-${String(submission.id).padStart(4, '0')}`,
    submittedAt: timestamp,
    manifest
  };
}

export function getUploadRequestProgress(requestId) {
  const request = getRequestById(requestId);
  const submission = getSubmission(request.id);
  return submission ? calculateProgress(submission) : {};
}
