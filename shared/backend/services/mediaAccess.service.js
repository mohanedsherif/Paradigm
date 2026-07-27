import { getMediaMetadataById } from '../db/repositories/media.repository.js';
import { getItemContentBuffer } from './graphDrive.service.js';
import { createSignedMediaAccessPath, verifySignedMediaAccess } from './mediaAccessToken.service.js';

const elevatedRoles = new Set(['super_admin', 'manager', 'studio_admin', 'account_manager_admin']);
const mediaRoles = new Set(['manager', 'studio', 'studio_admin', 'account_manager', 'account_manager_admin']);

function actorProfileId(actor) {
  return String(actor?.profileId || actor?.id || '').trim();
}

function createError(message, status = 403, code = 'MEDIA_ACCESS_DENIED') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function actorCanAccessMedia(media, actor) {
  if (!media || media.status !== 'ACTIVE') return false;
  if (elevatedRoles.has(actor?.role)) return true;
  if (!mediaRoles.has(actor?.role)) return false;

  const profileId = actorProfileId(actor);
  if (!profileId) return false;

  if (actor.role === 'studio') {
    return String(media.uploaded_by || '') === profileId;
  }

  if (actor.role === 'account_manager') {
    return String(media.client_account_manager_id || '') === profileId;
  }

  return false;
}

export async function assertMediaAccess(mediaId, actor) {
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
  if (!media || media.status !== 'ACTIVE') throw createError('Media item was not found.', 404, 'MEDIA_NOT_FOUND');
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
