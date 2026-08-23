import crypto from 'crypto';
import { insertRows, listRows, updateRows } from './dataStore.service.js';
import { getDatabasePool } from '../db/client.js';
import { findProductionTaskById } from './productionTaskWorkflow.service.js';
import { createStudioTaskVersion, getStudioAdminTask } from './studioAdmin.service.js';
import { buildFileStorageName, sanitizeOneDriveName } from '../utils/storageNaming.js';
import { buildSubmissionFolderPath, ensureSubmissionFolderStructure } from './folderStructure.service.js';
import { OneDriveStorageService } from './storage/OneDriveStorageService.js';
import { decryptSensitiveValue, encryptSensitiveValue } from './secureValue.service.js';
import { changeRequestStatus } from './requestConversation.service.js';

const SUBMISSION_TYPES = new Set([
  'media_selection', 'edited_images', 'edited_videos', 'metadata_completed', 'pr_package_draft',
  'pr_package_revision', 'final_export', 'contact_sheet', 'event_documents', 'other'
]);
const SUBMISSION_SCOPES = new Set(['single_category', 'multiple_categories', 'complete_event_delivery']);
const CHANGE_TYPES = new Set(['initial_submission', 'correction', 'retouch', 'replacement', 'revision', 'final_version', 'export_version']);

const DEFAULT_CATEGORIES = [
  ['PEOPLE', 'People', 'people', 'People', 'People and guest coverage.'],
  ['PODIUM', 'Podium', 'podium', 'Podium', 'Podium, speakers and presentation activity.'],
  ['STAGE_SETUPS', 'Stage Setups', 'stage-setups', 'StageSetups', 'Stage layouts, screens and production setup.'],
  ['BACKDROP', 'Backdrop', 'backdrop', 'Backdrop', 'Branded backdrops and step-and-repeat walls.'],
  ['SIGNAGE', 'Signage', 'signage', 'Signage', 'Event signs, wayfinding and branded signs.'],
  ['LOGOS', 'Logos', 'logos', 'Logos', 'Client, event and sponsor logos.'],
  ['GATES', 'Gates', 'gates', 'Gates', 'Entrances, gates and access points.'],
  ['REGISTRATION_COUNTER', 'Registration Counter', 'registration-counter', 'RegistrationCounter', 'Registration and check-in counters.'],
  ['BALLROOM_LAYOUTS', 'Ballroom Layouts', 'ballroom-layouts', 'BallroomLayouts', 'Wide ballroom and room-layout coverage.'],
  ['CHAIRS_SIDE_TABLES', 'Chairs & Side Tables', 'chairs-side-tables', 'ChairsSideTables', 'Seating and side-table arrangements.'],
  ['FOOTER_STAGE_MASK', 'Footer & Stage Mask', 'footer-stage-mask', 'FooterStageMask', 'Stage footer and mask details.'],
  ['LIGHTING_SYSTEM', 'Lighting System', 'lighting-system', 'LightingSystem', 'Lighting fixtures, rigs and effects.'],
  ['EXHIBITION_BOOTHS', 'Exhibition Booths', 'exhibition-booths', 'ExhibitionBooths', 'Exhibition stands and booth activity.'],
  ['MOCKUPS', 'Mockups', 'mockups', 'Mockups', 'Production and branding mockups.'],
  ['GIVEAWAYS', 'Giveaways', 'giveaways', 'Giveaways', 'Giveaway items and distribution.'],
  ['OTHER', 'Other', 'other', 'Other', 'Other categorized Studio work; an explanation is required.']
];

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function nowIso() { return new Date().toISOString(); }

const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'video/mp4', 'video/quicktime', 'application/pdf', 'application/zip']);
const maximumSubmissionFileBytes = 500 * 1024 * 1024;
const directUploadLimitBytes = 4 * 1024 * 1024;

function decodeSubmissionFile(file) {
  const match = String(file.fileUrl || '').match(/^data:([^;,]+);base64,(.+)$/s);
  if (!match) throw createError(`File ${file.fileName || 'upload'} does not contain valid upload data.`);
  const mimeType = String(file.fileType || match[1] || '').toLowerCase();
  if (!allowedMimeTypes.has(mimeType)) throw createError(`File type ${mimeType || 'unknown'} is not allowed.`);
  const body = Buffer.from(match[2], 'base64');
  if (!body.byteLength || body.byteLength > maximumSubmissionFileBytes) throw createError(`File ${file.fileName || 'upload'} exceeds the allowed size.`);
  if (Number(file.fileSize || 0) && Number(file.fileSize) !== body.byteLength) throw createError(`File size validation failed for ${file.fileName || 'upload'}.`);
  return { body, mimeType, checksum: crypto.createHash('sha256').update(body).digest('hex') };
}

function actorProfileId(actor) {
  return actor?.profileId || actor?.id;
}

function assignedToTask(task, actor) {
  return ['super_admin', 'studio_admin'].includes(actor?.role)
    || String(task.assignedTo || task.assigneeUserId) === String(actorProfileId(actor));
}

async function taskForSubmission(taskId, actor) {
  if (getDatabasePool()) {
    const task = await findProductionTaskById(taskId);
    if (task) {
      if (task.department !== 'studio') throw createError('Studio task not found.', 404);
      if (!assignedToTask(task, actor)) throw createError('You are not assigned to this Studio task.', 403);
      return task;
    }
  }
  const task = listRows('tasks', { filters: [{ column: 'id', value: taskId }], single: true }).data;
  if (!task || task.department !== 'studio') throw createError('Studio task not found.', 404);
  if (!assignedToTask(task, actor)) throw createError('You are not assigned to this Studio task.', 403);
  return task;
}

export function listEventAreaCategories({ includeInactive = false } = {}) {
  const stored = listRows('event_area_categories').data;
  const defaults = DEFAULT_CATEGORIES.map(([code, name, slug, folderName, description], index) => ({
    id: `default-${slug}`, code, name, slug, icon: code.slice(0, 2), description, folderName, oneDriveFolderName: folderName,
    supportedMediaTypes: ['image', 'video', 'document'], sortOrder: index + 1, isActive: true, isDefault: true
  }));
  const storedSlugs = new Set(stored.map((category) => category.slug));
  const categories = [...defaults.filter((category) => !storedSlugs.has(category.slug)), ...stored];
  return categories.filter((category) => includeInactive || category.isActive !== false).sort((a, b) => Number(a.sortOrder || 0) - Number(b.sortOrder || 0));
}

export function createEventAreaCategory(payload, actor) {
  const name = String(payload.name || '').trim();
  const slug = String(payload.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).trim();
  if (!name || !slug) throw createError('Category name is required.');
  if (listEventAreaCategories({ includeInactive: true }).some((item) => item.slug === slug)) throw createError('A category with this slug already exists.', 409);
  return insertRows('event_area_categories', {
    name, slug, description: String(payload.description || '').trim(), icon: String(payload.icon || '•').slice(0, 12),
    oneDriveFolderName: sanitizeOneDriveName(payload.oneDriveFolderName || name), supportedMediaTypes: Array.isArray(payload.supportedMediaTypes) ? payload.supportedMediaTypes : ['image', 'video'],
    sortOrder: Number(payload.sortOrder || listEventAreaCategories({ includeInactive: true }).length + 1), isActive: payload.isActive !== false,
    createdBy: actor.id, createdAt: nowIso(), updatedAt: nowIso()
  }).data[0];
}

export function updateEventAreaCategory(categoryId, payload) {
  const existing = listRows('event_area_categories', { filters: [{ column: 'id', value: categoryId }], single: true }).data;
  if (!existing) throw createError('Only saved custom categories can be changed.', 404);
  return updateRows('event_area_categories', [{ column: 'id', value: existing.id }], {
    name: payload.name ?? existing.name, description: payload.description ?? existing.description, icon: payload.icon ?? existing.icon,
    oneDriveFolderName: payload.oneDriveFolderName ? sanitizeOneDriveName(payload.oneDriveFolderName) : existing.oneDriveFolderName,
    supportedMediaTypes: Array.isArray(payload.supportedMediaTypes) ? payload.supportedMediaTypes : existing.supportedMediaTypes,
    sortOrder: payload.sortOrder ?? existing.sortOrder, isActive: payload.isActive ?? existing.isActive, updatedAt: nowIso()
  }).data[0];
}

function categoryMap() { return new Map(listEventAreaCategories({ includeInactive: true }).map((item) => [String(item.id), item])); }

function taskEvent(task) {
  return listRows('events', { filters: [{ column: 'id', value: task.eventId }], single: true }).data
    || listRows('events').data.find((event) => event.name === task.eventName) || null;
}

function storageEventDate(event) {
  const eventDate = String(event?.eventDate || event?.date || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
    throw createError('The task event needs a valid event date before OneDrive upload.');
  }
  return eventDate;
}

function previewDestination(task, category, submission) {
  const event = taskEvent(task);
  return buildSubmissionFolderPath({
    eventName: event?.eventName || event?.name || task.eventName,
    eventDate: storageEventDate(event),
    location: event?.location || task.eventLocation || 'Location',
    category,
    versionNumber: submission.versionNumber
  });
}

export async function previewSubmissionDestination(taskId, payload, actor) {
  const task = await taskForSubmission(taskId, actor);
  const categories = categoryMap();
  const versionNumber = Number(payload.versionNumber) || listRows('work_submissions').data.filter((item) => String(item.taskId) === String(task.id)).length + 1;
  return (payload.categoryIds || []).map((categoryId) => ({
    categoryId,
    category: categories.get(String(categoryId))?.name || 'Other',
    path: previewDestination(task, categories.get(String(categoryId)), { ...payload, versionNumber })
  }));
}

export async function createWorkSubmission(taskId, payload, actor, { storageService = new OneDriveStorageService() } = {}) {
  const task = await taskForSubmission(taskId, actor);
  if (!SUBMISSION_TYPES.has(payload.submissionType)) throw createError('Select a valid submission type.');
  if (!SUBMISSION_SCOPES.has(payload.submissionScope)) throw createError('Select a valid submission scope.');
  if (!String(payload.versionLabel || '').trim()) throw createError('Version label is required.');
  if (!CHANGE_TYPES.has(payload.changeType || 'initial_submission')) throw createError('Select a valid change type.');
  const files = Array.isArray(payload.files) ? payload.files : [];
  if (!files.length) throw createError('Attach at least one completed file.');
  const categories = categoryMap();
  if (files.some((file) => !file.categoryId || !categories.has(String(file.categoryId)))) throw createError('Every file must have a primary event-area category.');
  if (files.some((file) => categories.get(String(file.categoryId))?.code === 'OTHER' && !String(file.otherExplanation || payload.otherExplanation || '').trim())) throw createError('Explain files assigned to the Other category.');

  const idempotencyKey = String(payload.idempotencyKey || '').trim();
  if (!idempotencyKey || idempotencyKey.length > 128) throw createError('A valid submission idempotency key is required.');
  const duplicate = listRows('work_submissions').data.find((item) => item.idempotencyKey === idempotencyKey && String(item.submittedBy) === String(actor.id));
  if (duplicate) return await getWorkSubmission(duplicate.id, actor);

  const event = taskEvent(task);
  if (!event || !(event.name || event.eventName) || !event.location) throw createError('The task event needs a valid name and location before OneDrive upload.');
  const eventDate = storageEventDate(event);
  const existing = listRows('work_submissions').data.filter((item) => String(item.taskId) === String(task.id));
  const versionNumber = existing.length + 1;
  const timestamp = nowIso();
  const submission = insertRows('work_submissions', {
    submissionNumber: `SUB-${new Date().getFullYear()}-${String(listRows('work_submissions').data.length + 1).padStart(5, '0')}`,
    taskId: task.id, eventId: task.eventId || event.id || null, submittedBy: actor.id, idempotencyKey,
    submissionType: payload.submissionType, submissionScope: payload.submissionScope, versionLabel: String(payload.versionLabel).trim(),
    versionNumber, changeType: payload.changeType || 'initial_submission', previousSubmissionId: existing.at(-1)?.id || null,
    notes: String(payload.notes || '').trim(), workCompleted: String(payload.workCompleted || '').trim(),
    itemsRequiringAttention: String(payload.itemsRequiringAttention || '').trim(), missingMedia: String(payload.missingMedia || '').trim(),
    reviewerInstructions: String(payload.reviewerInstructions || '').trim(), status: 'uploading', storageStatus: 'creating_folder', submittedAt: timestamp, createdAt: timestamp, updatedAt: timestamp
  }).data[0];

  try {
    const usedCategories = [...new Set(files.map((file) => String(file.categoryId)))].map((id) => categories.get(id));
    const inspection = await storageService.testConnection({ dryRun: false });
    const driveId = inspection.drive.id;
    const folders = await ensureSubmissionFolderStructure(storageService, { driveId, rootItemId: inspection.rootItem.id, eventName: event.eventName || event.name, eventDate, location: event.location, versionNumber, categories: usedCategories });

    for (const folder of [...folders.baseFolders, ...Object.values(folders.categoryFolders)]) {
      const category = usedCategories.find((item) => folders.categoryFolders[String(item.id)]?.id === folder.id);
      const recordId = `${driveId}:${folder.id}`;
      if (!listRows('storage_folders', { filters: [{ column: 'id', value: recordId }], single: true }).data) insertRows('storage_folders', {
        id: recordId, provider: 'microsoft_graph', driveId, itemId: folder.id, parentItemId: folder.parentReference?.id || null,
        folderType: category ? 'category' : folder.id === folders.versionFolder.id ? 'version' : 'path', eventId: event.id,
        submissionId: submission.id, categoryId: category?.id || null, versionNumber, name: folder.name,
        path: category ? previewDestination(task, category, submission) : '', syncStatus: 'synced', lastVerifiedAt: nowIso(), createdAt: nowIso(), updatedAt: nowIso()
      });
    }

    const uploadedFiles = [];
    const counts = new Map();
    for (const file of files) {
      const category = categories.get(String(file.categoryId));
      const decoded = decodeSubmissionFile(file);
      const generatedFileName = buildFileStorageName({ originalFilename: file.fileName || file.name, sha256: decoded.checksum });
      const parentFolder = folders.categoryFolders[String(file.categoryId)];
      const filePath = `${previewDestination(task, category, submission)}/${generatedFileName}`;
      const fileRow = insertRows('work_submission_files', {
        submissionId: submission.id, categoryId: file.categoryId, originalFileName: file.fileName || file.name, generatedFileName,
        fileName: file.fileName || file.name, fileSize: decoded.body.byteLength, mimeType: decoded.mimeType, checksum: decoded.checksum,
        oneDriveDriveId: driveId, oneDriveParentItemId: parentFolder.id, oneDrivePath: filePath,
        uploadStatus: 'uploading', reviewStatus: 'waiting_for_review', createdAt: timestamp
      }).data[0];
      try {
        const uploadSessionId = `studio-submission-file:${fileRow.id}`;
        const item = decoded.body.byteLength <= directUploadLimitBytes
          ? await storageService.uploadSmallFile(driveId, parentFolder.id, generatedFileName, decoded.body, { contentType: decoded.mimeType, conflictBehavior: 'fail' })
          : await storageService.uploadLargeFile(driveId, parentFolder.id, generatedFileName, decoded.body, {
            contentType: decoded.mimeType,
            conflictBehavior: 'fail',
            onSession: async (session) => {
              const record = {
                id: uploadSessionId, work_submission_file_id: fileRow.id, submission_id: submission.id,
                drive_id: driveId, parent_item_id: parentFolder.id, file_name: generatedFileName,
                encrypted_upload_url: encryptSensitiveValue(session.uploadUrl), expires_at: session.expirationDateTime || '',
                bytes_uploaded: 0, total_bytes: decoded.body.byteLength, status: 'uploading', updated_at: nowIso()
              };
              const existingSession = listRows('graph_upload_sessions', { filters: [{ column: 'id', value: uploadSessionId }], single: true }).data;
              if (existingSession) updateRows('graph_upload_sessions', [{ column: 'id', value: uploadSessionId }], record);
              else insertRows('graph_upload_sessions', { ...record, created_at: nowIso() });
            },
            onProgress: async ({ bytesUploaded, nextExpectedRanges }) => updateRows('graph_upload_sessions', [{ column: 'id', value: uploadSessionId }], {
              bytes_uploaded: bytesUploaded, next_expected_ranges: nextExpectedRanges, status: 'uploading', updated_at: nowIso()
            })
          });
        if (!item?.id) throw Object.assign(new Error('OneDrive did not return an item ID.'), { code: 'UPLOAD_VERIFICATION_FAILED' });
        updateRows('work_submission_files', [{ column: 'id', value: fileRow.id }], { oneDriveItemId: item.id, oneDriveParentItemId: item.parentReference?.id || parentFolder.id, eTag: item.eTag || '', uploadStatus: 'completed', updatedAt: nowIso() });
        updateRows('graph_upload_sessions', [{ column: 'id', value: uploadSessionId }], { encrypted_upload_url: '', bytes_uploaded: decoded.body.byteLength, status: 'completed', completed_at: nowIso(), updated_at: nowIso() });
        insertRows('storage_items', { provider: 'microsoft_graph', driveId, itemId: item.id, parentItemId: item.parentReference?.id || parentFolder.id, submissionFileId: fileRow.id, originalFileName: file.fileName || file.name, generatedFileName, path: filePath, webUrl: item.webUrl || '', mimeType: decoded.mimeType, fileSize: decoded.body.byteLength, checksum: decoded.checksum, eTag: item.eTag || '', syncStatus: 'synced', lastVerifiedAt: nowIso(), createdAt: nowIso(), updatedAt: nowIso() });
        uploadedFiles.push({ ...file, fileUrl: item.webUrl || '', oneDriveDriveId: driveId, oneDriveItemId: item.id, oneDriveParentItemId: item.parentReference?.id || parentFolder.id, oneDrivePath: filePath, generatedFileName, checksum: decoded.checksum });
        counts.set(String(file.categoryId), (counts.get(String(file.categoryId)) || 0) + 1);
      } catch (error) {
        updateRows('work_submission_files', [{ column: 'id', value: fileRow.id }], { uploadStatus: 'failed', storageErrorCode: error.code || 'UPLOAD_FAILED', storageErrorMessage: 'OneDrive upload failed. Retry after checking storage status.', updatedAt: nowIso() });
        updateRows('graph_upload_sessions', [{ column: 'work_submission_file_id', value: fileRow.id }], { status: error.code === 'UPLOAD_SESSION_EXPIRED' ? 'expired' : 'failed', error_code: error.code || 'UPLOAD_FAILED', updated_at: nowIso() });
        throw error;
      }
    }

    const taskVersion = await createStudioTaskVersion(task.id, { versionLabel: `${submission.versionLabel} - V${String(versionNumber).padStart(2, '0')}`, notes: submission.notes, status: 'ready_for_review', files: uploadedFiles }, actor);
    for (const row of listRows('work_submission_files').data.filter((item) => String(item.submissionId) === String(submission.id))) updateRows('work_submission_files', [{ column: 'id', value: row.id }], { mediaVersionId: taskVersion.currentVersionId });
    for (const [categoryId, fileCount] of counts) insertRows('work_submission_categories', { submissionId: submission.id, categoryId, fileCount, reviewStatus: 'waiting_for_review', createdAt: timestamp });
    updateRows('work_submissions', [{ column: 'id', value: submission.id }], { status: 'waiting_for_review', storageStatus: 'completed', updatedAt: nowIso() });
    const linkedRequestId = task.sourceRequestId || task.requestId || task.accountManagerRequestId;
    if (linkedRequestId) changeRequestStatus(actor, linkedRequestId, 'ready_for_account_manager_review', `Studio delivery ${submission.versionLabel || versionNumber} was uploaded and is ready for review.`);
    return await getWorkSubmission(submission.id, actor);
  } catch (error) {
    updateRows('work_submissions', [{ column: 'id', value: submission.id }], { status: 'upload_failed', storageStatus: 'failed', storageErrorCode: error.code || 'UPLOAD_FAILED', storageErrorMessage: 'OneDrive upload did not complete. The task was not submitted for review.', updatedAt: nowIso() });
    throw error;
  }
}

export async function getWorkSubmission(submissionId, actor) {
  const submission = listRows('work_submissions', { filters: [{ column: 'id', value: submissionId }], single: true }).data;
  if (!submission) throw createError('Submission not found.', 404);
  const task = await taskForSubmission(submission.taskId, actor);
  const categories = categoryMap();
  const files = listRows('work_submission_files').data.filter((item) => String(item.submissionId) === String(submission.id));
  return { ...submission, taskTitle: task.title, files, categories: listRows('work_submission_categories').data.filter((item) => String(item.submissionId) === String(submission.id)).map((item) => ({ ...item, category: categories.get(String(item.categoryId)) })) };
}

export async function retryWorkSubmissionFile(submissionId, fileId, payload, actor, { storageService = new OneDriveStorageService() } = {}) {
  const submission = listRows('work_submissions', { filters: [{ column: 'id', value: submissionId }], single: true }).data;
  if (!submission) throw createError('Submission not found.', 404);
  const task = await taskForSubmission(submission.taskId, actor);
  const file = listRows('work_submission_files', { filters: [{ column: 'id', value: fileId }], single: true }).data;
  if (!file || String(file.submissionId) !== String(submission.id)) throw createError('Submission file not found.', 404);
  if (file.uploadStatus === 'completed') return await getWorkSubmission(submission.id, actor);

  const decoded = decodeSubmissionFile({ ...payload, fileName: payload.fileName || file.originalFileName });
  if (decoded.checksum !== file.checksum) throw createError('The selected retry file does not match the original file checksum.', 409);
  const sessionId = `studio-submission-file:${file.id}`;
  const session = listRows('graph_upload_sessions', { filters: [{ column: 'id', value: sessionId }], single: true }).data;
  let uploadUrl = '';
  let startOffset = 0;
  if (session?.encrypted_upload_url && (!session.expires_at || Date.parse(session.expires_at) > Date.now())) {
    uploadUrl = decryptSensitiveValue(session.encrypted_upload_url);
    try {
      const remoteSession = await storageService.resumeUpload(uploadUrl);
      startOffset = Number(String(remoteSession.nextExpectedRanges?.[0] || '0-').split('-')[0] || 0);
    } catch (error) {
      if (error.code !== 'UPLOAD_SESSION_EXPIRED') throw error;
      uploadUrl = '';
      startOffset = 0;
    }
  }

  updateRows('work_submission_files', [{ column: 'id', value: file.id }], { uploadStatus: 'uploading', storageErrorCode: '', storageErrorMessage: '', updatedAt: nowIso() });
  updateRows('work_submissions', [{ column: 'id', value: submission.id }], { status: 'uploading', storageStatus: 'uploading', updatedAt: nowIso() });
  try {
    const item = await storageService.uploadLargeFile(file.oneDriveDriveId, file.oneDriveParentItemId, file.generatedFileName, decoded.body, {
      uploadUrl, startOffset, conflictBehavior: 'fail',
      onSession: async (created) => {
        if (!uploadUrl) {
          const patch = { encrypted_upload_url: encryptSensitiveValue(created.uploadUrl), expires_at: created.expirationDateTime || '', bytes_uploaded: 0, total_bytes: decoded.body.byteLength, status: 'uploading', updated_at: nowIso() };
          if (session) updateRows('graph_upload_sessions', [{ column: 'id', value: sessionId }], patch);
          else insertRows('graph_upload_sessions', { id: sessionId, work_submission_file_id: file.id, submission_id: submission.id, drive_id: file.oneDriveDriveId, parent_item_id: file.oneDriveParentItemId, file_name: file.generatedFileName, ...patch, created_at: nowIso() });
        }
      },
      onProgress: async ({ bytesUploaded, nextExpectedRanges }) => updateRows('graph_upload_sessions', [{ column: 'id', value: sessionId }], {
        bytes_uploaded: bytesUploaded, next_expected_ranges: nextExpectedRanges, status: 'uploading', updated_at: nowIso()
      })
    });
    updateRows('work_submission_files', [{ column: 'id', value: file.id }], { oneDriveItemId: item.id, eTag: item.eTag || '', uploadStatus: 'completed', updatedAt: nowIso() });
    updateRows('graph_upload_sessions', [{ column: 'id', value: sessionId }], { encrypted_upload_url: '', bytes_uploaded: decoded.body.byteLength, status: 'completed', completed_at: nowIso(), updated_at: nowIso() });
    insertRows('storage_items', { provider: 'microsoft_graph', driveId: file.oneDriveDriveId, itemId: item.id, parentItemId: item.parentReference?.id || file.oneDriveParentItemId, submissionFileId: file.id, originalFileName: file.originalFileName, generatedFileName: file.generatedFileName, path: file.oneDrivePath, webUrl: item.webUrl || '', mimeType: file.mimeType, fileSize: file.fileSize, checksum: file.checksum, eTag: item.eTag || '', syncStatus: 'synced', lastVerifiedAt: nowIso(), createdAt: nowIso(), updatedAt: nowIso() });
  } catch (error) {
    updateRows('work_submission_files', [{ column: 'id', value: file.id }], { uploadStatus: 'failed', storageErrorCode: error.code || 'UPLOAD_FAILED', storageErrorMessage: 'OneDrive retry did not complete.', updatedAt: nowIso() });
    updateRows('graph_upload_sessions', [{ column: 'id', value: sessionId }], { status: error.code === 'UPLOAD_SESSION_EXPIRED' ? 'expired' : 'failed', error_code: error.code || 'UPLOAD_FAILED', updated_at: nowIso() });
    throw error;
  }

  const allFiles = listRows('work_submission_files').data.filter((row) => String(row.submissionId) === String(submission.id));
  if (allFiles.every((row) => row.uploadStatus === 'completed')) {
    const storageByFile = new Map(listRows('storage_items').data.map((item) => [String(item.submissionFileId), item]));
    const taskVersion = await createStudioTaskVersion(task.id, {
      versionLabel: `${submission.versionLabel} - V${String(submission.versionNumber).padStart(2, '0')}`,
      notes: submission.notes, status: 'ready_for_review',
      files: allFiles.map((row) => ({ fileName: row.originalFileName, fileType: row.mimeType, fileSize: row.fileSize, fileUrl: storageByFile.get(String(row.id))?.webUrl || '', oneDriveDriveId: row.oneDriveDriveId, oneDriveItemId: row.oneDriveItemId, oneDriveParentItemId: row.oneDriveParentItemId, oneDrivePath: row.oneDrivePath, generatedFileName: row.generatedFileName, checksum: row.checksum }))
    }, actor);
    allFiles.forEach((row) => updateRows('work_submission_files', [{ column: 'id', value: row.id }], { mediaVersionId: taskVersion.currentVersionId }));
    const counts = new Map();
    allFiles.forEach((row) => counts.set(String(row.categoryId), (counts.get(String(row.categoryId)) || 0) + 1));
    for (const [categoryId, fileCount] of counts) {
      const exists = listRows('work_submission_categories').data.some((row) => String(row.submissionId) === String(submission.id) && String(row.categoryId) === categoryId);
      if (!exists) insertRows('work_submission_categories', { submissionId: submission.id, categoryId, fileCount, reviewStatus: 'waiting_for_review', createdAt: nowIso() });
    }
    updateRows('work_submissions', [{ column: 'id', value: submission.id }], { status: 'waiting_for_review', storageStatus: 'completed', storageErrorCode: '', storageErrorMessage: '', updatedAt: nowIso() });
  }
  return await getWorkSubmission(submission.id, actor);
}
