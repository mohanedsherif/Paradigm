import path from 'path';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { assertStudioEventAccess } from './studioPortal.service.js';
import { listEventAreaCategories } from './studioSubmission.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { decryptSensitiveValue, encryptSensitiveValue } from './secureValue.service.js';
import { generateCategoryFolderName, generateEventFolderName, sanitizeFolderSegment } from './folderStructure.service.js';
import { buildFileStorageName } from '../utils/storageNaming.js';
import { writeAuditLog } from './audit.service.js';

const allowedImageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'image/heic', 'image/heif']);
const allowedVideoMimeTypes = new Set(['video/mp4', 'video/quicktime', 'video/webm']);
const maximumFileBytes = 2 * 1024 * 1024 * 1024;
const uploadChunkBytes = 5 * 1024 * 1024;

function createError(message, status = 400, code = 'STUDIO_EVENT_UPLOAD_INVALID') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function nowIso() {
  return new Date().toISOString();
}

function isStudioManager(actor) {
  return ['super_admin', 'studio_admin'].includes(actor?.role);
}

function eventDateForStorage(event) {
  const value = String(event?.eventDate || event?.date || event?.startDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw createError('The selected event needs a valid date before files can be uploaded.');
  }
  return value;
}

function mimeTypeFor(file = {}) {
  const declared = String(file.fileType || file.mimeType || '').toLowerCase();
  if (declared) return declared;
  const extension = path.extname(String(file.fileName || file.name || '')).toLowerCase();
  return ({
    '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
    '.tif': 'image/tiff', '.tiff': 'image/tiff', '.heic': 'image/heic', '.heif': 'image/heif',
    '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm'
  })[extension] || '';
}

function mediaTypeFor(file = {}) {
  const mimeType = mimeTypeFor(file);
  if (allowedImageMimeTypes.has(mimeType)) return 'image';
  if (allowedVideoMimeTypes.has(mimeType)) return 'video';
  throw createError(`File type ${mimeType || 'unknown'} is not allowed. Upload an image or video.`, 400, 'FILE_TYPE_NOT_ALLOWED');
}

function categoryMap() {
  return new Map(listEventAreaCategories().map((category) => [String(category.id), category]));
}

function validateManifest(files = []) {
  if (!Array.isArray(files) || !files.length) throw createError('Choose at least one image or video.');
  if (files.length > 100) throw createError('Upload no more than 100 files in one batch.');
  const categories = categoryMap();
  return files.map((file) => {
    const fileName = String(file.fileName || file.name || '').trim();
    const fileSize = Number(file.fileSize || file.size || 0);
    if (!fileName) throw createError('Every upload needs a file name.');
    if (!Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > maximumFileBytes) {
      throw createError(`${fileName} exceeds the 2 GB per-file limit.`, 400, 'FILE_SIZE_NOT_ALLOWED');
    }
    const mediaType = mediaTypeFor(file);
    const category = mediaType === 'image' ? categories.get(String(file.categoryId || '')) : null;
    if (mediaType === 'image' && !category) throw createError(`Choose an image category for ${fileName}.`);
    if (category?.code === 'OTHER' && !String(file.otherExplanation || '').trim()) {
      throw createError(`Explain the Other category for ${fileName}.`);
    }
    return {
      fileName,
      fileSize,
      mimeType: mimeTypeFor(file),
      mediaType,
      category,
      otherExplanation: String(file.otherExplanation || '').trim()
    };
  });
}

function assertBatchAccess(batch, actor, { assertEventAccess = assertStudioEventAccess, isManager = isStudioManager } = {}) {
  if (!batch) throw createError('Upload batch not found.', 404, 'UPLOAD_BATCH_NOT_FOUND');
  assertEventAccess(actor, batch.eventId);
  if (!isManager(actor) && String(batch.uploadedBy) !== String(actor.id)) {
    throw createError('You cannot continue another employee’s upload.', 403, 'UPLOAD_BATCH_FORBIDDEN');
  }
}

function batchFiles(batchId) {
  return listRows('studio_media_assets').data.filter((item) => String(item.uploadBatchId) === String(batchId));
}

function updateBatchProgress(batchId) {
  const files = batchFiles(batchId);
  const completedFiles = files.filter((file) => file.uploadStatus === 'completed').length;
  const failedFiles = files.filter((file) => file.uploadStatus === 'failed').length;
  const complete = completedFiles === files.length && files.length > 0;
  return updateRows('studio_upload_batches', [{ column: 'id', value: batchId }], {
    completedFiles,
    failedFiles,
    status: complete ? 'completed' : failedFiles ? 'completed_with_errors' : 'uploading',
    oneDriveSyncStatus: complete ? 'synced' : failedFiles ? 'completed_with_errors' : 'uploading',
    completedAt: complete ? nowIso() : null,
    updatedAt: nowIso()
  }).data[0];
}

export async function createStudioEventUpload(payload, actor, { storageService = new OneDriveStorageService(), assertEventAccess = assertStudioEventAccess } = {}) {
  const eventId = String(payload.eventId || '').trim();
  assertEventAccess(actor, eventId);
  const event = listRows('events', { filters: [{ column: 'id', value: eventId }], single: true }).data;
  if (!event) throw createError('Selected event not found.', 404, 'EVENT_NOT_FOUND');

  const idempotencyKey = String(payload.idempotencyKey || '').trim();
  if (!idempotencyKey || idempotencyKey.length > 128) throw createError('A valid upload key is required.');
  const duplicate = listRows('studio_upload_batches').data.find((item) => (
    item.uploadKind === 'direct_event_media'
    && item.idempotencyKey === idempotencyKey
    && String(item.uploadedBy) === String(actor.id)
  ));
  if (duplicate) {
    return {
      batch: duplicate,
      files: batchFiles(duplicate.id).map((file) => {
        const session = listRows('graph_upload_sessions', { filters: [{ column: 'id', value: `studio-event-upload:${file.id}` }], single: true }).data;
        return { id: file.id, fileName: file.originalFileName, chunkSizeBytes: uploadChunkBytes, bytesUploaded: Number(session?.bytes_uploaded || 0), completed: file.uploadStatus === 'completed' };
      })
    };
  }

  const files = validateManifest(payload.files);
  const eventDate = eventDateForStorage(event);
  const eventName = event.eventName || event.name || 'Event';
  const eventLocation = event.location || event.city || event.venue || 'Location';
  const inspection = await storageService.testConnection({ dryRun: false });
  const driveId = inspection.drive.id;
  const baseSegments = [
    'Paradigm-Studio',
    'Events',
    sanitizeFolderSegment(eventName, 'Event'),
    eventDate.slice(0, 4),
    generateEventFolderName({ eventName, eventDate, location: eventLocation })
  ];
  const baseFolders = await storageService.ensureFolderPath(driveId, inspection.rootItem.id, baseSegments);
  const eventFolder = baseFolders.at(-1);
  const destinations = new Map();
  for (const file of files) {
    const folderName = file.mediaType === 'video' ? 'Event Video' : generateCategoryFolderName(file.category);
    if (!destinations.has(folderName)) {
      destinations.set(folderName, await storageService.ensureFolder(driveId, eventFolder.id, folderName));
    }
  }

  const timestamp = nowIso();
  const batch = insertRows('studio_upload_batches', {
    eventId: event.id,
    clientId: event.clientId || null,
    name: String(payload.name || `Event upload ${eventDate}`).trim().slice(0, 160),
    uploadedBy: actor.id,
    assignedTo: actor.id,
    uploadKind: 'direct_event_media',
    idempotencyKey,
    totalFiles: files.length,
    completedFiles: 0,
    failedFiles: 0,
    duplicateFiles: 0,
    status: 'uploading',
    oneDriveSyncStatus: 'uploading',
    thumbnailStatus: 'pending',
    startedAt: timestamp,
    completedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp
  }).data[0];

  const initializedFiles = [];
  try {
    for (const file of files) {
      const destinationName = file.mediaType === 'video' ? 'Event Video' : generateCategoryFolderName(file.category);
      const destination = destinations.get(destinationName);
      const generatedFileName = buildFileStorageName({ originalFilename: path.basename(file.fileName) });
      const oneDrivePath = [...baseSegments, destinationName, generatedFileName].join('/');
      const media = insertRows('studio_media_assets', {
        eventId: event.id,
        clientId: event.clientId || null,
        uploadBatchId: batch.id,
        originalFileName: file.fileName,
        generatedFileName,
        mediaType: file.mediaType,
        mimeType: file.mimeType,
        fileSize: file.fileSize,
        categoryId: file.category?.id || null,
        categoryName: file.category?.name || 'Event Video',
        otherExplanation: file.otherExplanation,
        status: 'uploading',
        processingStatus: 'uploading',
        approvalStatus: 'pending',
        publishingStatus: 'not_published',
        selected: false,
        favorite: false,
        assignedTo: actor.id,
        createdBy: actor.id,
        oneDriveDriveId: driveId,
        oneDriveParentItemId: destination.id,
        oneDrivePath,
        oneDriveSyncStatus: 'uploading',
        uploadStatus: 'uploading',
        createdAt: timestamp,
        updatedAt: timestamp
      }).data[0];
      const session = await storageService.createUploadSession(driveId, destination.id, generatedFileName, { conflictBehavior: 'fail' });
      insertRows('graph_upload_sessions', {
        id: `studio-event-upload:${media.id}`,
        studio_media_asset_id: media.id,
        upload_batch_id: batch.id,
        drive_id: driveId,
        parent_item_id: destination.id,
        file_name: generatedFileName,
        encrypted_upload_url: encryptSensitiveValue(session.uploadUrl),
        expires_at: session.expirationDateTime || '',
        bytes_uploaded: 0,
        total_bytes: file.fileSize,
        status: 'uploading',
        created_at: timestamp,
        updated_at: timestamp
      });
      initializedFiles.push({ id: media.id, fileName: file.fileName, destination: destinationName, chunkSizeBytes: uploadChunkBytes, bytesUploaded: 0, completed: false });
    }
  } catch (error) {
    updateRows('studio_upload_batches', [{ column: 'id', value: batch.id }], {
      status: 'failed', oneDriveSyncStatus: 'failed', failedFiles: files.length - initializedFiles.length, updatedAt: nowIso()
    });
    throw error;
  }

  writeAuditLog({
    actorUserId: actor.id,
    action: 'studio.event_upload.initialize',
    resource: `studio_upload_batches/${batch.id}`,
    detail: `Initialized ${files.length} event media uploads.`,
    metadata: { eventId: event.id, imageCount: files.filter((file) => file.mediaType === 'image').length, videoCount: files.filter((file) => file.mediaType === 'video').length }
  });
  return { batch, files: initializedFiles, eventFolderPath: baseSegments.join('/') };
}

export async function uploadStudioEventFileChunk(batchId, mediaId, payload, actor, { storageService = new OneDriveStorageService(), assertEventAccess = assertStudioEventAccess, isManager = isStudioManager } = {}) {
  const batch = listRows('studio_upload_batches', { filters: [{ column: 'id', value: batchId }], single: true }).data;
  assertBatchAccess(batch, actor, { assertEventAccess, isManager });
  const media = listRows('studio_media_assets', { filters: [{ column: 'id', value: mediaId }], single: true }).data;
  if (!media || String(media.uploadBatchId) !== String(batch.id)) throw createError('Upload file not found.', 404, 'UPLOAD_FILE_NOT_FOUND');
  if (media.uploadStatus === 'completed') return { completed: true, media, batch: updateBatchProgress(batch.id) };
  const session = listRows('graph_upload_sessions', { filters: [{ column: 'id', value: `studio-event-upload:${media.id}` }], single: true }).data;
  if (!session || session.status !== 'uploading') throw createError('The upload session is unavailable or expired.', 409, 'UPLOAD_SESSION_UNAVAILABLE');

  const start = Number(payload.start);
  const total = Number(payload.total);
  const match = String(payload.chunkData || '').match(/^data:application\/octet-stream;base64,(.+)$/s);
  if (!Number.isSafeInteger(start) || start < 0 || total !== Number(media.fileSize) || !match) {
    throw createError('The upload chunk metadata is invalid.', 400, 'UPLOAD_CHUNK_INVALID');
  }
  if (start !== Number(session.bytes_uploaded || 0)) throw createError('The upload chunk is out of sequence.', 409, 'UPLOAD_CHUNK_OUT_OF_SEQUENCE');
  const body = Buffer.from(match[1], 'base64');
  const end = start + body.byteLength - 1;
  if (!body.byteLength || body.byteLength > uploadChunkBytes || end >= total) throw createError('The upload chunk size is invalid.', 400, 'UPLOAD_CHUNK_INVALID');

  try {
    const result = await storageService.uploadChunk(decryptSensitiveValue(session.encrypted_upload_url), body, { start, end, total });
    const bytesUploaded = end + 1;
    if (!result.completed) {
      updateRows('graph_upload_sessions', [{ column: 'id', value: session.id }], {
        bytes_uploaded: bytesUploaded,
        next_expected_ranges: result.nextExpectedRanges || [],
        updated_at: nowIso()
      });
      return { completed: false, bytesUploaded, totalBytes: total, progress: Math.round((bytesUploaded / total) * 100) };
    }
    if (!result.item?.id || bytesUploaded !== total) throw createError('OneDrive did not verify the complete uploaded file.', 502, 'UPLOAD_VERIFICATION_FAILED');

    const timestamp = nowIso();
    const version = insertRows('studio_media_versions', {
      mediaAssetId: media.id,
      versionNumber: 1,
      versionType: 'original',
      parentVersionId: null,
      oneDriveDriveId: session.drive_id,
      oneDriveItemId: result.item.id,
      oneDriveParentItemId: result.item.parentReference?.id || session.parent_item_id,
      oneDrivePath: media.oneDrivePath,
      fileName: media.generatedFileName,
      fileSize: media.fileSize,
      changeDescription: 'Direct Studio event upload',
      createdBy: actor.id,
      createdAt: timestamp,
      isCurrent: true,
      isFinal: false,
      approvalStatus: 'pending',
      publishedStatus: 'not_published'
    }).data[0];
    const updatedMedia = updateRows('studio_media_assets', [{ column: 'id', value: media.id }], {
      originalVersionId: version.id,
      currentVersionId: version.id,
      oneDriveItemId: result.item.id,
      oneDriveParentItemId: result.item.parentReference?.id || session.parent_item_id,
      status: 'active',
      processingStatus: 'uploaded',
      oneDriveSyncStatus: 'synced',
      uploadStatus: 'completed',
      updatedAt: timestamp
    }).data[0];
    updateRows('graph_upload_sessions', [{ column: 'id', value: session.id }], {
      encrypted_upload_url: '', bytes_uploaded: total, status: 'completed', completed_at: timestamp, updated_at: timestamp
    });
    insertRows('storage_items', {
      provider: 'microsoft_graph',
      driveId: session.drive_id,
      itemId: result.item.id,
      parentItemId: result.item.parentReference?.id || session.parent_item_id,
      originalFileName: media.originalFileName,
      generatedFileName: media.generatedFileName,
      path: media.oneDrivePath,
      webUrl: result.item.webUrl || '',
      mimeType: media.mimeType,
      fileSize: media.fileSize,
      syncStatus: 'synced',
      lastVerifiedAt: timestamp,
      createdAt: timestamp,
      updatedAt: timestamp
    });
    const updatedBatch = updateBatchProgress(batch.id);
    writeAuditLog({
      actorUserId: actor.id,
      action: 'studio.event_upload.file_complete',
      resource: `studio_media_assets/${media.id}`,
      detail: `${media.originalFileName} uploaded to ${media.categoryName}.`,
      metadata: { eventId: media.eventId, batchId: batch.id, mediaType: media.mediaType, categoryId: media.categoryId || null }
    });
    return { completed: true, bytesUploaded: total, totalBytes: total, progress: 100, media: updatedMedia, batch: updatedBatch };
  } catch (error) {
    if (['UPLOAD_SESSION_EXPIRED', 'UPLOAD_SESSION_UNAVAILABLE'].includes(error.code) || error.status === 404) {
      updateRows('graph_upload_sessions', [{ column: 'id', value: session.id }], { status: 'expired', error_code: error.code || 'UPLOAD_SESSION_EXPIRED', updated_at: nowIso() });
      updateRows('studio_media_assets', [{ column: 'id', value: media.id }], { uploadStatus: 'failed', processingStatus: 'upload_failed', oneDriveSyncStatus: 'failed', updatedAt: nowIso() });
      updateBatchProgress(batch.id);
    }
    throw error;
  }
}
