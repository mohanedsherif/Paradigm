import crypto from 'crypto';
import path from 'path';

const forbiddenNameChars = /[<>:"/\\|?*\u0000-\u001f]/g;
const maxFolderNameLength = 120;
const maxFileStemLength = 150;

function fallbackSlug(value, prefix) {
  const hash = crypto.createHash('sha256').update(String(value || prefix)).digest('hex').slice(0, 10);
  return `${prefix}-${hash}`;
}

export function sanitizeOneDriveName(value, { fallbackPrefix = 'item', maxLength = maxFolderNameLength } = {}) {
  let sanitized = String(value || '')
    .normalize('NFC')
    .replace(forbiddenNameChars, '_')
    .replace(/\s+/g, ' ')
    .trim();

  sanitized = sanitized.replace(/\.+$/g, '').replace(/^~+/g, '');
  sanitized = sanitized.replace(/_{2,}/g, '_').trim();

  if (!sanitized) sanitized = fallbackSlug(value, fallbackPrefix);
  if (sanitized.length > maxLength) {
    const suffix = fallbackSlug(value, fallbackPrefix).slice(-(fallbackPrefix.length + 11));
    sanitized = `${sanitized.slice(0, Math.max(1, maxLength - suffix.length - 1)).trim()}_${suffix}`;
  }

  return sanitized.replace(/\.+$/g, '') || fallbackSlug(value, fallbackPrefix);
}

export function sanitizeCode(value, fallbackPrefix = 'CODE') {
  const normalized = String(value || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || fallbackSlug(value, fallbackPrefix).toUpperCase();
}

export function buildClientFolderName({ clientCode, clientName }) {
  return `${sanitizeCode(clientCode, 'CLIENT')}__${sanitizeOneDriveName(clientName, { fallbackPrefix: 'client' }).replace(/\s+/g, '_')}`;
}

export function buildEventFolderName({ eventDate, eventCode, eventName }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(eventDate || '')) ? eventDate : 'undated';
  return `${date}__${sanitizeCode(eventCode, 'EVT')}__${sanitizeOneDriveName(eventName, { fallbackPrefix: 'event' }).replace(/\s+/g, '_')}`;
}

export function buildSubmissionFolderName({ submissionCode, photographerName }) {
  return `${sanitizeCode(submissionCode, 'SUB')}__${sanitizeOneDriveName(photographerName, { fallbackPrefix: 'photographer' }).replace(/\s+/g, '_')}`;
}

export function buildFileStorageName({ originalFilename, sha256 = '', mediaFileId = '' }) {
  const parsed = path.parse(String(originalFilename || 'upload'));
  const extension = sanitizeOneDriveName(parsed.ext || '', { fallbackPrefix: 'ext', maxLength: 16 }).toLowerCase();
  const stem = sanitizeOneDriveName(parsed.name || 'image', { fallbackPrefix: 'file', maxLength: maxFileStemLength }).replace(/\s+/g, '_');
  const discriminator = String(sha256 || mediaFileId || crypto.randomUUID()).replace(/[^a-fA-F0-9-]/g, '').slice(0, 10);
  return `${stem}__${discriminator}${extension.startsWith('.') ? extension : `.${extension}`}`;
}

export function normalizeRelativeUploadPath(relativePath = '') {
  const clean = String(relativePath || '').replaceAll('\\', '/');
  const parts = clean.split('/').filter(Boolean);
  if (parts.some((part) => part === '..' || part === '.')) {
    const error = new Error('Relative paths cannot contain traversal segments.');
    error.code = 'FILE_TYPE_NOT_ALLOWED';
    error.status = 400;
    throw error;
  }
  return parts.map((part) => sanitizeOneDriveName(part, { fallbackPrefix: 'path' })).join('/');
}

export function maskIdentifier(value) {
  const text = String(value || '');
  if (text.length <= 8) return text ? '****' : '';
  return `${text.slice(0, 4)}...${text.slice(-4)}`;
}
