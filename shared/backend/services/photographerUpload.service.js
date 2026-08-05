import crypto from 'crypto';
import path from 'path';
import { env } from '../config/env.js';
import { hasPermission } from '../config/permissions.js';
import { getPhotographerCategories, storageTaxonomy } from '../config/storageTaxonomy.js';
import { buildFileStorageName, normalizeRelativeUploadPath } from '../utils/storageNaming.js';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { createNotification } from './notification.service.js';
import { ensureSubmissionFolders, nextSubmissionCode } from './storageProvisioning.service.js';
import { createStorageEvent, writeStorageAuditLog } from './storageAudit.service.js';
import { verifyDriveItemBinding } from './workflowSecurity.policy.js';
import { findWorkflowTransitionPath, normalizeStatusCode } from './accountManagerWorkflow.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';

const PHOTOGRAPHER_INTAKE_CATEGORY_KEYS = new Set(['setup', 'general']);
const defaultMaximumFiles = 5000;
const defaultMaximumTotalBytes = 200 * 1024 * 1024 * 1024;
const defaultAllowedExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff'];
const safePublicFailure = 'This upload link is invalid, expired, revoked, or unavailable.';
const unknownMimeTypes = new Set(['', 'application/octet-stream', 'binary/octet-stream']);
const retryableUploadStatuses = new Set(['preparing_upload', 'uploading', 'paused', 'retrying', 'verifying', 'failed', 'verification_failed', 'cancelled']);
const imageMimeByExtension = {
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.webp': ['image/webp'],
  '.tif': ['image/tiff'],
  '.tiff': ['image/tiff']
};

function normalizeMimeType(value) {
  const normalized = String(value || '').trim().toLowerCase().split(';')[0];
  return unknownMimeTypes.has(normalized) ? '' : normalized;
}

function detectedImageMime(body) {
  if (!Buffer.isBuffer(body) || body.length < 4) return '';
  if (body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) return 'image/jpeg';
  if (body.length >= 8 && body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (body.length >= 12 && body.toString('ascii', 0, 4) === 'RIFF' && body.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if ((body[0] === 0x49 && body[1] === 0x49 && body[2] === 0x2a && body[3] === 0x00)
    || (body[0] === 0x4d && body[1] === 0x4d && body[2] === 0x00 && body[3] === 0x2a)) return 'image/tiff';
  return '';
}

function mimeMatchesExtension(mimeType, extension) {
  const normalized = normalizeMimeType(mimeType);
  return Boolean(normalized && (imageMimeByExtension[extension] || []).includes(normalized));
}

function providerContentEvidence(item, extension) {
  const providerMimeType = normalizeMimeType(item?.file?.mimeType);
  const malwareDetected = Boolean(item?.malware);
  const providerHashes = item?.file?.hashes && typeof item.file.hashes === 'object'
    ? Object.entries(item.file.hashes).filter(([, value]) => Boolean(String(value || '').trim()))
    : [];
  const failures = [];
  if (!providerMimeType || !mimeMatchesExtension(providerMimeType, extension)) failures.push('provider_mime_type');
  if (malwareDetected) failures.push('provider_malware_flag');
  if (!item?.eTag && !item?.cTag && !providerHashes.length) failures.push('provider_content_version');
  return {
    valid: failures.length === 0,
    failures,
    providerMimeType,
    malwareDetected,
    providerHashType: providerHashes[0]?.[0] || '',
    strongVerification: failures.length === 0
  };
}

function sanitizedClientError(value) {
  return String(value || 'The browser reported that this upload attempt failed.')
    .replace(/https?:\/\/\S+/gi, '[redacted-url]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 500);
}

function createError(message, status = 400, code = 'UPLOAD_FAILED') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function nowIso() {
  return new Date().toISOString();
}

function validatedUploadExpiration(value, { allowDefault = false, now = Date.now() } = {}) {
  const candidate = value || (allowDefault ? new Date(now + 14 * 24 * 60 * 60 * 1000).toISOString() : '');
  const expirationTime = Date.parse(candidate);
  if (!Number.isFinite(expirationTime) || expirationTime <= now || expirationTime > now + 30 * 24 * 60 * 60 * 1000) {
    throw createError('Upload link expiration must be a valid future time within 30 days.', 400, 'INVALID_UPLOAD_EXPIRATION');
  }
  return new Date(expirationTime).toISOString();
}

function uploadStorageService({ fetchImpl, storageService } = {}) {
  return storageService || new OneDriveStorageService({ fetchImpl });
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

function isSupersededUploadAttempt(file) {
  return Boolean(file?.superseded_at) || String(file?.upload_status || '').startsWith('superseded_');
}

function getSubmissionFiles(submissionId, { includeSuperseded = false } = {}) {
  return listRows('media_files').data.filter((file) => (
    String(file.submission_id) === String(submissionId)
    && (includeSuperseded || !isSupersededUploadAttempt(file))
  ));
}

function getLinkedPhotographerTask(request) {
  const taskId = request?.photographer_task_id || request?.photographerTaskId;
  if (!taskId) return null;
  const task = listRows('photographer_tasks', { filters: [{ column: 'id', value: taskId }], single: true }).data;
  if (!task || String(task.eventId) !== String(request.event_id)) return null;
  return task;
}

function advanceLinkedPhotographerTask(request, targetStatus, notification) {
  let task = getLinkedPhotographerTask(request);
  if (!task) return null;
  const current = normalizeStatusCode(task.status || 'draft');
  if (['cancelled', 'archived', 'completed'].includes(current)) return task;
  const path = findWorkflowTransitionPath('photographer_task', current, targetStatus);
  if (!path || path.some((status, index) => index < path.length - 1 && ['cancelled', 'archived'].includes(status))) return task;
  for (const status of path) {
    task = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], {
      status,
      updatedAt: nowIso(),
      statusSource: 'photographer_upload'
    }).data[0] || task;
  }
  const ownerId = task.assignedBy ?? task.createdBy;
  if (ownerId && notification) {
    createNotification({
      userId: ownerId,
      type: notification.type,
      translationKey: notification.translationKey,
      translationParamsJson: { taskNumber: task.taskNumber, title: task.title },
      resourceType: 'photographer_task',
      resourceId: task.id,
      priority: notification.priority || 'NORMAL',
      eventKey: `${notification.type}:${task.id}:${targetStatus}`
    });
  }
  return task;
}

function supersedeUploadAttempt(file, reason = 'UPLOAD_ATTEMPT_REPLACED', replacementId = null) {
  if (!file || isSupersededUploadAttempt(file) || file.upload_status === 'completed') return file;
  const timestamp = nowIso();
  const updated = updateRows('media_files', [{ column: 'id', value: file.id }], {
    upload_status: 'superseded_replaced_attempt',
    superseded_at: timestamp,
    superseded_reason: reason,
    superseded_by_media_file_id: replacementId
  }).data[0] || file;
  updateRows('graph_upload_sessions', [{ column: 'media_file_id', value: file.id }], {
    encrypted_upload_url: '',
    status: 'superseded',
    last_error: reason
  });
  return updated;
}

function safePublicFileMetadata(file) {
  const size = Number(file.file_size_bytes || 0);
  const uploaded = Math.max(0, Math.min(Number(file.bytes_uploaded || 0), size));
  return {
    mediaFileId: file.id,
    clientFileId: file.client_file_id || null,
    originalFilename: file.original_filename,
    categoryKey: file.category_key,
    mimeType: normalizeMimeType(file.mime_type) || null,
    fileSizeBytes: size,
    bytesUploaded: file.upload_status === 'completed' ? size : uploaded,
    percentage: size ? Math.floor(((file.upload_status === 'completed' ? size : uploaded) / size) * 100) : 0,
    status: file.upload_status,
    retryRequired: retryableUploadStatuses.has(file.upload_status),
    errorCode: file.upload_error_code || null,
    createdAt: file.created_at || null,
    uploadedAt: file.uploaded_at || null
  };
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

function assertCanCreateUploadRequest(actor, event) {
  if (event.mediaClosed) throw createError('This event\'s media collection is closed for new uploads.', 409, 'EVENT_MEDIA_CLOSED');
  if (['super_admin', 'manager', 'studio_admin', 'account_manager_admin'].includes(actor?.role)) return;
  const assignedEvent = (actor?.assignedEventIds || []).some((eventId) => String(eventId) === String(event.id));
  const ownsEvent = String(event.accountManagerUserId || '') === String(actor?.id || '');
  const hasActiveAssignment = listRows('account_manager_assignments').data.some((assignment) => (
    String(assignment.accountManagerId) === String(actor?.id)
    && String(assignment.eventId) === String(event.id)
    && !assignment.removedAt
  ));
  if (
    actor?.role === 'account_manager'
    && hasPermission(actor.role, 'account_manager.photographer_uploads.create')
    && (assignedEvent || ownsEvent || hasActiveAssignment)
  ) return;
  throw createError('You do not have permission to create an upload link for this event.', 403);
}

function assertCanRetryUploadRequest(actor, request) {
  if (['super_admin', 'manager', 'studio_admin', 'account_manager_admin'].includes(actor?.role)) return;
  const event = getEvent(request.event_id);
  assertCanCreateUploadRequest(actor, event);
  if (String(request.created_by) !== String(actor.id)) {
    throw createError('Photographer upload request not found.', 404);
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
  const declaredMimeType = normalizeMimeType(payload.mimeType);
  if (declaredMimeType && allowedMimes.length && !allowedMimes.includes(declaredMimeType)) {
    throw createError('The file MIME type does not match the allowed image formats.', 400, 'FILE_TYPE_NOT_ALLOWED');
  }
  const fileSizeBytes = Number(payload.size || payload.fileSizeBytes || 0);
  if (!Number.isInteger(fileSizeBytes) || fileSizeBytes <= 0) {
    throw createError('Files must be non-empty.', 400, 'FILE_TOO_LARGE');
  }
  if (fileSizeBytes > Number(request.maximum_total_bytes || defaultMaximumTotalBytes)) {
    throw createError('File exceeds the configured upload size limit.', 400, 'FILE_TOO_LARGE');
  }
  return { originalFilename, extension, fileSizeBytes, declaredMimeType };
}

function calculateProgress(submission) {
  const files = getSubmissionFiles(submission.id);
  const totalBytes = files.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0);
  const uploadedBytes = files.reduce((sum, file) => sum + Number(file.bytes_uploaded || (file.upload_status === 'completed' ? file.file_size_bytes : 0) || 0), 0);
  const completedFiles = files.filter((file) => file.upload_status === 'completed').length;
  const failedFiles = files.filter((file) => ['failed', 'verification_failed'].includes(file.upload_status)).length;
  const duplicateFiles = files.filter((file) => file.duplicate_status && file.duplicate_status !== 'unique').length;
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
    duplicateFiles,
    totalBytes,
    uploadedBytes,
    percentage: totalBytes ? Math.floor((uploadedBytes / totalBytes) * 100) : 0,
    currentStatus: submission.upload_status,
    categories: byCategory,
    files: files.map(safePublicFileMetadata)
  };
}

export async function createPhotographerUploadRequest(eventId, payload, actor, { fetchImpl } = {}) {
  const event = getEvent(eventId);
  assertCanCreateUploadRequest(actor, event);
  const token = generatePublicToken();
  const submissionCode = payload.submissionCode || nextSubmissionCode(event.id);
  const now = Date.now();
  const expiresAt = validatedUploadExpiration(payload.expiresAt, { allowDefault: true, now });
  const maximumFiles = Number(payload.maximumFiles ?? defaultMaximumFiles);
  if (!Number.isInteger(maximumFiles) || maximumFiles < 1 || maximumFiles > defaultMaximumFiles) {
    throw createError(`maximumFiles must be between 1 and ${defaultMaximumFiles}.`, 400, 'INVALID_UPLOAD_LIMIT');
  }
  const maximumTotalBytes = Number(payload.maximumTotalBytes ?? defaultMaximumTotalBytes);
  if (!Number.isSafeInteger(maximumTotalBytes) || maximumTotalBytes < 1 || maximumTotalBytes > defaultMaximumTotalBytes) {
    throw createError('maximumTotalBytes exceeds the permitted upload limit.', 400, 'INVALID_UPLOAD_LIMIT');
  }
  const requestedExtensions = payload.allowedExtensions === undefined
    ? defaultAllowedExtensions
    : (Array.isArray(payload.allowedExtensions) ? payload.allowedExtensions : []);
  const allowedExtensions = [...new Set(requestedExtensions.map((extension) => {
    const normalized = String(extension || '').trim().toLowerCase();
    return normalized.startsWith('.') ? normalized : `.${normalized}`;
  }))];
  if (!allowedExtensions.length || allowedExtensions.some((extension) => !defaultAllowedExtensions.includes(extension))) {
    throw createError('Upload extensions must be selected from the supported image formats.', 400, 'FILE_TYPE_NOT_ALLOWED');
  }
  const categoryRestrictions = Array.isArray(payload.categoryRestrictions) ? payload.categoryRestrictions : [];
  if (categoryRestrictions.some((key) => !storageTaxonomy.categories[key]?.photographerUpload)) {
    throw createError('One or more upload categories are not available to photographers.', 400, 'FILE_TYPE_NOT_ALLOWED');
  }
  const request = insertRows('photographer_upload_requests', {
    event_id: event.id,
    photographer_id: payload.photographerId || null,
    photographer_name: String(payload.photographerName || '').trim(),
    photographer_email: String(payload.photographerEmail || '').trim(),
    token_hash: sha256(token),
    submission_code: submissionCode,
    expires_at: expiresAt,
    maximum_files: maximumFiles,
    maximum_total_bytes: maximumTotalBytes,
    allowed_extensions: serializeArray(allowedExtensions),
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

export function extendPhotographerUploadRequest(requestId, payload, actor, { authorized = false } = {}) {
  if (!authorized) assertManager(actor);
  const request = getRequestById(requestId);
  const expiresAt = validatedUploadExpiration(payload.expiresAt);
  const updated = updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], {
    expires_at: expiresAt,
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

export function retryPhotographerUploadRequest(requestId, actor) {
  const request = getRequestById(requestId);
  assertCanRetryUploadRequest(actor, request);
  const submission = getSubmission(request.id);
  if (!submission) throw createError('Submission record was not found.', 404);
  if (request.status === 'submitted' || submission.submitted_at) {
    throw createError('Submitted photographer originals cannot be reopened or overwritten.', 409, 'SUBMISSION_ALREADY_FINALIZED');
  }

  const retryableFiles = getSubmissionFiles(submission.id).filter((file) => retryableUploadStatuses.has(file.upload_status));
  if (retryableFiles.length === 0) {
    throw createError('This upload request has no failed or abandoned files to retry.', 409, 'UPLOAD_RETRY_NOT_AVAILABLE');
  }

  const timestamp = nowIso();
  const failedAttemptCount = retryableFiles.filter((file) => ['failed', 'verification_failed'].includes(file.upload_status)).length;
  const abandonedAttemptCount = retryableFiles.length - failedAttemptCount;
  for (const file of retryableFiles) {
    const wasFailed = ['failed', 'verification_failed'].includes(file.upload_status);
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: wasFailed ? 'superseded_failed_attempt' : 'superseded_abandoned_attempt',
      superseded_at: timestamp,
      superseded_by_retry: Number(request.retry_count || 0) + 1
    });
    updateRows('graph_upload_sessions', [{ column: 'media_file_id', value: file.id }], {
      encrypted_upload_url: '',
      status: 'superseded',
      last_error: file.upload_error_code || 'UPLOAD_RETRY_REQUESTED'
    });
  }

  const token = generatePublicToken();
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const updatedRequest = updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], {
    token_hash: sha256(token),
    status: 'active',
    expires_at: expiresAt,
    retry_count: Number(request.retry_count || 0) + 1,
    last_retry_at: timestamp,
    opened_at: null,
    started_at: null
  }).data[0];
  const activeFiles = getSubmissionFiles(submission.id);
  updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], {
    upload_status: 'retrying',
    validation_status: 'pending',
    processing_status: 'pending',
    total_files_expected: activeFiles.length,
    total_files_uploaded: activeFiles.filter((file) => file.upload_status === 'completed').length,
    total_bytes_expected: activeFiles.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0),
    total_bytes_uploaded: activeFiles.reduce((sum, file) => sum + Number(file.upload_status === 'completed' ? file.file_size_bytes : 0), 0)
  });

  writeStorageAuditLog({
    actorType: 'user',
    actorId: actor.id,
    action: 'photographer_upload_request.retry_created',
    eventId: request.event_id,
    submissionId: submission.id,
    requestId: request.id,
    metadata: { supersededFailedAttempts: failedAttemptCount, supersededAbandonedAttempts: abandonedAttemptCount }
  });
  return {
    ...toRequestContract(updatedRequest, token),
    supersededAttempts: retryableFiles.length,
    supersededFailedAttempts: failedAttemptCount,
    supersededAbandonedAttempts: abandonedAttemptCount
  };
}

export function findUploadRequestByPublicToken(publicToken, { markOpened = false } = {}) {
  const tokenHash = sha256(publicToken);
  const request = listRows('photographer_upload_requests').data.find((candidate) => safeCompareHash(candidate.token_hash, tokenHash));
  const expirationTime = Date.parse(request?.expires_at || '');
  if (!request || request.status === 'revoked' || !Number.isFinite(expirationTime) || expirationTime <= Date.now()) {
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
  const task = getLinkedPhotographerTask(request);
  const restrictions = requestCategoryRestrictions(request);
  const categories = getPhotographerCategories()
    .filter((category) => PHOTOGRAPHER_INTAKE_CATEGORY_KEYS.has(category.key))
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
  const progress = submission ? calculateProgress(submission) : {};

  return {
    task: task ? {
      id: task.id,
      title: task.title,
      status: task.status,
      shootDate: task.shootDate || task.eventDate || event.date,
      venue: task.venue || task.location || event.venue || '',
      deadline: task.uploadDeadline || '',
      accountManagerName: listRows('users', { filters: [{ column: 'id', value: task.assignedBy || task.createdBy }], single: true }).data?.name || ''
    } : null,
    event: {
      id: event.id,
      name: event.name,
      date: event.date,
      venue: event.venue || '',
      clientName: client?.name || ''
    },
    photographer: { name: request.photographer_name },
    instructions: request.notes || '',
    expiresAt: request.expires_at,
    submittedAt: submission?.submitted_at || request.submitted_at || null,
    readOnly: Boolean(submission?.submitted_at || request.status === 'submitted' || event.mediaClosed),
    mediaClosed: Boolean(event.mediaClosed),
    changesRequested: task?.status === 'changes_requested',
    changeRequests: task ? listRows('photography_change_requests').data
      .filter((change) => String(change.taskId) === String(task.id) && change.status === 'OPEN')
      .map((change) => ({
        ...change,
        items: listRows('photography_change_items').data.filter((item) => String(item.changeRequestId) === String(change.id))
      })) : [],
    limits: {
      maximumFiles: Number(request.maximum_files || defaultMaximumFiles),
      maximumTotalBytes: Number(request.maximum_total_bytes || defaultMaximumTotalBytes),
      allowedExtensions: requestAllowedExtensions(request)
    },
    categories,
    progress,
    files: progress.files || []
  };
}

export async function initializePublicUploadFile(publicToken, payload, options = {}) {
  const storageService = uploadStorageService(options);
  const request = findUploadRequestByPublicToken(publicToken);
  const event = getEvent(request.event_id);
  if (event.mediaClosed) throw createError('This event\'s media collection is closed for new uploads.', 409, 'EVENT_MEDIA_CLOSED');
  const submission = getSubmission(request.id);
  if (!submission) throw createError('Submission record was not found.', 404);
  if (submission.submitted_at) throw createError('This submission has already been finalized.', 409, 'SUBMISSION_ALREADY_FINALIZED');

  const category = validateCategory(request, payload.categoryKey);
  const { originalFilename, extension, fileSizeBytes, declaredMimeType } = validateFileMetadata(request, payload);
  const relativeSourcePath = normalizeRelativeUploadPath(payload.relativePath || originalFilename);
  const clientFileId = String(payload.clientFileId || '').trim().slice(0, 200);
  const localSha256 = String(payload.sha256 || '').trim().toLowerCase();
  const beforeReplacement = getSubmissionFiles(submission.id);
  const sameLogicalFile = (file) => (
    String(file.category_key) === String(payload.categoryKey)
    && String(file.original_filename) === originalFilename
    && Number(file.file_size_bytes) === fileSizeBytes
    && String(file.relative_source_path || file.original_filename) === relativeSourcePath
  );
  const completedMatch = beforeReplacement.find((file) => file.upload_status === 'completed' && (
    (clientFileId && file.client_file_id === clientFileId)
    || (localSha256 && file.local_sha256 === localSha256 && sameLogicalFile(file))
  ));
  if (completedMatch) {
    return {
      mediaFileId: completedMatch.id,
      uploadMode: completedMatch.upload_mode || 'resumable',
      status: 'completed',
      alreadyCompleted: true,
      duplicateStatus: completedMatch.duplicate_status || 'duplicate_in_submission'
    };
  }

  const explicitReplacementId = payload.replacesMediaFileId || payload.replaceMediaFileId;
  const replacementCandidates = beforeReplacement.filter((file) => {
    if (!retryableUploadStatuses.has(file.upload_status)) return false;
    if (explicitReplacementId && String(file.id) === String(explicitReplacementId)) return sameLogicalFile(file);
    if (clientFileId && file.client_file_id === clientFileId) return true;
    return ['failed', 'verification_failed'].includes(file.upload_status) && sameLogicalFile(file);
  });
  if (explicitReplacementId && !replacementCandidates.length) {
    throw createError('The upload attempt selected for replacement was not found.', 409, 'UPLOAD_REPLACEMENT_NOT_AVAILABLE');
  }
  replacementCandidates.forEach((file) => supersedeUploadAttempt(file));

  const existingFiles = getSubmissionFiles(submission.id);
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

  const storedFilename = buildFileStorageName({ originalFilename, mediaFileId: crypto.randomBytes(8).toString('hex') });
  const duplicateStatus = localSha256 && existingFiles.some((file) => file.local_sha256 === localSha256)
    ? 'duplicate_in_submission'
    : 'unique';
  const uploadMode = fileSizeBytes <= 10 * 1024 * 1024 && env.oneDriveUpload.mode === 'backend_proxy'
    ? 'simple'
    : 'resumable';
  const mediaFile = insertRows('media_files', {
    submission_id: submission.id,
    event_id: request.event_id,
    category_key: payload.categoryKey,
    duplicate_status: duplicateStatus,
    original_filename: originalFilename,
    stored_filename: storedFilename,
    relative_source_path: relativeSourcePath,
    client_file_id: clientFileId,
    mime_type: declaredMimeType,
    declared_mime_type: declaredMimeType,
    mime_verification_status: 'pending',
    malware_verification_status: 'pending',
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
    upload_mode: uploadMode,
    embedding_status: 'not_ready',
    bytes_uploaded: 0,
    created_at: nowIso()
  }).data[0];
  replacementCandidates.forEach((file) => updateRows('media_files', [{ column: 'id', value: file.id }], { superseded_by_media_file_id: mediaFile.id }));

  if (uploadMode === 'resumable') {
    let session;
    try {
      session = await storageService.createUploadSession(submission.drive_id, parentDriveItemId, storedFilename, { conflictBehavior: 'fail' });
    } catch (_error) {
      updateRows('media_files', [{ column: 'id', value: mediaFile.id }], {
        upload_status: 'failed',
        upload_error_code: 'UPLOAD_SESSION_CREATE_FAILED',
        upload_error_message: 'The provider upload session could not be created.'
      });
      updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], { upload_status: 'failed' });
      throw createError('The upload provider is temporarily unavailable.', 503, 'UPLOAD_SESSION_CREATE_FAILED');
    }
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

export async function completePublicUploadFile(publicToken, mediaFileId, payload, options = {}) {
  const storageService = uploadStorageService(options);
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  if (!submission) throw createError('Submission record was not found.', 404);
  const file = listRows('media_files', { filters: [{ column: 'id', value: mediaFileId }], single: true }).data;
  if (!file || isSupersededUploadAttempt(file) || String(file.submission_id) !== String(submission.id)) throw createError('File not found.', 404);

  const itemId = String(payload.driveItemId || payload.id || '').trim();
  if (!itemId) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'verification_failed',
      upload_error_code: 'UPLOAD_VERIFICATION_FAILED',
      upload_error_message: 'A verified remote item ID is required to complete the upload.'
    });
    throw createError('Upload verification failed.', 409, 'UPLOAD_VERIFICATION_FAILED');
  }

  let item;
  try {
    // Always re-read the item from Microsoft Graph. A client-supplied object is
    // never authoritative for completion, even when it came from an upload response.
    item = await storageService.getItem(submission.drive_id, itemId);
  } catch (_error) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'verification_failed',
      upload_error_code: 'UPLOAD_VERIFICATION_FAILED',
      upload_error_message: 'The uploaded drive item could not be verified.'
    });
    throw createError('Upload verification failed.', 409, 'UPLOAD_VERIFICATION_FAILED');
  }

  const verification = verifyDriveItemBinding(item, {
    itemId,
    driveId: submission.drive_id,
    parentItemId: file.parent_drive_item_id,
    name: file.stored_filename,
    size: file.file_size_bytes,
    sha256: file.server_sha256 || file.local_sha256
  });
  if (!verification.valid) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'verification_failed',
      upload_error_code: 'UPLOAD_VERIFICATION_FAILED',
      upload_error_message: 'Remote item metadata did not match the assigned upload destination.'
    });
    writeStorageAuditLog({
      actorType: 'photographer_token',
      action: 'photographer_upload.verification_failed',
      eventId: file.event_id,
      submissionId: file.submission_id,
      mediaFileId: file.id,
      requestId: request.id,
      metadata: { failedChecks: verification.failures }
    });
    throw createError('Upload verification failed.', 409, 'UPLOAD_VERIFICATION_FAILED');
  }

  const uploadMode = file.upload_mode || (file.server_sha256 ? 'simple' : 'resumable');
  const providerEvidence = providerContentEvidence(item, file.extension || path.extname(file.original_filename || '').toLowerCase());
  const serverByteVerified = Boolean(
    file.server_sha256
    && file.server_detected_mime
    && file.mime_verification_status === 'verified_bytes'
  );
  const contentEvidenceValid = !providerEvidence.malwareDetected
    && (uploadMode === 'simple' ? serverByteVerified : providerEvidence.valid);
  if (!contentEvidenceValid) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'verification_failed',
      upload_error_code: providerEvidence.malwareDetected ? 'MALWARE_DETECTED' : 'CONTENT_VERIFICATION_FAILED',
      upload_error_message: providerEvidence.malwareDetected
        ? 'The storage provider flagged this file as malware.'
        : 'File content evidence did not match the declared image.'
    });
    updateRows('graph_upload_sessions', [{ column: 'media_file_id', value: file.id }], {
      encrypted_upload_url: '',
      status: 'verification_failed',
      last_error: providerEvidence.malwareDetected ? 'MALWARE_DETECTED' : 'CONTENT_VERIFICATION_FAILED'
    });
    writeStorageAuditLog({
      actorType: 'photographer_token',
      action: 'photographer_upload.content_verification_failed',
      eventId: file.event_id,
      submissionId: file.submission_id,
      mediaFileId: file.id,
      requestId: request.id,
      metadata: { uploadMode, failedChecks: providerEvidence.failures }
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
    remote_sha256: verification.remoteSha256,
    checksum_verification_status: verification.checksumVerified
      ? 'verified'
      : serverByteVerified ? 'server_verified' : 'provider_verified',
    provider_verification_status: 'verified',
    provider_mime_type: providerEvidence.providerMimeType,
    provider_hash_type: providerEvidence.providerHashType,
    strong_provider_verification_status: providerEvidence.strongVerification ? 'verified' : 'not_applicable',
    mime_type: serverByteVerified ? file.server_detected_mime : providerEvidence.providerMimeType,
    mime_verification_status: serverByteVerified ? 'verified_bytes' : 'provider_verified',
    malware_verification_status: providerEvidence.malwareDetected ? 'detected' : 'provider_no_malware_detected',
    server_content_verification_status: serverByteVerified ? 'verified' : 'not_applicable',
    verified_drive_item_id: item.id,
    verified_at: nowIso(),
    uploaded_at: nowIso()
  }).data[0];
  updateRows('graph_upload_sessions', [{ column: 'media_file_id', value: file.id }], {
    encrypted_upload_url: '',
    status: 'completed',
    bytes_uploaded: file.file_size_bytes
  });
  const files = getSubmissionFiles(submission.id);
  updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], {
    total_files_uploaded: files.filter((candidate) => candidate.upload_status === 'completed' || String(candidate.id) === String(file.id)).length,
    total_bytes_uploaded: files.reduce((sum, candidate) => sum + Number(candidate.upload_status === 'completed' || String(candidate.id) === String(file.id) ? candidate.file_size_bytes : candidate.bytes_uploaded || 0), 0)
  });
  createStorageEvent('IMAGE_STORAGE_COMPLETED', {
    mediaFileId: updated.id,
    eventId: updated.event_id,
    clientId: listRows('events', { filters: [{ column: 'id', value: updated.event_id }], single: true }).data?.clientId || null,
    photographerTaskId: request.photographer_task_id || null,
    submissionId: updated.submission_id,
    categoryKey: updated.category_key,
    driveId: updated.drive_id,
    driveItemId: updated.drive_item_id,
    parentDriveItemId: updated.parent_drive_item_id,
    fileName: updated.stored_filename,
    originalFileName: updated.original_filename,
    extension: updated.extension,
    fileSizeBytes: updated.file_size_bytes,
    mimeType: updated.mime_type,
    uploadedAt: updated.uploaded_at,
    embeddingStatus: 'pending'
  });
  advanceLinkedPhotographerTask(request, 'uploading', {
    type: 'PHOTOGRAPHER_UPLOAD_STARTED',
    translationKey: 'notifications.photographerUploadStarted'
  });
  return { mediaFileId: updated.id, status: updated.upload_status };
}

export async function uploadSmallFileViaBackend(publicToken, mediaFileId, contentBase64, options = {}) {
  const storageService = uploadStorageService(options);
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  const file = listRows('media_files', { filters: [{ column: 'id', value: mediaFileId }], single: true }).data;
  if (!file || isSupersededUploadAttempt(file) || String(file.submission_id) !== String(submission.id)) throw createError('File not found.', 404);
  const body = Buffer.from(String(contentBase64 || ''), 'base64');
  if (body.byteLength !== Number(file.file_size_bytes)) throw createError('Uploaded bytes do not match declared file size.', 400);
  const detectedMimeType = detectedImageMime(body);
  if (!mimeMatchesExtension(detectedMimeType, file.extension || path.extname(file.original_filename || '').toLowerCase())) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'verification_failed',
      upload_error_code: 'CONTENT_TYPE_MISMATCH',
      upload_error_message: 'Uploaded bytes did not match the declared image type.',
      mime_verification_status: 'rejected'
    });
    throw createError('Upload verification failed.', 409, 'UPLOAD_VERIFICATION_FAILED');
  }
  const serverSha256 = crypto.createHash('sha256').update(body).digest('hex');
  const declaredSha256 = String(file.local_sha256 || '').trim().toLowerCase();
  if (declaredSha256 && declaredSha256 !== serverSha256) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'verification_failed',
      upload_error_code: 'UPLOAD_VERIFICATION_FAILED',
      upload_error_message: 'Uploaded bytes did not match the declared checksum.'
    });
    throw createError('Upload verification failed.', 409, 'UPLOAD_VERIFICATION_FAILED');
  }
  updateRows('media_files', [{ column: 'id', value: file.id }], {
    local_sha256: serverSha256,
    server_sha256: serverSha256,
    server_detected_mime: detectedMimeType,
    mime_type: detectedMimeType,
    mime_verification_status: 'verified_bytes',
    server_content_verification_status: 'verified'
  });
  advanceLinkedPhotographerTask(request, 'uploading', {
    type: 'PHOTOGRAPHER_UPLOAD_STARTED',
    translationKey: 'notifications.photographerUploadStarted'
  });
  let item;
  try {
    item = await storageService.uploadSmallFile(file.drive_id, file.parent_drive_item_id, file.stored_filename, body, {
      contentType: detectedMimeType
    });
  } catch (_error) {
    updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'failed',
      upload_error_code: 'UPLOAD_PROVIDER_UNAVAILABLE',
      upload_error_message: 'The provider upload did not complete.'
    });
    updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], { upload_status: 'failed' });
    throw createError('The upload provider is temporarily unavailable.', 503, 'UPLOAD_PROVIDER_UNAVAILABLE');
  }
  return completePublicUploadFile(publicToken, mediaFileId, { driveItemId: item.id }, { storageService });
}

export function reportPublicUploadProgress(publicToken, mediaFileId, payload) {
  const request = findUploadRequestByPublicToken(publicToken);
  const submission = getSubmission(request.id);
  const file = listRows('media_files', { filters: [{ column: 'id', value: mediaFileId }], single: true }).data;
  if (!file || isSupersededUploadAttempt(file) || String(file.submission_id) !== String(submission.id)) throw createError('File not found.', 404);
  if (file.upload_status === 'completed') throw createError('Completed files cannot be changed through progress reporting.', 409);
  const allowedProgressStatuses = new Set(['uploading', 'paused', 'retrying', 'verifying', 'failed', 'cancelled']);
  const requestedStatus = payload.status ? String(payload.status).trim().toLowerCase() : file.upload_status;
  if (!allowedProgressStatuses.has(requestedStatus)) {
    throw createError('Upload progress status is invalid.', 400, 'INVALID_UPLOAD_PROGRESS_STATUS');
  }
  const reportedBytes = Number(payload.bytesUploaded || 0);
  if (!Number.isFinite(reportedBytes)) throw createError('Uploaded byte progress is invalid.', 400, 'INVALID_UPLOAD_PROGRESS');
  const bytesUploaded = Math.max(Number(file.bytes_uploaded || 0), Math.max(0, Math.min(reportedBytes, Number(file.file_size_bytes || 0))));
  const failedOrCancelled = ['failed', 'cancelled'].includes(requestedStatus);
  const persistedStatus = requestedStatus === 'failed' && file.upload_status === 'verification_failed'
    ? 'verification_failed'
    : requestedStatus;
  const errorCode = failedOrCancelled
    ? String(payload.errorCode || (requestedStatus === 'cancelled' ? 'CLIENT_UPLOAD_CANCELLED' : 'CLIENT_UPLOAD_FAILED')).toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 80) || 'CLIENT_UPLOAD_FAILED'
    : '';
  const updated = updateRows('media_files', [{ column: 'id', value: file.id }], {
    bytes_uploaded: bytesUploaded,
    upload_status: persistedStatus,
    ...(failedOrCancelled ? {
      upload_error_code: file.upload_status === 'verification_failed' ? file.upload_error_code : errorCode,
      upload_error_message: file.upload_status === 'verification_failed' ? file.upload_error_message : sanitizedClientError(payload.errorMessage)
    } : {})
  }).data[0];
  updateRows('graph_upload_sessions', [{ column: 'media_file_id', value: file.id }], {
    encrypted_upload_url: '',
    bytes_uploaded: bytesUploaded,
    status: requestedStatus,
    ...(failedOrCancelled ? { last_error: errorCode } : {})
  });
  const activeFiles = getSubmissionFiles(submission.id);
  updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], {
    upload_status: failedOrCancelled ? 'failed' : requestedStatus === 'paused' ? 'paused' : 'uploading',
    started_at: submission.started_at || nowIso(),
    total_files_expected: activeFiles.length,
    total_files_uploaded: activeFiles.filter((candidate) => candidate.upload_status === 'completed').length,
    total_bytes_expected: activeFiles.reduce((sum, candidate) => sum + Number(candidate.file_size_bytes || 0), 0),
    total_bytes_uploaded: activeFiles.reduce((sum, candidate) => sum + Number(candidate.upload_status === 'completed' ? candidate.file_size_bytes : candidate.bytes_uploaded || 0), 0)
  });
  if (bytesUploaded > 0 && !failedOrCancelled) {
    advanceLinkedPhotographerTask(request, 'uploading', {
      type: 'PHOTOGRAPHER_UPLOAD_STARTED',
      translationKey: 'notifications.photographerUploadStarted'
    });
  }
  return { mediaFileId: updated.id, status: updated.upload_status, bytesUploaded, errorCode: updated.upload_error_code || null };
}

function buildSubmissionManifest(request, submission) {
  const event = getEvent(request.event_id);
  const client = getClient(event.clientId);
  const files = getSubmissionFiles(submission.id);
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
  const files = getSubmissionFiles(submission.id);
  if (files.length === 0) throw createError('Upload at least one verified file before submitting.', 409);
  if (files.some((file) => ['uploading', 'preparing_upload', 'paused', 'retrying', 'verifying'].includes(file.upload_status))) {
    throw createError('Uploads are still in progress.', 409);
  }
  if (files.some((file) => ['failed', 'verification_failed'].includes(file.upload_status))) {
    throw createError('Resolve failed files before submitting.', 409);
  }
  if (files.some((file) => file.upload_status !== 'completed')) {
    throw createError('Every file must be verified before submitting.', 409);
  }
  const unverifiedFile = files.find((file) => (
    !file.drive_id
    || !file.drive_item_id
    || !file.parent_drive_item_id
    || !file.stored_filename
    || String(file.verified_drive_item_id || '') !== String(file.drive_item_id)
    || file.provider_verification_status !== 'verified'
    || !['verified_bytes', 'provider_verified'].includes(file.mime_verification_status)
    || file.malware_verification_status !== 'provider_no_malware_detected'
    || !(
      ['verified', 'server_verified'].includes(file.checksum_verification_status)
      || (file.checksum_verification_status === 'provider_verified' && file.strong_provider_verification_status === 'verified')
    )
  ));
  if (unverifiedFile) {
    throw createError('Every completed file must pass provider and checksum verification before submitting.', 409, 'UPLOAD_VERIFICATION_FAILED');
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
  const linkedTask = getLinkedPhotographerTask(request);
  if (linkedTask) {
    const nextVersion = Number(linkedTask.currentDeliveryVersion || 0) + 1;
    // An Account Manager actively reviewing/editing this task owns the status
    // field until they act on it — a concurrent photographer resubmission
    // must not silently kick them out of that session (it still gets a new
    // delivery version below, just without clobbering task.status).
    const preserveActiveReview = ['am_editing', 'under_review'].includes(String(linkedTask.status || '').toLowerCase());
    updateRows('photographer_tasks', [{ column: 'id', value: linkedTask.id }], {
      ...(preserveActiveReview ? {} : { status: 'submitted' }),
      currentDeliveryVersion: nextVersion,
      submittedAt: timestamp,
      updatedAt: timestamp
    });
    insertRows('photography_deliveries', {
      taskId: linkedTask.id,
      version: nextVersion,
      imageCount: files.length,
      totalSize: files.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0),
      submittedAt: timestamp,
      submittedBy: request.photographer_name || 'Photographer',
      status: nextVersion > 1 ? 'RESUBMITTED' : 'SUBMITTED',
      reviewedBy: null,
      reviewedAt: null,
      approvedBy: null,
      approvedAt: null,
      createdAt: timestamp
    });
  }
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
  advanceLinkedPhotographerTask(request, 'submitted', {
    type: 'PHOTOGRAPHER_SUBMISSION_RECEIVED',
    translationKey: 'notifications.photographerSubmissionReceived',
    priority: 'IMPORTANT'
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
