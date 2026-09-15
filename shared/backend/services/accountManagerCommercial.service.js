import { hasPermission } from '../config/permissions.js';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
import {
  createPhotographerUploadRequest,
  extendPhotographerUploadRequest,
  getPhotographerUploadRequest,
  getUploadRequestProgress,
  retryPhotographerUploadRequest
} from './photographerUpload.service.js';
import { assertWorkflowStatus, assertWorkflowTransition, normalizeStatusCode, workflowInitial } from './accountManagerWorkflow.service.js';
import {
  accountManagerError,
  assertAssignedClient,
  assertAssignedEvent,
  assertAuthorizedMediaVersion,
  assertOwnedPhotographerTask,
  assertOwnedProposal,
  assignedEventIdSet,
  isAccountManagerSupervisor,
  safeClientDto,
  safeEventDto,
  safeMediaVersionDto
} from './accountManagerPolicy.service.js';
import { notifyAccountManagerResource, recordAccountManagerAction } from './accountManagerActivity.service.js';
import { findActiveMediaByOneDriveLocation, listMediaWithDetectionsByPhotographerTask } from '../db/repositories/mediaDetections.repository.js';
import { markOneDriveMediaWorkflowDeleted, updateOneDriveMediaReview, updateOneDriveMediaWorkflowLocation } from '../db/repositories/media.repository.js';
import { runYoloForMedia } from './yoloProcessing.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { getOneDrivePreviewReference, getOneDriveThumbnailSets } from './oneDrive.service.js';
import { writeStorageAuditLog } from './storageAudit.service.js';
import { getPhotographerCategories } from '../config/storageTaxonomy.js';
import { createAccountManagerStudioRequest } from './accountManagerRequests.service.js';
import { createStudioEventUpload, uploadStudioEventFileChunk } from './studioEventUpload.service.js';
import { listEventAreaCategories } from './studioSubmission.service.js';
import {
  cancelPendingPhotographerMediaIngestion,
  ingestCompletedPhotographerUploads,
} from './photographerMediaIngestion.service.js';

function nowIso() { return new Date().toISOString(); }
function text(value, max = 4000) { return String(value ?? '').trim().slice(0, max); }
function code(value) { return normalizeStatusCode(value); }
function list(value) { return Array.isArray(value) ? [...new Set(value.filter((item) => item !== null && item !== undefined))] : []; }
function paginate(items, query = {}) {
  const page = Math.max(1, Number(query.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(query.pageSize) || 25));
  return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize };
}
function sequence(prefix, table, field) {
  const year = new Date().getUTCFullYear();
  const next = listRows(table).data.filter((row) => String(row[field] || '').startsWith(`${prefix}-${year}-`)).length + 1;
  return `${prefix}-${year}-${String(next).padStart(5, '0')}`;
}
function date(value, field) {
  if (value === undefined || value === null || value === '') return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw accountManagerError('VALIDATION_FAILED', `${field} must use YYYY-MM-DD.`, 400);
  return String(value);
}
function dateTime(value, field) {
  if (value === undefined || value === null || value === '') return '';
  const parsed = Date.parse(String(value));
  if (!Number.isFinite(parsed)) throw accountManagerError('VALIDATION_FAILED', `${field} must be a valid date and time.`, 400);
  return new Date(parsed).toISOString();
}
function json(value, fallback = []) {
  if (Array.isArray(value)) return value;
  if (!value) return fallback;
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : fallback; } catch { return fallback; }
}
function bytesLabel(value) {
  const bytes = Number(value || 0);
  if (bytes >= 1024 ** 3) return `${Math.round(bytes / 1024 ** 3 * 10) / 10} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2 * 10) / 10} MB`;
  return `${Math.max(0, bytes)} B`;
}
function publicTaskUrl(uploadUrl) {
  return String(uploadUrl || '').replace('/photographer-upload/', '/photographer/task/');
}
function taskCategories(taskId) {
  const configured = listRows('photography_categories').data.filter((category) => String(category.taskId) === String(taskId));
  if (configured.length) return configured.sort((a, b) => Number(a.position || 0) - Number(b.position || 0));
  return getPhotographerCategories().filter((category) => PHOTOGRAPHER_INTAKE_CATEGORY_KEYS.has(category.key)).map((category, index) => ({
    id: category.key,
    taskId,
    key: category.key,
    name: category.displayName,
    folderName: category.folderName,
    oneDriveFolderId: '',
    required: Boolean(category.required),
    minimumImages: 0,
    position: index + 1
  }));
}

const PHOTOGRAPHER_INTAKE_CATEGORY_KEYS = new Set(['setup', 'general']);
function mediaForTask(taskId, { includeDeleted = false } = {}) {
  const requests = listRows('photographer_upload_requests').data.filter((request) => String(request.photographer_task_id || '') === String(taskId));
  const requestIds = new Set(requests.map((request) => String(request.id)));
  const submissionIds = new Set(listRows('photographer_submissions').data.filter((submission) => requestIds.has(String(submission.upload_request_id))).map((submission) => String(submission.id)));
  return listRows('media_files').data
    .filter((file) => submissionIds.has(String(file.submission_id)) && (includeDeleted || !['deleted', 'replaced'].includes(String(file.upload_status))))
    .sort((a, b) => String(b.uploaded_at || b.created_at || '').localeCompare(String(a.uploaded_at || a.created_at || '')));
}
function mediaDto(file) {
  return {
    id: file.id,
    taskId: file.photographer_task_id || null,
    submissionId: file.submission_id,
    fileName: file.stored_filename || file.original_filename,
    originalFileName: file.original_filename,
    categoryKey: file.category_key,
    categoryId: file.category_id || file.category_key,
    mimeType: file.mime_type,
    fileSize: Number(file.file_size_bytes || 0),
    fileSizeLabel: bytesLabel(file.file_size_bytes),
    width: file.width || null,
    height: file.height || null,
    oneDriveItemId: file.drive_item_id || '',
    oneDriveFolderId: file.parent_drive_item_id || '',
    oneDriveUrl: file.web_url || '',
    uploadedByType: file.uploaded_by_type || 'PHOTOGRAPHER',
    uploadedByName: file.uploaded_by_name || file.photographer_name || '',
    status: file.upload_status || 'queued',
    syncStatus: file.sync_status || (file.upload_status === 'completed' ? 'queued' : file.upload_status || 'queued'),
    processingStatus: file.processing_status || (file.upload_status === 'completed' ? 'QUEUED' : file.upload_status || 'UPLOADED'),
    classificationStatus: file.classification_status || (file.upload_status === 'completed' ? 'PENDING' : 'NOT_READY'),
    embeddingStatus: file.embedding_status || (file.upload_status === 'completed' ? 'PENDING' : 'NOT_READY'),
    uploadedAt: file.uploaded_at || file.created_at || null,
    createdAt: file.created_at || null,
    replacedMediaId: file.replaced_media_id || null,
    tags: json(file.tags_json, []),
    title: file.display_title || '',
    description: file.description || '',
    notes: file.notes || '',
    // Photographer uploads live in the generic media collection, so previews
    // use the raw-media access form (keyed by media_files.id) rather than the
    // published-package media route. Only completed uploads are resolvable.
    previewUrl: file.upload_status === 'completed' ? `/api/account-manager/media/${encodeURIComponent(`raw:${String(file.id)}`)}/preview` : null,
    // Review previews use task-scoped routes so staged photographer media can
    // be opened before it is published into the general media workspace.
    taskPreviewUrl: file.upload_status === 'completed' && file.photographer_task_id
      ? `/api/account-manager/photographer-tasks/${encodeURIComponent(String(file.photographer_task_id))}/media/${encodeURIComponent(String(file.id))}/preview`
      : null,
    thumbnailUrl: file.upload_status === 'completed' && file.photographer_task_id
      ? `/api/account-manager/photographer-tasks/${encodeURIComponent(String(file.photographer_task_id))}/media/${encodeURIComponent(String(file.id))}/thumbnail?size=small`
      : null,
    // Populated by enrichMediaWithDetections() on the task-detail read path
    // once the AI pipeline has processed this photo; null/empty otherwise.
    aiSuggestedCategory: null,
    aiConfidence: null,
    detections: [],
    // Review metadata is intentionally stored separately from the original
    // photographer upload bucket and from the AI prediction.  A reviewer can
    // therefore correct an image without either moving it out of staging or
    // destroying useful model-evaluation data.
    aiCategory: file.ai_category || null,
    reviewedCategory: file.reviewed_category || null,
    finalCategory: file.final_category || null,
    mediaGroup: file.media_group || null,
    reviewStatus: file.review_status || (file.final_category ? 'SEARCHABLE' : file.reviewed_category ? 'REVIEWED' : 'NEEDS_REVIEW'),
    canonicalFilename: file.canonical_filename || null,
    oneDrivePath: file.onedrive_path || null,
    reviewedBy: file.reviewed_by || null,
    reviewedAt: file.reviewed_at || null,
    approvedBy: file.approved_by || null,
    approvedAt: file.approved_at || null,
    organizationError: file.organization_error || ''
  };
}
function latestUploadRequest(taskId) {
  return listRows('photographer_upload_requests').data
    .filter((request) => String(request.photographer_task_id || '') === String(taskId))
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] || null;
}
function deliveriesForTask(taskId) {
  return listRows('photography_deliveries').data
    .filter((delivery) => String(delivery.taskId) === String(taskId))
    .sort((a, b) => Number(a.version || 0) - Number(b.version || 0));
}
function changeRequestsForTask(taskId) {
  return listRows('photography_change_requests').data
    .filter((request) => String(request.taskId) === String(taskId))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .map((request) => ({
      ...request,
      items: listRows('photography_change_items').data.filter((item) => String(item.changeRequestId) === String(request.id))
    }));
}
function taskProgress(task) {
  const request = latestUploadRequest(task.id);
  const progress = request ? getUploadRequestProgress(request.id) : {};
  const media = mediaForTask(task.id);
  const categories = taskCategories(task.id).map((category) => {
    const count = media.filter((file) => String(file.category_key) === String(category.key || category.id)).length;
    return {
      ...category,
      imageCount: count,
      completed: count > 0 && (!Number(category.minimumImages) || count >= Number(category.minimumImages))
    };
  });
  return {
    ...(progress || {}),
    imageCount: media.length,
    totalSize: media.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0),
    totalSizeLabel: bytesLabel(media.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0)),
    categoryCount: categories.filter((category) => category.imageCount > 0).length,
    requiredCategoryCount: categories.filter((category) => category.required).length,
    completedRequiredCategoryCount: categories.filter((category) => category.required && category.completed).length,
    categories
  };
}

function photographerTaskDto(task) {
  const uploadRequests = listRows('photographer_upload_requests').data
    .filter((request) => String(request.photographer_task_id || '') === String(task.id))
    .map((request) => ({
      id: request.id,
      submissionCode: request.submission_code,
      status: request.status,
      expiresAt: request.expires_at,
      linkStatus: request.status === 'revoked' ? 'DISABLED' : Date.parse(request.expires_at || '') <= Date.now() ? 'EXPIRED' : 'ACTIVE',
      uploadUrl: request.uploadUrl,
      publicUrl: request.publicUrl
    }));
  const event = listRows('events', { filters: [{ column: 'id', value: task.eventId }], single: true }).data;
  const client = listRows('clients', { filters: [{ column: 'id', value: task.clientId || event?.clientId }], single: true }).data;
  const currentLink = latestUploadRequest(task.id);
  const progress = taskProgress(task);
  return {
    id: task.id,
    taskNumber: task.taskNumber,
    clientId: task.clientId,
    clientName: client?.name || '',
    eventId: task.eventId,
    eventName: event?.name || event?.eventName || '',
    photographerId: task.photographerId || null,
    photographerName: task.photographerName || '',
    photographerEmail: task.photographerEmail || '',
    photographerPhone: task.photographerPhone || '',
    photographerAgency: task.photographerAgency || '',
    assignedBy: task.assignedBy,
    title: task.title,
    instructions: task.instructions || '',
    notes: task.notes || '',
    priority: task.priority,
    status: task.status,
    shootDate: task.shootDate || task.eventDate || '',
    eventDate: task.eventDate || task.shootDate || '',
    startTime: task.startTime || '',
    endTime: task.endTime || '',
    venue: task.venue || task.location || event?.venue || '',
    location: task.location || task.venue || event?.location || '',
    uploadDeadline: task.uploadDeadline || '',
    linkExpirationDate: task.linkExpirationDate || currentLink?.expires_at || '',
    allowExtraCategories: task.allowExtraCategories !== false,
    currentDeliveryVersion: Number(task.currentDeliveryVersion || 0),
    uploadRequests,
    currentLink: currentLink ? {
      id: currentLink.id,
      submissionCode: currentLink.submission_code,
      status: currentLink.status,
      linkStatus: currentLink.status === 'revoked' ? 'DISABLED' : Date.parse(currentLink.expires_at || '') <= Date.now() ? 'EXPIRED' : 'ACTIVE',
      expiresAt: currentLink.expires_at,
      uploadUrl: currentLink.uploadUrl || publicTaskUrl(currentLink.uploadUrl || ''),
      publicUrl: currentLink.publicUrl || publicTaskUrl(currentLink.uploadUrl || '')
    } : null,
    progress,
    categories: progress.categories,
    reviewCategories: reviewCategories().map((category) => ({
      key: category.canonicalKey || category.key,
      name: category.displayName,
      folderName: category.folderName,
      mediaGroup: category.mediaGroup || 'setup'
    })),
    media: mediaForTask(task.id).map(mediaDto),
    deliveries: deliveriesForTask(task.id),
    changeRequests: changeRequestsForTask(task.id),
    activity: listRows('audit_log').data
      .filter((entry) => String(entry.resourceId || '') === String(task.id) || String(entry.resource_id || '') === String(task.id))
      .sort((a, b) => String(b.createdAt || b.created_at || '').localeCompare(String(a.createdAt || a.created_at || ''))),
    createdAt: task.createdAt || task.created_at,
    updatedAt: task.updatedAt || task.updated_at,
    completedAt: task.completedAt || null
  };
}

function accessiblePhotographerTasks(actor) {
  const eventIds = assignedEventIdSet(actor);
  return listRows('photographer_tasks').data.filter((task) => isAccountManagerSupervisor(actor)
    || String(task.assignedBy ?? task.createdBy) === String(actor.id)
    || eventIds.has(String(task.eventId)));
}

export function listAccountManagerPhotographerTasks(actor, query = {}) {
  let items = accessiblePhotographerTasks(actor);
  if (query.eventId) { assertAssignedEvent(actor, query.eventId); items = items.filter((item) => String(item.eventId) === String(query.eventId)); }
  if (query.status) items = items.filter((item) => item.status === code(query.status));
  if (query.clientId) items = items.filter((item) => String(item.clientId) === String(query.clientId));
  if (query.accountManagerId) items = items.filter((item) => String(item.assignedBy ?? item.accountManagerId) === String(query.accountManagerId));
  if (query.photographer) {
    const needle = text(query.photographer, 180).toLowerCase();
    items = items.filter((item) => String(item.photographerName || '').toLowerCase().includes(needle));
  }
  if (query.search) {
    const needle = text(query.search, 180).toLowerCase();
    items = items.filter((item) => {
      const dto = photographerTaskDto(item);
      return [dto.taskNumber, dto.title, dto.eventName, dto.clientName, dto.photographerName, dto.photographerAgency]
        .some((value) => String(value || '').toLowerCase().includes(needle));
    });
  }
  if (query.eventDateFrom) items = items.filter((item) => String(item.eventDate || item.shootDate || '') >= String(query.eventDateFrom));
  if (query.eventDateTo) items = items.filter((item) => String(item.eventDate || item.shootDate || '') <= String(query.eventDateTo));
  if (query.deadlineFrom) items = items.filter((item) => String(item.uploadDeadline || '') >= String(query.deadlineFrom));
  if (query.deadlineTo) items = items.filter((item) => String(item.uploadDeadline || '') <= String(query.deadlineTo));
  items.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
  return paginate(items.map(photographerTaskDto), query);
}

async function createSecureTaskLink(actor, task, payload = {}) {
  const categoryRestrictions = taskCategories(task.id)
    .filter((category) => category.required || !task.allowExtraCategories)
    .map((category) => category.key || category.id)
    .filter(Boolean);
  const now = Date.now();
  const deadlineTime = Date.parse(task.uploadDeadline || '');
  const futureDeadlineTime = Number.isFinite(deadlineTime) && deadlineTime > now ? deadlineTime : Number.POSITIVE_INFINITY;
  const defaultExpirationTime = Math.min(futureDeadlineTime, now + 14 * 24 * 60 * 60 * 1000);
  const storedExpirationTime = Date.parse(task.linkExpirationDate || '');
  const reusableStoredExpiration = Number.isFinite(storedExpirationTime) && storedExpirationTime > now ? task.linkExpirationDate : undefined;
  const expiresAt = payload.expiresAt || reusableStoredExpiration || new Date(defaultExpirationTime).toISOString();
  const result = await createPhotographerUploadRequest(task.eventId, {
    ...payload,
    photographerTaskId: task.id,
    photographerId: task.photographerId || null,
    photographerName: task.photographerName || '',
    photographerEmail: task.photographerEmail || '',
    notes: task.instructions || '',
    categoryRestrictions: categoryRestrictions.length ? categoryRestrictions : undefined,
    expiresAt
  }, actor);
  const rawRequest = listRows('photographer_upload_requests', { filters: [{ column: 'id', value: result.id }], single: true }).data;
  if (rawRequest) {
    updateRows('photographer_upload_requests', [{ column: 'id', value: rawRequest.id }], {
      photographer_task_id: task.id,
      batch_name: task.title
    });
  }
  return { ...result, uploadUrl: publicTaskUrl(result.uploadUrl), publicUrl: publicTaskUrl(result.uploadUrl) };
}

function createTaskCategories(taskId, payload = {}) {
  const requiredKeys = new Set(['setup', 'general']);
  const minimums = payload.minimumImagesByCategory && typeof payload.minimumImagesByCategory === 'object' ? payload.minimumImagesByCategory : {};
  const base = getPhotographerCategories().filter((category) => PHOTOGRAPHER_INTAKE_CATEGORY_KEYS.has(category.key));
  base.forEach((category, index) => {
    const key = category.key;
    insertRows('photography_categories', {
      taskId,
      key,
      name: category.displayName || category.name,
      folderName: category.folderName || category.displayName || category.name,
      oneDriveFolderId: '',
      required: requiredKeys.size ? requiredKeys.has(key) || requiredKeys.has(category.displayName) : Boolean(category.required),
      minimumImages: Math.max(0, Number(minimums[key] || minimums[category.displayName] || 0)),
      custom: Boolean(category.custom),
      position: index + 1,
      createdAt: nowIso()
    });
  });
}

export async function createAccountManagerPhotographerTask(actor, payload = {}) {
  const event = assertAssignedEvent(actor, payload.eventId);
  const client = assertAssignedClient(actor, event.clientId);
  if (String(client.id) !== String(event.clientId)) throw accountManagerError('EVENT_CLIENT_MISMATCH', 'Event does not belong to the selected client.', 400);
  if (payload.photographerId) {
    const photographer = listRows('users', { filters: [{ column: 'id', value: Number(payload.photographerId) }], single: true }).data;
    if (!photographer || photographer.disabled || photographer.role !== 'photographer') throw accountManagerError('PHOTOGRAPHER_NOT_FOUND', 'Photographer not found.', 404);
  }
  const title = text(payload.title || `${event.eventName || event.name} photography delivery`, 180);
  const photographerName = text(payload.photographerName, 180);
  if (!photographerName) throw accountManagerError('VALIDATION_FAILED', 'Photographer name is required.', 400);
  if (!payload.uploadDeadline) throw accountManagerError('VALIDATION_FAILED', 'Upload deadline is required.', 400);
  if (Date.parse(payload.uploadDeadline) <= Date.now()) throw accountManagerError('VALIDATION_FAILED', 'Upload deadline must be in the future.', 400);
  const timestamp = nowIso();
  const status = assertWorkflowStatus('photographer_task', payload.status || 'waiting_for_upload');
  const task = insertRows('photographer_tasks', {
    taskNumber: sequence('PHT', 'photographer_tasks', 'taskNumber'),
    clientId: client.id,
    eventId: event.id,
    photographerId: payload.photographerId || null,
    photographerName,
    photographerEmail: text(payload.photographerEmail, 254).toLowerCase(),
    photographerPhone: text(payload.photographerPhone, 80),
    photographerAgency: text(payload.photographerAgency || payload.photographyCompany, 180),
    assignedBy: actor.id,
    title,
    instructions: text(payload.instructions, 8000),
    notes: text(payload.notes, 4000),
    priority: code(payload.priority || 'normal'),
    status,
    eventDate: date(payload.photographyDate || payload.shootDate || payload.eventDate || event.eventDate || event.date, 'eventDate'),
    shootDate: date(payload.photographyDate || payload.shootDate || payload.eventDate || event.eventDate || event.date, 'shootDate'),
    startTime: text(payload.startTime, 20),
    endTime: text(payload.endTime, 20),
    venue: text(payload.venue || payload.location || event.venue || event.location, 300),
    location: text(payload.venue || payload.location || event.location, 300),
    uploadDeadline: dateTime(payload.uploadDeadline, 'uploadDeadline'),
    linkExpirationDate: payload.linkExpirationDate || '',
    allowExtraCategories: false,
    currentDeliveryVersion: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
    completedAt: null
  }).data[0];
  createTaskCategories(task.id, payload);
  let linkedTask = task;
  let link = null;
  try {
    link = await createSecureTaskLink(actor, task, { expiresAt: payload.linkExpirationDate || undefined });
    linkedTask = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'waiting_for_upload', updatedAt: nowIso() }).data[0] || task;
  } catch (error) {
    linkedTask = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'draft', linkGenerationError: error?.message || String(error), updatedAt: nowIso() }).data[0] || task;
  }
  recordAccountManagerAction({ actor, action: 'PHOTOGRAPHY_TASK_CREATED', resourceType: 'photographer_tasks', resourceId: task.id, next: photographerTaskDto(linkedTask), detail: `Created photographer task ${task.taskNumber}.` });
  if (link) recordAccountManagerAction({ actor, action: 'PHOTOGRAPHER_LINK_GENERATED', resourceType: 'photographer_tasks', resourceId: task.id, next: { uploadRequestId: link.id, expiresAt: link.expiresAt }, detail: 'Generated secure photographer task link.' });
  notifyAccountManagerResource({ userId: task.photographerId, type: 'PHOTOGRAPHER_TASK_ASSIGNED', translationKey: 'notifications.photographerTaskAssigned', translationParamsJson: { taskNumber: task.taskNumber, eventName: event.name || event.eventName }, resourceType: 'photographer_task', resourceId: task.id, priority: task.priority === 'urgent' ? 'URGENT' : 'IMPORTANT', eventKey: `photographer-task:${task.id}` });
  const dto = photographerTaskDto(linkedTask);
  return link ? {
    ...dto,
    currentLink: {
      ...(dto.currentLink || {}),
      id: link.id,
      linkStatus: 'ACTIVE',
      expiresAt: link.expiresAt,
      uploadUrl: link.uploadUrl,
      publicUrl: link.publicUrl
    },
    linkOneTimeOnly: true
  } : dto;
}

// AI detection data lives in public.media/public.media_detections, joined to
// media_files (the generic-collection table photographerTaskDto reads) by
// submissionId+originalFileName — the same fields ingestOneDriveMediaItem()
// stamps into public.media.metadata. This is an enhancement layer only: if
// the AI pipeline hasn't processed a photo yet (or the query fails), the
// photo still renders with its existing fields untouched.
async function enrichMediaWithDetections(taskId, media) {
  if (!media.length) return media;
  let detectionRows;
  try {
    detectionRows = await listMediaWithDetectionsByPhotographerTask(taskId);
  } catch (error) {
    console.error('Failed to load AI detections for photographer task review.', { taskId, message: error?.message });
    return media;
  }
  if (!detectionRows.length) return media;
  const byKey = new Map();
  for (const row of detectionRows) {
    const submissionId = row.metadata?.submissionId;
    const originalFileName = row.metadata?.originalFileName;
    if (submissionId === undefined || submissionId === null || !originalFileName) continue;
    byKey.set(`${submissionId}::${originalFileName}`, row);
  }
  return media.map((file) => {
    const match = byKey.get(`${file.submissionId}::${file.originalFileName}`);
    if (!match) return file;
    const confidence = Number(match.classification_confidence);
    return {
      ...file,
      // previewUrl already points at the raw-media route keyed by
      // media_files.id (set in mediaDto()) — do not overwrite it with
      // match.id, which is the unrelated public.media detection row id.
      processingStatus: match.processing_status || file.processingStatus,
      classificationStatus: match.classification_status || file.classificationStatus,
      embeddingStatus: match.embedding_status || file.embeddingStatus,
      aiSuggestedCategory: match.primary_category || file.aiCategory || null,
      aiCategory: match.primary_category || file.aiCategory || null,
      aiConfidence: Number.isFinite(confidence) ? Math.round(confidence * 100) : file.aiConfidence,
      detections: Array.isArray(match.detections)
        ? match.detections.slice(0, 5).map((item) => ({
          label: item.label,
          confidence: Number.isFinite(Number(item.confidence)) ? Math.round(Number(item.confidence) * 100) : null
        }))
        : []
    };
  });
}

export function getAccountManagerPhotographerTask(actor, taskId) {
  return photographerTaskDto(assertOwnedPhotographerTask(actor, taskId));
}

// Kept separate from getAccountManagerPhotographerTask (reused synchronously
// by 5+ call sites in accountManagerAdmin.service.js) so this AI-enrichment
// path only touches the two Account Manager-facing review routes that
// actually need it, rather than making every existing caller async.
export async function getAccountManagerPhotographerTaskWithAi(actor, taskId) {
  const dto = getAccountManagerPhotographerTask(actor, taskId);
  return { ...dto, media: await enrichMediaWithDetections(taskId, dto.media) };
}

export function updateAccountManagerPhotographerTask(actor, taskId, payload = {}) {
  const current = assertOwnedPhotographerTask(actor, taskId);
  const patch = {};
  if (['draft', 'assigned'].includes(current.status)) {
    if (payload.title !== undefined) patch.title = text(payload.title, 180);
    if (payload.instructions !== undefined) patch.instructions = text(payload.instructions, 8000);
    if (payload.priority !== undefined) patch.priority = code(payload.priority);
    if (payload.uploadDeadline !== undefined) patch.uploadDeadline = dateTime(payload.uploadDeadline, 'uploadDeadline');
    if (payload.photographerName !== undefined) patch.photographerName = text(payload.photographerName, 180);
    if (payload.photographerEmail !== undefined) patch.photographerEmail = text(payload.photographerEmail, 254).toLowerCase();
  }
  if (payload.status !== undefined) {
    const next = assertWorkflowTransition('photographer_task', current.status, payload.status);
    const managerStatuses = new Set(['waiting_for_upload', 'under_review', 'changes_requested', 'am_editing', 'approved', 'completed', 'cancelled', 'archived', 'assigned', 'in_progress']);
    if (!managerStatuses.has(next)) throw accountManagerError('STATUS_MANAGED_BY_PHOTOGRAPHER', 'This status is managed by the photographer upload workflow.', 403);
    patch.status = next;
    if (next === 'completed') patch.completedAt = nowIso();
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported photographer task changes were provided.', 400);
  patch.updatedAt = nowIso();
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: current.id }], patch).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_task.update', resourceType: 'photographer_tasks', resourceId: current.id, previous: photographerTaskDto(current), next: photographerTaskDto(updated), detail: 'Updated photographer task.' });
  return photographerTaskDto(updated);
}

export function listAccountManagerPhotographerTaskMessages(actor, taskId, query = {}) {
  assertOwnedPhotographerTask(actor, taskId);
  const messages = listRows('photographer_task_messages').data
    .filter((message) => String(message.photographerTaskId) === String(taskId) && message.visibility === 'shared_with_photographer')
    .map((message) => {
      const readBy = Array.isArray(message.readBy) ? message.readBy : [];
      if (readBy.map(String).includes(String(actor.id))) return message;
      return updateRows('photographer_task_messages', [{ column: 'id', value: message.id }], { readBy: [...readBy, actor.id] }).data[0] || message;
    })
    .sort((a, b) => String(a.createdAt || a.created_at).localeCompare(String(b.createdAt || b.created_at)))
    .map((message) => ({ id: message.id, photographerTaskId: message.photographerTaskId, senderId: message.senderId, content: message.content, visibility: message.visibility, replyToMessageId: message.replyToMessageId || null, attachments: list(message.attachments), createdAt: message.createdAt || message.created_at, editedAt: message.editedAt || null }));
  return paginate(messages, query);
}

export function createAccountManagerPhotographerTaskMessage(actor, taskId, payload = {}) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const content = text(payload.content || payload.body, 8000);
  if (!content) throw accountManagerError('VALIDATION_FAILED', 'Message content is required.', 400);
  const message = insertRows('photographer_task_messages', {
    photographerTaskId: task.id,
    senderId: actor.id,
    content,
    visibility: 'shared_with_photographer',
    replyToMessageId: payload.replyToMessageId || null,
    attachments: list(payload.attachments).map((item) => ({ id: item.id || null, name: text(item.name, 255), size: Number(item.size || 0) })),
    readBy: [actor.id],
    createdAt: nowIso(),
    editedAt: null
  }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_task.message', resourceType: 'photographer_tasks', resourceId: task.id, next: { messageId: message.id }, detail: 'Added photographer task message.' });
  notifyAccountManagerResource({ userId: task.photographerId, type: 'PHOTOGRAPHER_TASK_MESSAGE', translationKey: 'notifications.photographerTaskMessage', translationParamsJson: { taskNumber: task.taskNumber }, resourceType: 'photographer_task', resourceId: task.id, priority: 'NORMAL', eventKey: `photographer-message:${message.id}` });
  return { id: message.id, photographerTaskId: task.id, senderId: actor.id, content: message.content, visibility: message.visibility, attachments: message.attachments, createdAt: message.createdAt };
}

export async function createAccountManagerPhotographerUpload(actor, payload = {}) {
  const task = payload.photographerTaskId || payload.taskId ? assertOwnedPhotographerTask(actor, payload.photographerTaskId || payload.taskId) : null;
  const event = assertAssignedEvent(actor, payload.eventId || task?.eventId);
  if (task && String(task.eventId) !== String(event.id)) {
    throw accountManagerError('PHOTOGRAPHER_TASK_EVENT_MISMATCH', 'Photographer task does not belong to the selected event.', 400);
  }
  if (task && ['completed', 'cancelled', 'archived'].includes(code(task.status))) {
    throw accountManagerError('PHOTOGRAPHER_TASK_CLOSED', 'A closed photographer task cannot receive a new upload request.', 409);
  }
  const maximumFiles = Number(payload.maximumFiles ?? payload.maxFiles ?? 5000);
  if (!Number.isInteger(maximumFiles) || maximumFiles < 1 || maximumFiles > 5000) throw accountManagerError('VALIDATION_FAILED', 'maxFiles must be between 1 and 5000.', 400);
  const expiresInHours = Number(payload.expiresInHours ?? 14 * 24);
  if (!Number.isFinite(expiresInHours) || expiresInHours < 1 || expiresInHours > 30 * 24) throw accountManagerError('VALIDATION_FAILED', 'expiresInHours must be between 1 and 720.', 400);
  const batchName = text(payload.batchName || task?.title || '', 180);
  const expiresAt = payload.expiresAt || new Date(Date.now() + expiresInHours * 60 * 60 * 1000).toISOString();
  const result = await createPhotographerUploadRequest(event.id, {
    ...payload,
    maximumFiles,
    expiresAt,
    photographerTaskId: task?.id || null,
    photographerId: payload.photographerId || task?.photographerId || null,
    photographerName: payload.photographerName || task?.photographerName || '',
    photographerEmail: payload.photographerEmail || task?.photographerEmail || '',
    notes: payload.notes || task?.instructions || ''
  }, actor);
  const rawRequest = listRows('photographer_upload_requests', { filters: [{ column: 'id', value: result.id }], single: true }).data;
  if (rawRequest) updateRows('photographer_upload_requests', [{ column: 'id', value: rawRequest.id }], { photographer_task_id: task?.id || null, batch_name: batchName });
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_upload.create', resourceType: 'photographer_upload_requests', resourceId: result.id, next: { eventId: event.id, taskId: task?.id || null }, detail: 'Created secure photographer upload request.' });
  return { ...result, batchName };
}

export function listAccountManagerPhotographyUploadCategories() {
  return listEventAreaCategories();
}

export async function createAccountManagerPhotographyEventUpload(actor, payload = {}) {
  const result = await createStudioEventUpload(payload, actor, {
    assertEventAccess: (currentActor, eventId) => assertAssignedEvent(currentActor, eventId)
  });
  recordAccountManagerAction({
    actor,
    action: 'account_manager.photography.event_upload.initialize',
    resourceType: 'studio_upload_batches',
    resourceId: result.batch.id,
    next: { eventId: result.batch.eventId, totalFiles: result.batch.totalFiles },
    detail: 'Initialized a categorized event media upload.'
  });
  return result;
}

export async function uploadAccountManagerPhotographyEventFileChunk(actor, batchId, mediaId, payload = {}) {
  return uploadStudioEventFileChunk(batchId, mediaId, payload, actor, {
    assertEventAccess: (currentActor, eventId) => assertAssignedEvent(currentActor, eventId),
    isManager: isAccountManagerSupervisor
  });
}

function assertOwnedUploadRequest(actor, requestId) {
  const request = listRows('photographer_upload_requests', { filters: [{ column: 'id', value: requestId }], single: true }).data;
  if (!request) throw accountManagerError('PHOTOGRAPHER_UPLOAD_NOT_FOUND', 'Photographer upload not found.', 404);
  assertAssignedEvent(actor, request.event_id);
  if (!isAccountManagerSupervisor(actor) && String(request.created_by) !== String(actor.id)) throw accountManagerError('PHOTOGRAPHER_UPLOAD_NOT_FOUND', 'Photographer upload not found.', 404);
  return request;
}

export function getAccountManagerPhotographerUpload(actor, requestId) {
  const request = assertOwnedUploadRequest(actor, requestId);
  const progress = getUploadRequestProgress(requestId);
  return {
    ...getPhotographerUploadRequest(requestId),
    batchName: request.batch_name || '',
    photographerTaskId: request.photographer_task_id || null,
    totalFiles: progress.expectedFiles || 0,
    completedFiles: progress.completedFiles || 0,
    failedFiles: progress.failedFiles || 0,
    duplicateFiles: progress.duplicateFiles || 0,
    progress
  };
}

export async function retryAccountManagerPhotographerUpload(actor, requestId) {
  assertOwnedUploadRequest(actor, requestId);
  const result = await retryPhotographerUploadRequest(requestId, actor);
  recordAccountManagerAction({ actor, action: 'account_manager.photographer_upload.retry', resourceType: 'photographer_upload_requests', resourceId: requestId, next: { supersededAttempts: result.supersededAttempts, supersededFailedAttempts: result.supersededFailedAttempts, supersededAbandonedAttempts: result.supersededAbandonedAttempts }, detail: 'Rotated the secure upload link and superseded failed or abandoned attempts without changing completed originals.' });
  return result;
}

export async function regenerateAccountManagerPhotographerTaskLink(actor, taskId) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const current = latestUploadRequest(task.id);
  if (current) updateRows('photographer_upload_requests', [{ column: 'id', value: current.id }], { status: 'revoked', revoked_at: nowIso() });
  const link = await createSecureTaskLink(actor, task, {});
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'waiting_for_upload', updatedAt: nowIso() }).data[0] || task;
  recordAccountManagerAction({ actor, action: 'PHOTOGRAPHER_LINK_REGENERATED', resourceType: 'photographer_tasks', resourceId: task.id, next: { uploadRequestId: link.id, expiresAt: link.expiresAt }, detail: 'Regenerated secure photographer link.' });
  const dto = photographerTaskDto(updated);
  return {
    ...dto,
    currentLink: {
      ...(dto.currentLink || {}),
      id: link.id,
      linkStatus: 'ACTIVE',
      expiresAt: link.expiresAt,
      uploadUrl: link.uploadUrl,
      publicUrl: link.publicUrl
    },
    linkOneTimeOnly: true
  };
}

export function disableAccountManagerPhotographerTaskLink(actor, taskId) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const current = latestUploadRequest(task.id);
  if (current) updateRows('photographer_upload_requests', [{ column: 'id', value: current.id }], { status: 'revoked', revoked_at: nowIso() });
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'revoked', updatedAt: nowIso() }).data[0] || task;
  recordAccountManagerAction({ actor, action: 'PHOTOGRAPHER_LINK_DISABLED', resourceType: 'photographer_tasks', resourceId: task.id, detail: 'Disabled secure photographer link.' });
  return photographerTaskDto(updated);
}

export function extendAccountManagerPhotographerTaskLink(actor, taskId, payload = {}) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const current = latestUploadRequest(task.id);
  if (!current) throw accountManagerError('UPLOAD_REQUEST_NOT_FOUND', 'This task has no upload link to extend.', 409);
  const result = extendPhotographerUploadRequest(current.id, payload, actor, { authorized: true });
  updateRows('photographer_tasks', [{ column: 'id', value: task.id }], {
    linkExpirationDate: result.expiresAt,
    status: task.status === 'expired' || task.status === 'revoked' ? 'waiting_for_upload' : task.status,
    updatedAt: nowIso()
  });
  recordAccountManagerAction({ actor, action: 'PHOTOGRAPHER_LINK_EXTENDED', resourceType: 'photographer_tasks', resourceId: task.id, next: { uploadRequestId: current.id, expiresAt: result.expiresAt }, detail: 'Extended secure photographer link expiry.' });
  return photographerTaskDto(task);
}

function latestDeliveryVersion(task) {
  const deliveries = deliveriesForTask(task.id);
  return Number(deliveries.at(-1)?.version || task.currentDeliveryVersion || 0);
}

export function getAccountManagerPhotographyUploadActivity(actor, query = {}) {
  let tasks = accessiblePhotographerTasks(actor);
  if (query.taskStatus) tasks = tasks.filter((task) => String(task.status) === code(query.taskStatus));
  const taskIds = new Set(tasks.map((task) => String(task.id)));
  let files = listRows('media_files').data.filter((file) => {
    const task = tasks.find((candidate) => mediaForTask(candidate.id, { includeDeleted: true }).some((media) => String(media.id) === String(file.id)));
    if (!task || !taskIds.has(String(task.id))) return false;
    file.__task = task;
    return true;
  });
  if (query.uploadStatus) files = files.filter((file) => String(file.upload_status) === String(query.uploadStatus).toLowerCase());
  if (query.category) files = files.filter((file) => String(file.category_key) === String(query.category));
  if (query.search) {
    const needle = String(query.search).toLowerCase();
    files = files.filter((file) => [file.original_filename, file.stored_filename, file.__task?.title].some((value) => String(value || '').toLowerCase().includes(needle)));
  }
  const photographerRows = files.map((file) => {
    const task = file.__task;
    const event = listRows('events', { filters: [{ column: 'id', value: task.eventId }], single: true }).data;
    const client = listRows('clients', { filters: [{ column: 'id', value: task.clientId || event?.clientId }], single: true }).data;
    return {
      ...mediaDto(file),
      taskId: task.id,
      taskTitle: task.title,
      clientId: client?.id || '',
      clientName: client?.name || '',
      eventId: event?.id || '',
      eventName: event?.name || event?.eventName || '',
      photographerName: task.photographerName || '',
      taskStatus: task.status
    };
  });

  const accessibleEventIds = assignedEventIdSet(actor);
  const accountManagerUploaderIds = new Set(listRows('users').data
    .filter((user) => ['account_manager', 'account_manager_admin', 'super_admin'].includes(String(user.role)))
    .map((user) => String(user.id)));
  let directFiles = listRows('studio_media_assets').data.filter((file) => (
    accessibleEventIds.has(String(file.eventId))
    && accountManagerUploaderIds.has(String(file.createdBy))
    && (isAccountManagerSupervisor(actor) || String(file.createdBy) === String(actor.id))
  ));
  if (query.taskStatus) directFiles = [];
  if (query.uploadStatus) directFiles = directFiles.filter((file) => String(file.uploadStatus) === code(query.uploadStatus));
  if (query.category) directFiles = directFiles.filter((file) => [file.categoryId, file.categoryName].map(String).includes(String(query.category)));
  if (query.search) {
    const needle = String(query.search).toLowerCase();
    directFiles = directFiles.filter((file) => {
      const event = listRows('events', { filters: [{ column: 'id', value: file.eventId }], single: true }).data;
      const client = listRows('clients', { filters: [{ column: 'id', value: file.clientId || event?.clientId }], single: true }).data;
      return [file.originalFileName, file.generatedFileName, file.categoryName, event?.name, event?.eventName, client?.name]
        .some((value) => String(value || '').toLowerCase().includes(needle));
    });
  }
  const directRows = directFiles.map((file) => {
    const event = listRows('events', { filters: [{ column: 'id', value: file.eventId }], single: true }).data;
    const client = listRows('clients', { filters: [{ column: 'id', value: file.clientId || event?.clientId }], single: true }).data;
    return {
      id: file.id,
      fileName: file.generatedFileName || file.originalFileName,
      originalFileName: file.originalFileName,
      categoryKey: file.categoryName || 'Event Video',
      categoryId: file.categoryId || '',
      mimeType: file.mimeType,
      fileSize: Number(file.fileSize || 0),
      fileSizeLabel: bytesLabel(file.fileSize),
      uploadedAt: file.updatedAt || file.createdAt,
      syncStatus: file.oneDriveSyncStatus,
      status: file.uploadStatus,
      uploadedByType: 'ACCOUNT_MANAGER',
      clientId: client?.id || '',
      clientName: client?.name || '',
      eventId: event?.id || '',
      eventName: event?.name || event?.eventName || '',
      photographerName: '',
      taskStatus: ''
    };
  });

  const rows = [...photographerRows, ...directRows]
    .sort((a, b) => String(b.uploadedAt || b.createdAt || '').localeCompare(String(a.uploadedAt || a.createdAt || '')));
  return paginate(rows, query);
}

export function assertReviewableTask(actor, taskId) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  assertAssignedEvent(actor, task.eventId);
  const event = listRows('events', { filters: [{ column: 'id', value: task.eventId }], single: true }).data;
  if (event?.mediaClosed) throw accountManagerError('EVENT_MEDIA_CLOSED', 'This event\'s media collection is closed. Studio has already finished the event video.', 409);
  return task;
}

function createOrUpdateDelivery(task, status, actor = null, note = '') {
  const files = mediaForTask(task.id);
  const version = Math.max(1, latestDeliveryVersion(task) || 1);
  const existing = listRows('photography_deliveries').data.find((delivery) => String(delivery.taskId) === String(task.id) && Number(delivery.version) === version);
  const row = {
    taskId: task.id,
    version,
    imageCount: files.length,
    totalSize: files.reduce((sum, file) => sum + Number(file.file_size_bytes || 0), 0),
    status,
    reviewedBy: actor?.id || existing?.reviewedBy || null,
    reviewedAt: actor ? nowIso() : existing?.reviewedAt || null,
    approvedBy: status === 'APPROVED' ? actor?.id : existing?.approvedBy || null,
    approvedAt: status === 'APPROVED' ? nowIso() : existing?.approvedAt || null,
    reviewNote: note || existing?.reviewNote || '',
    createdAt: existing?.createdAt || nowIso()
  };
  return existing
    ? updateRows('photography_deliveries', [{ column: 'id', value: existing.id }], row).data[0]
    : insertRows('photography_deliveries', row).data[0];
}

export function startAccountManagerPhotographyReview(actor, taskId) {
  const task = assertReviewableTask(actor, taskId);
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'under_review', updatedAt: nowIso() }).data[0] || task;
  createOrUpdateDelivery(updated, 'UNDER_REVIEW', actor);
  recordAccountManagerAction({ actor, action: 'DELIVERY_REVIEW_STARTED', resourceType: 'photographer_tasks', resourceId: task.id, detail: 'Started photography delivery review.' });
  return photographerTaskDto(updated);
}

// Best-effort hand-off to Studio: approving a delivery is the primary action
// and must succeed even if the Studio Request creation below fails (e.g. a
// transient validation issue), so failures here are logged, not thrown.
function createVideoProductionStudioRequestForTask(actor, task) {
  if (task.videoStudioRequestId) return task;
  try {
    const deadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const videoRequest = createAccountManagerStudioRequest(actor, {
      eventId: task.eventId,
      title: `Event video — ${task.taskNumber}`,
      requestType: 'video_production',
      instructions: `Photography delivery ${task.taskNumber} was approved. Produce the event video from the approved photos (see the photographer task for source images and categories).`,
      deadline,
      priority: 'normal',
      categories: [{ categoryId: 'photography_delivery', isRequired: true, notes: 'Auto-created from approved photographer task.' }],
      status: 'submitted'
    });
    return updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { videoStudioRequestId: videoRequest.id, updatedAt: nowIso() }).data[0] || task;
  } catch (error) {
    console.error('Failed to auto-create the Studio video-production request for an approved photography delivery.', { taskId: task.id, message: error?.message });
    return task;
  }
}

export function approveAccountManagerPhotographyDelivery(actor, taskId, payload = {}) {
  const task = assertReviewableTask(actor, taskId);
  const approved = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], {
    status: 'approved',
    approvedAt: nowIso(),
    approvedBy: actor.id,
    reviewNote: text(payload.note || payload.reviewNote, 2000),
    updatedAt: nowIso()
  }).data[0] || task;
  createOrUpdateDelivery(approved, 'APPROVED', actor, text(payload.note || payload.reviewNote, 2000));
  const completed = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], {
    status: 'completed',
    completedAt: nowIso(),
    updatedAt: nowIso()
  }).data[0] || approved;
  const withVideoRequest = createVideoProductionStudioRequestForTask(actor, completed);
  recordAccountManagerAction({ actor, action: 'DELIVERY_APPROVED', resourceType: 'photographer_tasks', resourceId: task.id, detail: 'Approved photography delivery.' });
  recordAccountManagerAction({ actor, action: 'PHOTOGRAPHY_TASK_COMPLETED', resourceType: 'photographer_tasks', resourceId: task.id, detail: 'Completed photography task.' });
  return photographerTaskDto(withVideoRequest);
}

export function requestAccountManagerPhotographyChanges(actor, taskId, payload = {}) {
  const task = assertReviewableTask(actor, taskId);
  const version = Math.max(1, latestDeliveryVersion(task) || Number(task.currentDeliveryVersion || 1));
  const change = insertRows('photography_change_requests', {
    taskId: task.id,
    deliveryVersion: version,
    createdBy: actor.id,
    generalMessage: text(payload.generalMessage || payload.message, 4000),
    status: 'OPEN',
    createdAt: nowIso(),
    resolvedAt: null
  }).data[0];
  for (const item of list(payload.items)) {
    insertRows('photography_change_items', {
      changeRequestId: change.id,
      mediaId: item.mediaId || null,
      categoryId: item.categoryId || item.categoryKey || null,
      type: text(item.type || 'OTHER', 80).toUpperCase(),
      message: text(item.message || item.comment, 2000),
      status: 'OPEN',
      createdAt: nowIso()
    });
  }
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'changes_requested', updatedAt: nowIso() }).data[0] || task;
  const request = latestUploadRequest(task.id);
  const submission = request ? listRows('photographer_submissions', { filters: [{ column: 'upload_request_id', value: request.id }], single: true }).data : null;
  if (request) updateRows('photographer_upload_requests', [{ column: 'id', value: request.id }], { status: 'active' });
  if (submission) updateRows('photographer_submissions', [{ column: 'id', value: submission.id }], { submitted_at: null, completed_at: null, upload_status: 'changes_requested' });
  recordAccountManagerAction({ actor, action: 'CHANGE_REQUESTED', resourceType: 'photographer_tasks', resourceId: task.id, next: { changeRequestId: change.id }, detail: 'Requested photography delivery changes.' });
  return photographerTaskDto(updated);
}

export function startAccountManagerPhotographySelfEdit(actor, taskId) {
  const task = assertReviewableTask(actor, taskId);
  const updated = updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'am_editing', updatedAt: nowIso() }).data[0] || task;
  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_EDIT_STARTED', resourceType: 'photographer_tasks', resourceId: task.id, detail: 'Account Manager started editing photography delivery.' });
  return photographerTaskDto(updated);
}

function assertPhotographyGalleryEditable(actor, taskId) {
  const task = assertReviewableTask(actor, taskId);
  if (!['under_review', 'am_editing'].includes(String(task.status || '').toLowerCase())) {
    throw accountManagerError('PHOTOGRAPHY_GALLERY_LOCKED', 'Start the delivery review before editing gallery media.', 409);
  }
  return task;
}

function reviewCategories() {
  const seen = new Set();
  return getPhotographerCategories().filter((category) => {
    const canonical = String(category.canonicalKey || category.key || '').toLowerCase();
    if (!canonical || seen.has(canonical)) return false;
    seen.add(canonical);
    return true;
  });
}

function resolveReviewCategory(value) {
  const candidate = String(value || '').trim().toLowerCase();
  if (!candidate || ['review', 'no detection', 'no detections', 'none', 'unknown'].includes(candidate)) return null;
  return reviewCategories().find((category) => [
    category.key,
    category.canonicalKey,
    category.displayName,
    category.folderName,
    ...(category.synonyms || [])
  ].filter(Boolean).some((name) => String(name).trim().toLowerCase() === candidate)) || null;
}

function reviewStatusFor({ reviewedCategory, finalCategory, processingStatus, aiConfidence }) {
  if (finalCategory) return 'SEARCHABLE';
  if (reviewedCategory) return 'REVIEWED';
  if (String(processingStatus || '').toUpperCase() === 'FAILED') return 'FAILED';
  const confidence = Number(aiConfidence);
  return Number.isFinite(confidence) && confidence >= 85 ? 'NEEDS_REVIEW' : 'NEEDS_REVIEW';
}

function canonicalPart(value, fallback) {
  const compact = String(value || fallback || '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`).join('');
  return compact || fallback;
}

function canonicalExtension(file) {
  const source = String(file.original_filename || file.stored_filename || 'image.jpg');
  const extension = source.match(/(\.[a-z0-9]{1,10})$/i)?.[1];
  return extension ? extension.toUpperCase() : '.JPG';
}

function proposedCanonicalFilename(task, category, file, sequenceNumber) {
  const group = String(category.mediaGroup || (category.canonicalKey === 'people' ? 'general' : 'setup')).toLowerCase() === 'general' ? 'General' : 'Setup';
  const event = listRows('events', { filters: [{ column: 'id', value: task.eventId }], single: true }).data || {};
  const client = listRows('clients', { filters: [{ column: 'id', value: task.clientId || event.clientId }], single: true }).data || {};
  const brand = canonicalPart(client.name, 'Brand');
  const eventName = canonicalPart(event.name || event.eventName || task.title, 'Event');
  const location = canonicalPart(task.location || task.venue || event.location || event.venue, 'Location');
  const eventDate = String(task.eventDate || task.shootDate || event.eventDate || event.startDate || event.date || '').slice(0, 10) || 'Undated';
  return `${brand}_${eventName}_${location}_${eventDate}_${group}_${canonicalPart(category.canonicalKey || category.displayName, 'Other')}_${String(sequenceNumber).padStart(4, '0')}${canonicalExtension(file)}`;
}

function nextCanonicalSequence(taskId, categoryKey, file) {
  const existing = mediaForTask(taskId, { includeDeleted: true })
    .filter((item) => String(item.final_category || item.reviewed_category || '') === String(categoryKey));
  const own = String(file.canonical_filename || '');
  if (own) return Number(own.match(/_(\d{4,})\.[^.]+$/)?.[1]) || existing.length + 1;
  return existing.filter((item) => item.id !== file.id && item.canonical_filename).length + 1;
}

function findTaskMediaOrThrow(task, mediaId) {
  const file = mediaForTask(task.id).find((candidate) => String(candidate.id) === String(mediaId));
  if (!file) throw accountManagerError('MEDIA_NOT_FOUND', 'Media item was not found.', 404);
  return file;
}

// Grid/preview thumbnails only ever redirect to a Microsoft-issued temporary
// thumbnail URL (never our Graph token), so one unavailable OneDrive item
// degrades to a placeholder instead of failing the whole gallery.
export async function getAccountManagerPhotographyMediaThumbnail(actor, taskId, mediaId, size = 'medium', options = {}) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const file = findTaskMediaOrThrow(task, mediaId);
  if (!file.drive_id || !file.drive_item_id) throw accountManagerError('THUMBNAIL_UNAVAILABLE', 'This image has no OneDrive reference yet.', 404);
  const requestedSize = ['small', 'medium', 'large'].includes(String(size)) ? String(size) : 'medium';
  const storageService = options.storageService || new OneDriveStorageService(options);
  let sets;
  try {
    sets = await storageService.getThumbnail(file.drive_id, file.drive_item_id);
  } catch (error) {
    if (options.storageService) throw accountManagerError('THUMBNAIL_UNAVAILABLE', 'OneDrive thumbnail is temporarily unavailable.', 404);
    try {
      sets = await getOneDriveThumbnailSets(file.drive_id, file.drive_item_id);
    } catch (fallbackError) {
      throw accountManagerError('THUMBNAIL_UNAVAILABLE', 'OneDrive thumbnail is temporarily unavailable.', 404);
    }
  }
  const set = Array.isArray(sets) ? sets[0] : null;
  const url = set?.[requestedSize]?.url || set?.medium?.url || set?.large?.url || set?.small?.url;
  if (!url) throw accountManagerError('THUMBNAIL_UNAVAILABLE', 'No thumbnail is available for this image yet.', 404);
  return { url };
}

export async function getAccountManagerPhotographyMediaPreview(actor, taskId, mediaId, options = {}) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const file = findTaskMediaOrThrow(task, mediaId);
  if (!file.drive_id || !file.drive_item_id) throw accountManagerError('PREVIEW_UNAVAILABLE', 'This image has no OneDrive reference yet.', 404);
  const storageService = options.storageService || new OneDriveStorageService(options);
  let url;
  try {
    url = await storageService.getPreview(file.drive_id, file.drive_item_id);
  } catch (error) {
    if (options.storageService) throw accountManagerError('PREVIEW_UNAVAILABLE', 'The image preview is temporarily unavailable.', 404);
    try {
      url = await getOneDrivePreviewReference(file.drive_id, file.drive_item_id);
    } catch (fallbackError) {
      throw accountManagerError('PREVIEW_UNAVAILABLE', 'The image preview is temporarily unavailable.', 404);
    }
  }
  if (!url) throw accountManagerError('PREVIEW_UNAVAILABLE', 'No preview is available for this image yet.', 404);
  return { url };
}

const DEFAULT_MEDIA_PAGE_SIZE = 50;
const MAX_MEDIA_PAGE_SIZE = 100;

function confidenceBucket(value) {
  const confidence = Number(value);
  if (!Number.isFinite(confidence)) return 'low';
  if (confidence >= 85) return 'high';
  if (confidence >= 60) return 'medium';
  return 'low';
}

function mediaMatchesFilters(item, filters) {
  if (filters.status && String(item.reviewStatus || '').toUpperCase() !== filters.status) return false;
  if (filters.category) {
    const category = String(item.finalCategory || item.reviewedCategory || '').toLowerCase();
    if (category !== filters.category) return false;
  }
  if (filters.aiCategory && String(item.aiCategory || item.aiSuggestedCategory || '').toLowerCase() !== filters.aiCategory) return false;
  if (filters.confidence && confidenceBucket(item.aiConfidence) !== filters.confidence) return false;
  if (filters.search) {
    const haystack = `${item.originalFileName || ''} ${item.fileName || ''}`.toLowerCase();
    if (!haystack.includes(filters.search)) return false;
  }
  return true;
}

// Slices/filters the in-memory task media list server-side so the client
// never has to download (and then JS-filter) thousands of rows for a large
// event. AI enrichment only runs against the returned page, not the whole task.
export async function listAccountManagerPhotographyTaskMedia(actor, taskId, query = {}) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(MAX_MEDIA_PAGE_SIZE, Math.max(1, Number(query.limit) || DEFAULT_MEDIA_PAGE_SIZE));
  const filters = {
    status: text(query.status, 40).toUpperCase() || '',
    category: text(query.category, 120).toLowerCase() || '',
    aiCategory: text(query.aiCategory, 120).toLowerCase() || '',
    confidence: ['high', 'medium', 'low'].includes(String(query.confidence).toLowerCase()) ? String(query.confidence).toLowerCase() : '',
    search: text(query.search, 180).toLowerCase() || ''
  };
  const allMedia = mediaForTask(task.id).map(mediaDto).filter((item) => mediaMatchesFilters(item, filters));
  const total = allMedia.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const pageItems = allMedia.slice((page - 1) * limit, page * limit);
  const enriched = await enrichMediaWithDetections(task.id, pageItems);
  return { items: enriched, pagination: { page, limit, total, totalPages } };
}

// Cheap aggregate counts over the already-in-memory task media list, so the
// review header can render without ever fetching every media row.
export function getAccountManagerPhotographyTaskMediaSummary(actor, taskId) {
  const task = assertOwnedPhotographerTask(actor, taskId);
  const media = mediaForTask(task.id).map(mediaDto);
  const isApproved = (item) => ['APPROVED', 'SEARCHABLE'].includes(String(item.reviewStatus || '').toUpperCase());
  return {
    total: media.length,
    approved: media.filter(isApproved).length,
    needsReview: media.filter((item) => String(item.reviewStatus || '').toUpperCase() === 'NEEDS_REVIEW').length,
    missingCategory: media.filter((item) => !item.finalCategory && !item.reviewedCategory).length,
    organized: media.filter((item) => String(item.reviewStatus || '').toUpperCase() === 'SEARCHABLE').length
  };
}

// This is a review-only operation.  Physical OneDrive moves are deliberately
// deferred to approveAndOrganizeAccountManagerPhotographyMedia().
export async function changeAccountManagerPhotographyMediaCategory(actor, taskId, payload = {}, _options = {}) {
  const task = assertPhotographyGalleryEditable(actor, taskId);
  const categoryKey = text(payload.categoryKey || payload.toCategory || payload.categoryId, 120);
  const category = resolveReviewCategory(categoryKey);
  if (!category) throw accountManagerError('CATEGORY_NOT_FOUND', 'Select a valid final media category (not Review or No Detections).', 404);
  const mediaIds = list(payload.mediaIds || (payload.mediaId ? [payload.mediaId] : []));
  if (!mediaIds.length) throw accountManagerError('VALIDATION_FAILED', 'Select at least one image.', 400);
  const availableMedia = mediaForTask(task.id);
  const selectedFiles = mediaIds.map((mediaId) => availableMedia.find((candidate) => String(candidate.id) === String(mediaId)));
  if (selectedFiles.some((file) => !file)) throw accountManagerError('MEDIA_NOT_FOUND', 'One or more selected media items are unavailable.', 404);
  const updatedMedia = [];
  for (const file of selectedFiles) {
    const aiCategory = text(payload.aiCategoryByMediaId?.[file.id] || payload.aiCategory || file.ai_category, 120) || null;
    const aiConfidence = payload.aiConfidenceByMediaId?.[file.id] ?? payload.aiConfidence ?? file.ai_confidence ?? null;
    const patch = {
      ai_category: aiCategory,
      ai_confidence: aiConfidence === null || aiConfidence === '' ? null : Number(aiConfidence),
      reviewed_category: category.canonicalKey || category.key,
      media_group: category.mediaGroup || 'setup',
      review_status: 'REVIEWED',
      reviewed_by: actor.id,
      reviewed_at: nowIso(),
      organization_error: '',
      updated_at: nowIso()
    };
    const updated = updateRows('media_files', [{ column: 'id', value: file.id }], patch).data[0];
    await updateOneDriveMediaReview({ driveId: file.drive_id, itemId: file.drive_item_id, aiCategory, aiConfidence, reviewedCategory: category.canonicalKey || category.key, reviewStatus: 'REVIEWED', reviewedBy: actor.id });
    updatedMedia.push(mediaDto(updated));
  }
  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_REVIEWED', resourceType: 'photographer_tasks', resourceId: task.id, next: { mediaIds, categoryKey: category.canonicalKey || category.key }, detail: `Reviewed ${mediaIds.length} photography image(s); files remain in staging until approval.` });
  return { task: photographerTaskDto(task), media: updatedMedia };
}

export function approveAccountManagerPhotographyMedia(actor, taskId, payload = {}) {
  const task = assertPhotographyGalleryEditable(actor, taskId);
  const mediaIds = list(payload.mediaIds || (payload.mediaId ? [payload.mediaId] : []));
  if (!mediaIds.length) throw accountManagerError('VALIDATION_FAILED', 'Select at least one image.', 400);
  const files = mediaForTask(task.id);
  const selected = mediaIds.map((id) => files.find((file) => String(file.id) === String(id)));
  if (selected.some((file) => !file)) throw accountManagerError('MEDIA_NOT_FOUND', 'One or more selected media items are unavailable.', 404);
  const updated = selected.map((file) => {
    const category = resolveReviewCategory(file.reviewed_category || payload.categoryByMediaId?.[file.id]);
    if (!category) throw accountManagerError('CATEGORY_REVIEW_REQUIRED', 'Assign a valid category before approval. “No Detections” is not a category.', 409);
    const approved = updateRows('media_files', [{ column: 'id', value: file.id }], {
      reviewed_category: category.canonicalKey || category.key,
      media_group: category.mediaGroup || 'setup',
      review_status: 'APPROVED',
      approved_by: actor.id,
      approved_at: nowIso(),
      updated_at: nowIso()
    }).data[0];
    // Fire only after the local review record has been committed; embeddings
    // are untouched because changing metadata does not change image content.
    // Non-blocking by design (approval isn't gated on OneDrive custom-property
    // metadata), but a failure here must stay observable instead of vanishing.
    updateOneDriveMediaReview({ driveId: file.drive_id, itemId: file.drive_item_id, reviewedCategory: category.canonicalKey || category.key, reviewStatus: 'APPROVED', approvedBy: actor.id, approvedAt: approved.approved_at })
      .catch((error) => {
        writeStorageAuditLog({
          actorType: 'system',
          action: 'graph.media_review_metadata_sync_failed',
          eventId: task.event_id,
          mediaFileId: file.id,
          driveItemId: file.drive_item_id,
          status: 'error',
          metadata: { code: error?.code, message: error?.message }
        });
      });
    return approved;
  });
  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_APPROVED', resourceType: 'photographer_tasks', resourceId: task.id, next: { mediaIds }, detail: `Approved ${updated.length} photography image(s) for final organization.` });
  return { task: photographerTaskDto(task), media: updated.map(mediaDto) };
}

// Shared by the synchronous AM-owner route and the async admin organize job
// (photographerOrganization.service.js) so unresolved-review/no-candidate
// gating only exists once.
export function assertOrganizableTaskStatus(task) {
  if (!['under_review', 'am_editing', 'organizing', 'completed', 'completed_with_errors'].includes(String(task.status || '').toLowerCase())) {
    throw accountManagerError('PHOTOGRAPHY_GALLERY_LOCKED', 'Start the delivery review before organizing gallery media.', 409);
  }
}

export function resolveOrganizationCandidates(task, payload = {}, actor = null) {
  const approvedOnly = payload.approvedOnly === true;
  const categoryByMediaId = payload.categoryByMediaId && typeof payload.categoryByMediaId === 'object'
    ? payload.categoryByMediaId
    : {};
  const sourceFiles = mediaForTask(task.id);
  const categoryForFile = (file) => resolveReviewCategory(
    categoryByMediaId[String(file.id)] || file.reviewed_category || file.final_category
  );
  const unresolved = sourceFiles.filter((file) => (
    String(file.review_status || '').toUpperCase() !== 'SEARCHABLE' && !categoryForFile(file)
  ));
  if (unresolved.length && !approvedOnly) {
    throw accountManagerError('UNRESOLVED_MEDIA_REVIEW', `${unresolved.length} image(s) still need review. Choose “Approve reviewed images only” or review every image.`, 409);
  }
  // The review page keeps folder choices in local state. Persist those choices
  // only when the manager finishes the whole review, immediately before the
  // OneDrive organization job begins. This prevents a network round trip for
  // every category dropdown and keeps unfinished media in staging.
  const files = sourceFiles.map((file) => {
    const category = categoryForFile(file);
    if (!category || String(file.review_status || '').toUpperCase() === 'SEARCHABLE') return file;
    return updateRows('media_files', [{ column: 'id', value: file.id }], {
      reviewed_category: category.canonicalKey || category.key,
      media_group: category.mediaGroup || 'setup',
      review_status: 'APPROVED',
      reviewed_by: file.reviewed_by || actor?.id || null,
      reviewed_at: file.reviewed_at || nowIso(),
      approved_by: file.approved_by || actor?.id || null,
      approved_at: file.approved_at || nowIso(),
      organization_error: '',
      updated_at: nowIso()
    }).data[0];
  });
  const selectedIds = new Set(list(payload.mediaIds).map(String));
  const candidates = files.filter((file) => (
    ['APPROVED', 'SEARCHABLE', 'ORGANIZATION_FAILED'].includes(String(file.review_status || '').toUpperCase())
    && (!selectedIds.size || selectedIds.has(String(file.id)))
  ));
  if (!candidates.length) throw accountManagerError('NO_APPROVED_MEDIA', 'No approved media is ready to organize.', 409);
  return candidates;
}

// The single implementation of the safety-critical move loop: idempotent
// (skips items already SEARCHABLE with a canonical filename/path), per-file
// try/catch so one Graph failure never aborts the batch, and ORGANIZED is
// only ever written after storageService.moveItem() resolves. Both the
// synchronous route below and the async worker (photographerOrganization.service.js)
// call this exact function — there is no second copy of this logic.
export async function runPhotographerTaskOrganizationCore(task, candidates, options = {}) {
  const storageService = options.storageService || new OneDriveStorageService(options);
  const inspection = await storageService.ensureRootFolder();
  const driveId = inspection.drive?.id;
  const rootItemId = inspection.targetRoot?.id;
  if (!driveId || !rootItemId) throw accountManagerError('ONEDRIVE_UNAVAILABLE', 'OneDrive storage root is unavailable.', 502);
  const event = listRows('events', { filters: [{ column: 'id', value: task.eventId }], single: true }).data || {};
  const client = listRows('clients', { filters: [{ column: 'id', value: task.clientId || event.clientId }], single: true }).data || {};
  const year = String(task.eventDate || task.shootDate || event.eventDate || event.startDate || event.date || new Date().toISOString()).slice(0, 4);
  const eventFolder = `${canonicalPart(event.name || event.eventName || task.title, 'Event')}_${String(task.eventDate || task.shootDate || event.eventDate || event.startDate || event.date || '').slice(0, 10) || 'Undated'}_${canonicalPart(task.location || task.venue || event.location || event.venue, 'Location')}`;
  const result = { total: candidates.length, organized: 0, failed: 0, skipped: 0, failures: [], finalPath: `Clients/${canonicalPart(client.name, 'Client')}/Events/${year}/${eventFolder}` };
  const reportProgress = async () => {
    if (!options.onProgress) return;
    await options.onProgress({ total: result.total, processed: result.organized + result.failed + result.skipped, succeeded: result.organized, failed: result.failed });
  };

  for (const file of candidates) {
    if (String(file.review_status || '').toUpperCase() === 'SEARCHABLE' && file.canonical_filename && file.onedrive_path) { result.skipped += 1; await reportProgress(); continue; }
    const category = resolveReviewCategory(file.reviewed_category || file.final_category);
    if (!category || !file.drive_id || !file.drive_item_id) {
      const reason = !category ? 'A final category is required before organization.' : 'The staged OneDrive item is unavailable.';
      updateRows('media_files', [{ column: 'id', value: file.id }], { review_status: 'ORGANIZATION_FAILED', organization_error: reason, updated_at: nowIso() });
      result.failed += 1; result.failures.push({ mediaId: file.id, reason }); await reportProgress(); continue;
    }
    try {
      const groupFolder = String(category.mediaGroup || 'setup').toLowerCase() === 'general' ? 'General' : 'Setup';
      const folderSegments = ['Clients', canonicalPart(client.name, 'Client'), 'Events', year, eventFolder, '02_Post_Event', 'Photos', groupFolder, category.folderName || canonicalPart(category.displayName, 'Other')];
      const folders = await storageService.ensureFolderPath(driveId, rootItemId, folderSegments);
      const destination = folders.at(-1);
      const canonicalFilename = file.canonical_filename || proposedCanonicalFilename(task, category, file, nextCanonicalSequence(task.id, category.canonicalKey || category.key, file));
      updateRows('media_files', [{ column: 'id', value: file.id }], { canonical_filename: canonicalFilename, review_status: 'ORGANIZING', updated_at: nowIso() });
      const moved = await storageService.moveItem(file.drive_id, file.drive_item_id, destination.id, canonicalFilename);
      const finalPath = `${result.finalPath}/02_Post_Event/Photos/${groupFolder}/${category.folderName || canonicalPart(category.displayName, 'Other')}/${canonicalFilename}`;
      const updated = updateRows('media_files', [{ column: 'id', value: file.id }], {
        final_category: category.canonicalKey || category.key,
        media_group: category.mediaGroup || 'setup',
        review_status: 'SEARCHABLE', processing_status: 'SEARCHABLE',
        canonical_filename: canonicalFilename, onedrive_path: finalPath,
        parent_drive_item_id: moved.parentReference?.id || destination.id,
        drive_item_id: moved.id || file.drive_item_id, web_url: moved.webUrl || file.web_url,
        sync_status: 'synced', organization_error: '', updated_at: nowIso()
      }).data[0];
      await updateOneDriveMediaWorkflowLocation({ driveId: file.drive_id, itemId: updated.drive_item_id || file.drive_item_id, categoryKey: category.canonicalKey || category.key, parentDriveItemId: updated.parent_drive_item_id });
      await updateOneDriveMediaReview({ driveId: file.drive_id, itemId: updated.drive_item_id || file.drive_item_id, finalCategory: category.canonicalKey || category.key, reviewedCategory: category.canonicalKey || category.key, reviewStatus: 'SEARCHABLE', canonicalFilename, onedrivePath: finalPath });
      result.organized += 1;
    } catch (error) {
      const reason = text(error?.message || error, 1000);
      updateRows('media_files', [{ column: 'id', value: file.id }], { review_status: 'ORGANIZATION_FAILED', processing_status: 'FAILED', organization_error: reason, updated_at: nowIso() });
      result.failed += 1; result.failures.push({ mediaId: file.id, reason });
    }
    await reportProgress();
  }
  return result;
}

export async function approveAndOrganizeAccountManagerPhotographyMedia(actor, taskId, payload = {}, options = {}) {
  // A retry after a network timeout or partial failure must be safe. Unlike
  // category editing, the organizer also accepts its own terminal states and
  // skips already-searchable items rather than allocating a second filename.
  const task = assertReviewableTask(actor, taskId);
  assertOrganizableTaskStatus(task);
  const candidates = resolveOrganizationCandidates(task, payload, actor);
  updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: 'organizing', updatedAt: nowIso() });
  const result = await runPhotographerTaskOrganizationCore(task, candidates, options);
  const finalStatus = result.failed ? 'completed_with_errors' : 'completed';
  updateRows('photographer_tasks', [{ column: 'id', value: task.id }], { status: finalStatus, completedAt: result.failed ? null : nowIso(), updatedAt: nowIso() });
  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_ORGANIZED', resourceType: 'photographer_tasks', resourceId: task.id, next: result, detail: `Organized ${result.organized} of ${result.total} approved photography image(s).` });
  return { ...result, task: await getAccountManagerPhotographerTaskWithAi(actor, task.id) };
}

// Re-runs YOLO detection for selected media_files rows. Pending storage events
// are ingested first so this explicit action does not depend on a separately
// running media worker; incomplete ingestion or detection is reported as an
// error instead of a false-success response.
export async function redetectAccountManagerPhotographyMedia(actor, taskId, payload = {}, options = {}) {
  const task = assertPhotographyGalleryEditable(actor, taskId);
  const mediaIds = list(payload.mediaIds || (payload.mediaId ? [payload.mediaId] : []));
  if (!mediaIds.length) throw accountManagerError('VALIDATION_FAILED', 'Select at least one image.', 400);
  const requestedIds = new Set(mediaIds.map(String));
  const files = mediaForTask(task.id).filter((candidate) => requestedIds.has(String(candidate.id)));
  if (files.length !== requestedIds.size) throw accountManagerError('MEDIA_NOT_FOUND', 'One or more selected media items are unavailable.', 404);
  if (files.some((file) => String(file.upload_status || '').toLowerCase() !== 'completed' || !file.drive_id || !file.drive_item_id)) {
    throw accountManagerError('MEDIA_NOT_READY', 'One or more selected images have not finished uploading to media storage.', 409);
  }

  const ingestUploads = options.ingestCompletedPhotographerUploads || ingestCompletedPhotographerUploads;
  const findMedia = options.findActiveMediaByOneDriveLocation || findActiveMediaByOneDriveLocation;
  const runDetection = options.runYoloForMedia || runYoloForMedia;
  const loadTaskWithAi = options.getAccountManagerPhotographerTaskWithAi || getAccountManagerPhotographerTaskWithAi;
  const ingestion = await ingestUploads({
    taskId: task.id,
    mediaIds,
    limit: mediaIds.length,
  });
  if (ingestion.failed) {
    throw accountManagerError('MEDIA_INGESTION_FAILED', 'Selected images could not be prepared for AI detection. Try again after media storage is available.', 502);
  }

  const mediaRows = [];
  const skipped = [];
  for (const file of files) {
    const row = await findMedia(file.drive_id, file.drive_item_id);
    if (row) {
      if (!mediaRows.some((candidate) => String(candidate.id) === String(row.id))) mediaRows.push(row);
    } else {
      skipped.push(file.id);
    }
  }

  if (skipped.length) {
    throw accountManagerError('MEDIA_PROCESSING_PENDING', 'Selected images are still awaiting media ingestion. Try again shortly.', 409);
  }

  const result = await runDetection(mediaRows);
  if (Number(result.failed || 0) > 0 || Number(result.completed || 0) + Number(result.review || 0) < mediaRows.length) {
    const detail = Array.isArray(result.errors) && result.errors.length ? ` ${String(result.errors[0]).slice(0, 300)}` : '';
    throw accountManagerError('AI_DETECTION_FAILED', `AI detection could not finish for every selected image.${detail}`, 502);
  }

  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_REDETECTED', resourceType: 'photographer_tasks', resourceId: task.id, next: { mediaIds, ...result, skipped, ingestion }, detail: `Re-ran AI detection on ${mediaRows.length} photography image(s).` });

  const dto = await loadTaskWithAi(actor, taskId);
  return { ...dto, redetect: { ...result, skipped, ingestion } };
}

export async function removeAccountManagerPhotographyMedia(actor, taskId, payload = {}) {
  const task = assertPhotographyGalleryEditable(actor, taskId);
  const mediaIds = list(payload.mediaIds || (payload.mediaId ? [payload.mediaId] : []));
  if (!mediaIds.length) throw accountManagerError('VALIDATION_FAILED', 'Select at least one image.', 400);
  const availableMedia = mediaForTask(task.id);
  const selectedFiles = mediaIds.map((mediaId) => availableMedia.find((candidate) => String(candidate.id) === String(mediaId)));
  if (selectedFiles.some((file) => !file)) throw accountManagerError('MEDIA_NOT_FOUND', 'One or more selected media items are unavailable.', 404);
  const updatedMedia = [];
  for (const file of selectedFiles) {
    updatedMedia.push(mediaDto(updateRows('media_files', [{ column: 'id', value: file.id }], {
      upload_status: 'deleted',
      sync_status: 'deleted',
      deleted_by: actor.id,
      deleted_at: nowIso(),
      deletion_reason: text(payload.reason || payload.deletionReason, 1000)
    }).data[0]));
    cancelPendingPhotographerMediaIngestion(file.id);
    await markOneDriveMediaWorkflowDeleted({ driveId: file.drive_id, itemId: file.drive_item_id });
  }
  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_REMOVED', resourceType: 'photographer_tasks', resourceId: task.id, next: { mediaIds }, detail: `Removed ${mediaIds.length} photography images from delivery.` });
  return { task: photographerTaskDto(task), media: updatedMedia };
}

export function updateAccountManagerPhotographyMediaMetadata(actor, taskId, mediaId, payload = {}) {
  const task = assertPhotographyGalleryEditable(actor, taskId);
  const file = mediaForTask(task.id).find((candidate) => String(candidate.id) === String(mediaId));
  if (!file) throw accountManagerError('MEDIA_NOT_FOUND', 'Media item not found.', 404);
  const updated = updateRows('media_files', [{ column: 'id', value: file.id }], {
    display_title: text(payload.title || payload.displayTitle, 180),
    description: text(payload.description, 2000),
    notes: text(payload.notes, 2000),
    tags_json: JSON.stringify(list(payload.tags).map((tag) => text(tag, 60)).filter(Boolean)),
    capture_date: payload.captureDate || file.capture_date || '',
    updated_at: nowIso()
  }).data[0];
  recordAccountManagerAction({ actor, action: 'ACCOUNT_MANAGER_MEDIA_METADATA_UPDATED', resourceType: 'photographer_tasks', resourceId: task.id, next: { mediaId }, detail: 'Updated photography media metadata.' });
  return mediaDto(updated);
}

function proposalItems(proposalId) {
  return listRows('proposal_media_items').data
    .filter((item) => String(item.proposalId) === String(proposalId))
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map((item) => {
      const version = listRows('studio_media_versions', { filters: [{ column: 'id', value: item.mediaVersionId }], single: true }).data;
      const asset = version ? listRows('studio_media_assets', { filters: [{ column: 'id', value: version.mediaAssetId }], single: true }).data : null;
      const media = safeMediaVersionDto(version, asset);
      return {
        id: item.id,
        proposalId: item.proposalId,
        mediaVersionId: item.mediaVersionId,
        position: item.position,
        caption: item.caption || '',
        ...(media || {}),
        media
      };
    });
}

function proposalDto(proposal) {
  const client = listRows('clients', { filters: [{ column: 'id', value: proposal.clientId }], single: true }).data;
  const event = listRows('events', { filters: [{ column: 'id', value: proposal.eventId }], single: true }).data;
  return {
    id: proposal.id,
    proposalNumber: proposal.proposalNumber,
    clientId: proposal.clientId,
    eventId: proposal.eventId,
    clientName: client?.name || '',
    eventName: event?.eventName || event?.name || '',
    ownerId: proposal.ownerId,
    name: proposal.name,
    description: proposal.description || '',
    status: proposal.status,
    deadline: proposal.deadline || '',
    items: proposalItems(proposal.id),
    createdAt: proposal.createdAt || proposal.created_at,
    updatedAt: proposal.updatedAt || proposal.updated_at,
    archivedAt: proposal.archivedAt || null
  };
}

function accessibleProposals(actor) {
  return listRows('proposals').data.filter((proposal) => isAccountManagerSupervisor(actor) || String(proposal.ownerId) === String(actor.id));
}

function assertProposalMediaForEvent(actor, mediaVersionId, eventId, clientId) {
  const access = assertAuthorizedMediaVersion(actor, mediaVersionId, { forProposal: true });
  const mediaAsset = listRows('studio_media_assets', { filters: [{ column: 'id', value: access.mediaVersion.mediaAssetId }], single: true }).data;
  const matchesEvent = mediaAsset
    && String(mediaAsset.eventId) === String(eventId)
    && String(access.package.eventId) === String(eventId);
  const matchesClient = (!mediaAsset?.clientId || String(mediaAsset.clientId) === String(clientId))
    && (!access.package.clientId || String(access.package.clientId) === String(clientId));
  if (!matchesEvent || !matchesClient) {
    throw accountManagerError('MEDIA_NOT_AUTHORIZED', 'Proposal media must belong to the proposal event.', 403);
  }
  return access;
}

export function listAccountManagerProposals(actor, query = {}) {
  let items = accessibleProposals(actor);
  if (query.eventId) { assertAssignedEvent(actor, query.eventId); items = items.filter((item) => String(item.eventId) === String(query.eventId)); }
  if (query.status) items = items.filter((item) => item.status === code(query.status));
  return paginate(items.map(proposalDto), query);
}

export function createAccountManagerProposal(actor, payload = {}) {
  const event = assertAssignedEvent(actor, payload.eventId);
  const client = assertAssignedClient(actor, payload.clientId || event.clientId);
  if (String(client.id) !== String(event.clientId)) throw accountManagerError('EVENT_CLIENT_MISMATCH', 'Event does not belong to the selected client.', 400);
  const name = text(payload.name, 180);
  if (!name) throw accountManagerError('VALIDATION_FAILED', 'Proposal name is required.', 400);
  const status = assertWorkflowStatus('proposal', payload.status || workflowInitial('proposal'));
  if (!['draft', 'in_progress'].includes(status)) {
    throw accountManagerError('INVALID_INITIAL_STATUS', 'A new proposal must be draft or in progress.', 400);
  }
  const deadline = date(payload.deadline, 'deadline');
  const authorizedMedia = list(payload.mediaVersionIds).map((mediaVersionId) => (
    assertProposalMediaForEvent(actor, mediaVersionId, event.id, client.id)
  ));
  const timestamp = nowIso();
  const proposal = insertRows('proposals', {
    proposalNumber: sequence('PROP', 'proposals', 'proposalNumber'),
    clientId: client.id,
    eventId: event.id,
    ownerId: actor.id,
    name,
    description: text(payload.description, 5000),
    status,
    deadline,
    createdAt: timestamp,
    updatedAt: timestamp,
    archivedAt: null
  }).data[0];
  if (authorizedMedia.length) {
    insertRows('proposal_media_items', authorizedMedia.map((access, index) => ({
      proposalId: proposal.id,
      mediaVersionId: access.mediaVersion.id,
      position: index + 1,
      caption: '',
      createdAt: timestamp
    })));
  }
  recordAccountManagerAction({ actor, action: 'account_manager.proposal.create', resourceType: 'proposals', resourceId: proposal.id, next: proposalDto(proposal), detail: `Created proposal ${proposal.proposalNumber}.` });
  return proposalDto(proposal);
}

export function getAccountManagerProposal(actor, proposalId) {
  return proposalDto(assertOwnedProposal(actor, proposalId));
}

export function updateAccountManagerProposal(actor, proposalId, payload = {}) {
  const current = assertOwnedProposal(actor, proposalId);
  const patch = {};
  if (!['delivered', 'archived'].includes(current.status)) {
    if (payload.name !== undefined) patch.name = text(payload.name, 180);
    if (payload.description !== undefined) patch.description = text(payload.description, 5000);
    if (payload.deadline !== undefined) patch.deadline = date(payload.deadline, 'deadline');
  }
  if (payload.status !== undefined) {
    patch.status = assertWorkflowTransition('proposal', current.status, payload.status);
    if (patch.status === 'archived') patch.archivedAt = nowIso();
  }
  if (!Object.keys(patch).length) throw accountManagerError('VALIDATION_FAILED', 'No supported proposal changes were provided.', 400);
  patch.updatedAt = nowIso();
  const updated = updateRows('proposals', [{ column: 'id', value: current.id }], patch).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.proposal.update', resourceType: 'proposals', resourceId: current.id, previous: proposalDto(current), next: proposalDto(updated), detail: 'Updated proposal.' });
  return proposalDto(updated);
}

export function addAccountManagerProposalMedia(actor, proposalId, payload = {}) {
  const proposal = assertOwnedProposal(actor, proposalId);
  if (['delivered', 'archived'].includes(proposal.status)) throw accountManagerError('PROPOSAL_LOCKED', 'Delivered or archived proposals cannot be changed.', 409);
  const access = assertProposalMediaForEvent(actor, payload.mediaVersionId, proposal.eventId, proposal.clientId);
  const existing = listRows('proposal_media_items').data.find((item) => String(item.proposalId) === String(proposal.id) && String(item.mediaVersionId) === String(access.mediaVersion.id));
  if (existing) return proposalDto(proposal);
  const position = Number(payload.position) || listRows('proposal_media_items').data.filter((item) => String(item.proposalId) === String(proposal.id)).length + 1;
  const item = insertRows('proposal_media_items', { proposalId: proposal.id, mediaVersionId: access.mediaVersion.id, position, caption: text(payload.caption, 1000), createdAt: nowIso() }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.proposal.media_add', resourceType: 'proposals', resourceId: proposal.id, next: { proposalMediaItemId: item.id, mediaVersionId: item.mediaVersionId }, detail: 'Added authorized media to proposal.' });
  return proposalDto(proposal);
}

function requireTeamPermission(actor, permission) {
  if (actor?.role !== 'super_admin' && !hasPermission(actor?.role, permission)) throw accountManagerError('TEAM_ACCESS_DENIED', 'You do not have permission to manage the Account Manager team.', 403);
}

function safeTeamMember(user) {
  const clientIds = new Set(list(user.assignedClientIds).map(String));
  const eventIds = new Set(list(user.assignedEventIds).map(String));
  for (const assignment of listRows('account_manager_assignments').data.filter((item) => String(item.accountManagerId) === String(user.id) && !item.removedAt)) {
    if (assignment.clientId) clientIds.add(String(assignment.clientId));
    if (assignment.eventId) eventIds.add(String(assignment.eventId));
  }
  const tasks = listRows('tasks').data.filter((task) => String(task.accountManagerId ?? task.assigneeUserId ?? task.assignedTo) === String(user.id));
  const activeTasks = tasks.filter((task) => !['completed', 'approved', 'delivered', 'cancelled', 'archived'].includes(code(task.status))).length;
  const overdueTasks = tasks.filter((task) => task.dueDate && Date.parse(`${task.dueDate}T23:59:59Z`) < Date.now() && !['completed', 'approved', 'delivered', 'cancelled', 'archived'].includes(code(task.status))).length;
  return { id: user.id, name: user.name, email: user.email, initials: user.initials, role: user.role, assignedClients: clientIds.size, activeEvents: eventIds.size, activeTasks, overdueTasks, availability: user.availability || 'available', workload: user.workload || 'normal', availabilityNote: user.availabilityNote || '', lastActivityAt: user.lastActivityAt || null };
}

export function listAccountManagerTeam(actor, query = {}) {
  requireTeamPermission(actor, 'account_manager.team.view');
  const members = listRows('users').data.filter((user) => ['account_manager', 'account_manager_admin'].includes(user.role) && !user.disabled).map(safeTeamMember);
  return paginate(members, query);
}

export function getAccountManagerTeamMember(actor, userId) {
  requireTeamPermission(actor, 'account_manager.team.view');
  const user = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
  if (!user || !['account_manager', 'account_manager_admin'].includes(user.role) || user.disabled) throw accountManagerError('TEAM_MEMBER_NOT_FOUND', 'Team member not found.', 404);
  const member = safeTeamMember(user);
  return {
    ...member,
    clients: listRows('clients').data.filter((client) => String(client.accountManagerUserId) === String(user.id) || list(user.assignedClientIds).map(String).includes(String(client.id))).map(safeClientDto),
    events: listRows('events').data.filter((event) => String(event.accountManagerUserId) === String(user.id) || list(user.assignedEventIds).map(String).includes(String(event.id))).map(safeEventDto)
  };
}

export function updateAccountManagerAvailability(actor, userId, payload = {}) {
  requireTeamPermission(actor, 'account_manager.team.manage');
  const user = listRows('users', { filters: [{ column: 'id', value: Number(userId) }], single: true }).data;
  if (!user || !['account_manager', 'account_manager_admin'].includes(user.role) || user.disabled) throw accountManagerError('TEAM_MEMBER_NOT_FOUND', 'Team member not found.', 404);
  const allowed = new Set(['available', 'busy', 'limited', 'away', 'on_leave', 'unavailable']);
  const availability = code(payload.availability);
  if (!allowed.has(availability)) throw accountManagerError('VALIDATION_FAILED', 'Invalid availability.', 400);
  const updated = updateRows('users', [{ column: 'id', value: user.id }], { availability, workload: code(payload.workload || user.workload || 'normal'), availabilityNote: text(payload.note || payload.availabilityNote, 500), availabilityUpdatedAt: nowIso(), availabilityUpdatedBy: actor.id }).data[0];
  recordAccountManagerAction({ actor, action: 'account_manager.team.availability_update', resourceType: 'users', resourceId: user.id, previous: { availability: user.availability }, next: { availability: updated.availability }, detail: 'Updated Account Manager availability.' });
  return safeTeamMember(updated);
}
