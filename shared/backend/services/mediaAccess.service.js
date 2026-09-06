import { getMediaMetadataById } from '../db/repositories/media.repository.js';
import { getItemContentBuffer } from './graphDrive.service.js';
import { createSignedMediaAccessPath, verifySignedMediaAccess } from './mediaAccessToken.service.js';
import { listRows } from './dataStore.service.js';

const elevatedRoles = new Set(['super_admin', 'manager', 'studio_admin']);
const mediaPermissionsByRole = {
  super_admin: ['*'],
  manager: ['media.view_all_departments'],
  studio: ['media.view_studio'],
  studio_admin: ['media.view_studio', 'studio.media.view_all'],
};

const STUDIO_MEDIA_PREFIX = 'studio:';

function actorProfileId(actor) {
  return String(actor?.profileId || actor?.id || '').trim();
}

// Studio task delivery/version files live in the generic-collection
// 'studio_media_files' store (works the same in local-JSON and Postgres
// modes), not the relational media_files table getMediaMetadataById reads.
// The 'studio:' id prefix routes signed preview/download requests to that
// store instead, reusing the same signing/serving mechanism.
function studioMediaRawId(mediaId) {
  const value = String(mediaId || '');
  return value.startsWith(STUDIO_MEDIA_PREFIX) ? value.slice(STUDIO_MEDIA_PREFIX.length) : null;
}

function getStudioMediaFile(rawId) {
  return listRows('studio_media_files', { filters: [{ column: 'id', value: rawId }], single: true }).data;
}

function actorCanAccessStudioMediaFile(file, actor) {
  if (!file) return false;
  if (!actorHasInternalMediaPermission(actor)) return false;
  if (elevatedRoles.has(actor?.role)) return true;
  if (actor?.role === 'studio') return String(file.uploadedBy || '') === actorProfileId(actor);
  return false;
}

export function signStudioMediaLinks(file, actor) {
  if (!file || !file.id) return file;
  return {
    ...file,
    previewUrl: createSignedMediaAccessPath(`${STUDIO_MEDIA_PREFIX}${file.id}`, 'preview', actor),
    downloadUrl: createSignedMediaAccessPath(`${STUDIO_MEDIA_PREFIX}${file.id}`, 'download', actor),
  };
}

function actorHasInternalMediaPermission(actor) {
  const allowedPermissions = mediaPermissionsByRole[actor?.role] || [];
  const actorPermissions = Array.isArray(actor?.permissions) ? actor.permissions : [];
  return allowedPermissions.length > 0
    && (actorPermissions.includes('*') || actorPermissions.some((permission) => allowedPermissions.includes(permission)));
}

function createError(message, status = 403, code = 'MEDIA_ACCESS_DENIED') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function actorCanAccessMedia(media, actor) {
  if (!media || media.status !== 'ACTIVE' || String(media.source_status || 'available') !== 'available') return false;
  if (!actorHasInternalMediaPermission(actor)) return false;
  if (elevatedRoles.has(actor?.role)) return true;

  const profileId = actorProfileId(actor);
  if (!profileId) return false;

  if (actor.role === 'studio') {
    return String(media.uploaded_by || '') === profileId;
  }

  return false;
}

export async function assertMediaAccess(mediaId, actor) {
  if (!actorHasInternalMediaPermission(actor)) {
    throw createError('Media access links are not enabled for this role.', 403, 'MEDIA_ACCESS_ROLE_DISABLED');
  }
  const studioRawId = studioMediaRawId(mediaId);
  if (studioRawId) {
    const file = getStudioMediaFile(studioRawId);
    if (!file) throw createError('Media item was not found.', 404, 'MEDIA_NOT_FOUND');
    if (!actorCanAccessStudioMediaFile(file, actor)) {
      throw createError('You do not have permission to access this media item.');
    }
    return file;
  }
  const media = await getMediaMetadataById(mediaId);
  if (!media) throw createError('Media item was not found.', 404, 'MEDIA_NOT_FOUND');
  if (!actorCanAccessMedia(media, actor)) {
    throw createError('You do not have permission to access this media item.');
  }
  return media;
}

export async function createMediaAccessLinks(mediaId, actor) {
  await assertMediaAccess(mediaId, actor);
  return {
    previewUrl: createSignedMediaAccessPath(mediaId, 'preview', actor),
    downloadUrl: createSignedMediaAccessPath(mediaId, 'download', actor),
  };
}

function safeFileName(value) {
  return String(value || 'media-download')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .slice(0, 180) || 'media-download';
}

export async function getSignedMediaContent({ mediaId, mode, query }) {
  verifySignedMediaAccess({
    mediaId,
    mode,
    expires: query?.expires,
    subject: query?.subject,
    signature: query?.signature,
  });

  const studioRawId = studioMediaRawId(mediaId);
  const disposition = mode === 'download' ? 'attachment' : 'inline';

  if (studioRawId) {
    const file = getStudioMediaFile(studioRawId);
    if (!file) throw createError('Media item was not found.', 404, 'MEDIA_NOT_FOUND');
    if (!file.oneDriveDriveId || !file.oneDriveItemId) {
      throw createError('Media item is missing OneDrive storage identifiers.', 409, 'MEDIA_STORAGE_REFERENCE_MISSING');
    }
    const body = await getItemContentBuffer(file.oneDriveDriveId, file.oneDriveItemId);
    return {
      body,
      contentType: file.fileType || 'application/octet-stream',
      fileName: safeFileName(file.fileName),
      disposition,
    };
  }

  const media = await getMediaMetadataById(mediaId);
  if (!media || media.status !== 'ACTIVE' || String(media.source_status || 'available') !== 'available') throw createError('Media item was not found.', 404, 'MEDIA_NOT_FOUND');
  if (!media.onedrive_drive_id || !media.onedrive_item_id) {
    throw createError('Media item is missing OneDrive storage identifiers.', 409, 'MEDIA_STORAGE_REFERENCE_MISSING');
  }

  const body = await getItemContentBuffer(media.onedrive_drive_id, media.onedrive_item_id);
  const contentType = media.mime_type || 'application/octet-stream';
  return {
    body,
    contentType,
    fileName: safeFileName(media.file_name),
    disposition,
  };
}
