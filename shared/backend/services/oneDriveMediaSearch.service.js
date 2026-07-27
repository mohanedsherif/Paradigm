import { getMicrosoftStorageConfig } from '../config/env.js';
import { graphRequest } from './microsoftGraph.service.js';
import { resolveDrive } from './graphDrive.service.js';

const supportedImageExtensions = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic']);
const supportedImageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const itemSelect = [
  'id',
  'name',
  'size',
  'webUrl',
  'createdDateTime',
  'lastModifiedDateTime',
  'parentReference',
  'folder',
  'file',
  'image',
  '@microsoft.graph.downloadUrl'
].join(',');

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function clampLimit(limit) {
  const value = Number(limit || 50);
  if (!Number.isFinite(value)) return 50;
  return Math.min(Math.max(Math.trunc(value), 1), 100);
}

function clean(value = '') {
  return String(value || '').trim();
}

function encodeODataSearchText(value) {
  return clean(value).replaceAll("'", "''");
}

function encodeCursor(value) {
  return value ? Buffer.from(value, 'utf8').toString('base64url') : null;
}

function decodeCursor(value) {
  if (!value) return '';
  try {
    const decoded = Buffer.from(String(value), 'base64url').toString('utf8');
    if (!decoded.startsWith('https://graph.microsoft.com/')) throw new Error('Invalid cursor host');
    return decoded;
  } catch (_error) {
    throw createError('Invalid OneDrive search cursor.', 400);
  }
}

function buildSearchText({ q, category, date }) {
  return [q, category, date]
    .map(clean)
    .filter(Boolean)
    .join(' ');
}

function getExtension(name = '') {
  const match = String(name).toLowerCase().match(/\.([a-z0-9]+)$/);
  return match ? match[1] : '';
}

function isSupportedImage(item = {}) {
  const extension = getExtension(item.name);
  const mimeType = String(item.file?.mimeType || '').toLowerCase();
  return Boolean(item.file) && (supportedImageExtensions.has(extension) || supportedImageMimeTypes.has(mimeType));
}

function isFolder(item = {}) {
  return Boolean(item.folder);
}

function decodePathSegment(segment = '') {
  try {
    return decodeURIComponent(segment);
  } catch (_error) {
    return segment;
  }
}

function getFolderSegments(item = {}) {
  const rawPath = item.parentReference?.path || '';
  const [, afterRoot = ''] = rawPath.split('root:');
  return afterRoot
    .split('/')
    .filter(Boolean)
    .map(decodePathSegment);
}

function humanizeToken(value = '') {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractEventMetadata(item = {}) {
  const segments = getFolderSegments(item);
  const category = isSupportedImage(item) ? segments.at(-1) || '' : item.name || segments.at(-1) || '';
  const eventFolder = segments.length >= 2 ? segments.at(-2) : segments.at(-1) || '';
  const eventParts = String(eventFolder || '').split('_').filter(Boolean);
  const dateIndex = eventParts.findIndex((part) => /^\d{4}-\d{2}-\d{2}$/.test(part));

  if (dateIndex === -1) {
    return {
      event: humanizeToken(eventFolder),
      category: humanizeToken(category),
      location: '',
      date: ''
    };
  }

  return {
    event: humanizeToken(eventParts.slice(0, dateIndex).join(' ')),
    category: humanizeToken(category),
    location: humanizeToken(eventParts.slice(dateIndex + 1, -1).join(' ')),
    date: eventParts[dateIndex]
  };
}

function pickThumbnailUrl(item = {}) {
  const thumbnailSet = Array.isArray(item.thumbnails) ? item.thumbnails[0] : null;
  return thumbnailSet?.medium?.url || thumbnailSet?.large?.url || thumbnailSet?.small?.url || '';
}

function toMediaSearchItem(item = {}) {
  const metadata = extractEventMetadata(item);
  const folderSegments = getFolderSegments(item);
  const type = isFolder(item) ? 'folder' : 'image';

  return {
    id: item.id,
    driveId: item.parentReference?.driveId || '',
    name: item.name,
    type,
    mimeType: item.file?.mimeType || '',
    size: item.size || 0,
    createdAt: item.createdDateTime || item.fileSystemInfo?.createdDateTime || '',
    modifiedAt: item.lastModifiedDateTime || item.fileSystemInfo?.lastModifiedDateTime || '',
    folderId: item.parentReference?.id || '',
    folderPath: folderSegments.length ? `/${folderSegments.join('/')}` : '/',
    webUrl: item.webUrl || '',
    thumbnailUrl: pickThumbnailUrl(item),
    downloadUrl: item['@microsoft.graph.downloadUrl'] || '',
    event: metadata.event,
    category: metadata.category,
    location: metadata.location,
    date: metadata.date,
    oneDriveStatus: 'available'
  };
}

function filterSearchResults(items = []) {
  return items.filter((item) => isFolder(item) || isSupportedImage(item));
}

function getConfiguredRootPath() {
  const config = getMicrosoftStorageConfig();
  return clean(config.rootFolderName);
}

function buildRootPath(rootFolderName) {
  return rootFolderName
    ? `/root:/${rootFolderName.split('/').filter(Boolean).map(encodeURIComponent).join('/')}:`
    : '/root';
}

function buildSearchEndpoint({ driveId, searchText, limit }) {
  const params = new URLSearchParams({
    '$top': String(limit),
    '$select': itemSelect,
    '$expand': 'thumbnails'
  });

  return `/drives/${encodeURIComponent(driveId)}/root/search(q='${encodeODataSearchText(searchText || '*')}')?${params}`;
}

function buildBrowseEndpoint({ driveId, folderId, limit }) {
  const params = new URLSearchParams({
    '$top': String(limit),
    '$select': itemSelect,
    '$expand': 'thumbnails'
  });
  const rootPath = buildRootPath(getConfiguredRootPath());
  const itemPath = folderId
    ? `/items/${encodeURIComponent(folderId)}`
    : rootPath;

  return `/drives/${encodeURIComponent(driveId)}${itemPath}/children?${params}`;
}

export async function searchOneDriveMedia({
  q = '',
  folderId = '',
  category = '',
  date = '',
  page = '',
  limit = 50,
  cursor = ''
} = {}) {
  const resolvedLimit = clampLimit(limit);
  const nextLink = decodeCursor(cursor || page);
  const { drive } = await resolveDrive();
  const searchText = buildSearchText({ q, category, date });
  const endpoint = nextLink || (
    searchText
      ? buildSearchEndpoint({ driveId: drive.id, searchText, limit: resolvedLimit })
      : buildBrowseEndpoint({ driveId: drive.id, folderId, limit: resolvedLimit })
  );
  const payload = await graphRequest(endpoint);
  const rawItems = Array.isArray(payload?.value) ? payload.value : [];
  const items = filterSearchResults(rawItems).map(toMediaSearchItem);

  return {
    items,
    nextCursor: encodeCursor(payload?.['@odata.nextLink'] || ''),
    total: items.length
  };
}
