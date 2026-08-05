import { getMediaMetadataById } from '../db/repositories/media.repository.js';
import { getItemContentBuffer } from './graphDrive.service.js';
import { createSignedMediaAccessPath, verifySignedMediaAccess } from './mediaAccessToken.service.js';

const elevatedRoles = new Set(['super_admin', 'manager', 'studio_admin']);
const mediaPermissionsByRole = {
  super_admin: ['*'],
  manager: ['media.view_all_departments'],
  studio: ['media.view_studio'],
  studio_admin: ['media.view_studio', 'studio.media.view_all'],
};

function actorProfileId(actor) {
  return String(actor?.profileId || actor?.id || '').trim();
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

  const media = await getMediaMetadataById(mediaId);
  if (!media || media.status !== 'ACTIVE' || String(media.source_status || 'available') !== 'available') throw createError('Media item was not found.', 404, 'MEDIA_NOT_FOUND');
  if (!media.onedrive_drive_id || !media.onedrive_item_id) {
    throw createError('Media item is missing OneDrive storage identifiers.', 409, 'MEDIA_STORAGE_REFERENCE_MISSING');
  }

  const body = await getItemContentBuffer(media.onedrive_drive_id, media.onedrive_item_id);
  const contentType = media.mime_type || 'application/octet-stream';
  const disposition = mode === 'download' ? 'attachment' : 'inline';
  return {
    body,
    contentType,
    fileName: safeFileName(media.file_name),
    disposition,
  };
}
