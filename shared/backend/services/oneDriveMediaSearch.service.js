import { getMicrosoftStorageConfig } from '../config/env.js';
import { graphRequest } from './microsoftGraph.service.js';
import { resolveDrive } from './graphDrive.service.js';

const supportedImageExtensions = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic']);
const supportedImageMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const browsePermissionsByRole = {
  manager: ['media.view_all_departments'],
  studio: ['media.view_studio'],
  studio_admin: ['media.view_studio', 'studio.media.view_all'],
  super_admin: ['*']
};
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

function stripConfiguredRootSegments(segments = []) {
  const rootSegments = getConfiguredRootPath()
    .split('/')
    .filter(Boolean)
    .map((segment) => segment.toLowerCase());
  if (!rootSegments.length) return segments;

  const matchesRoot = rootSegments.every((rootSegment, index) => (
    String(segments[index] || '').toLowerCase() === rootSegment
  ));

  return matchesRoot ? segments.slice(rootSegments.length) : segments;
}

function humanizeToken(value = '') {
  return String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function isEventFolderName(value = '') {
  return String(value || '').split('_').some((part) => /^\d{4}-\d{2}-\d{2}$/.test(part));
}

function extractEventMetadata(item = {}) {
  const segments = getFolderSegments(item);
  const category = isSupportedImage(item) ? segments.at(-1) || '' : item.name || segments.at(-1) || '';
  const eventFolder = [...segments, item.name].find(isEventFolderName) || segments.at(-1) || '';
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
    location: humanizeToken(eventParts.slice(dateIndex + 1).join(' ')),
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

function buildSearchEndpoint({ driveId, folderId, searchText, limit }) {
  const params = new URLSearchParams({
    '$top': String(limit),
    '$select': itemSelect,
    '$expand': 'thumbnails'
  });

  // Scoping the search to /items/{folderId}/search instead of /root/search
  // keeps results inside the current event folder instead of matching
  // across the whole drive.
  const scope = folderId ? `/items/${encodeURIComponent(folderId)}` : '/root';
  return `/drives/${encodeURIComponent(driveId)}${scope}/search(q='${encodeODataSearchText(searchText || '*')}')?${params}`;
}

function buildChildrenEndpoint({ driveId, folderId, limit = 100 }) {
  const params = new URLSearchParams({
    '$top': String(clampLimit(limit)),
    '$select': itemSelect,
    '$expand': 'thumbnails'
  });

  return `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(folderId)}/children?${params}`;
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

function normalizeSearchValue(value = '') {
  return humanizeToken(value).toLowerCase();
}

function toIsoDateToken(value = '') {
  const text = clean(value);
  if (!text) return '';
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;

  const slashMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (slashMatch) {
    const month = slashMatch[1].padStart(2, '0');
    const day = slashMatch[2].padStart(2, '0');
    return `${slashMatch[3]}-${month}-${day}`;
  }

  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? text : parsed.toISOString().slice(0, 10);
}

function monthBounds(value = '') {
  const text = clean(value);
  const match = /^(\d{4})-(\d{2})$/.exec(text);
  if (!match) return { from: '', to: '' };
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10)
  };
}

function extractDateTokens(value = '') {
  return String(value || '').match(/\d{4}-\d{2}-\d{2}/g) || [];
}

function itemDateTokens(item = {}) {
  const summary = toMediaSearchItem(item);
  return new Set([
    summary.date,
    toIsoDateToken(summary.createdAt),
    toIsoDateToken(summary.modifiedAt),
    ...extractDateTokens(item.name),
    ...extractDateTokens(summary.folderPath)
  ].filter(Boolean));
}

function itemMatchesDate(item, date = '') {
  const selected = toIsoDateToken(date);
  if (!selected) return true;
  const tokens = itemDateTokens(item);
  return tokens.has(selected);
}

function itemMatchesDateRange(item, { date = '', dateFrom = '', dateTo = '', month = '' } = {}) {
  if (date) return itemMatchesDate(item, date);

  const bounds = monthBounds(month);
  const from = toIsoDateToken(dateFrom) || bounds.from;
  const to = toIsoDateToken(dateTo) || bounds.to;
  if (!from && !to) return true;

  return [...itemDateTokens(item)].some((token) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(token)) return false;
    return (!from || token >= from) && (!to || token <= to);
  });
}

function itemSearchText(item = {}) {
  const summary = toMediaSearchItem(item);
  const searchableSegments = stripConfiguredRootSegments(getFolderSegments(item));
  const searchableFolderPath = searchableSegments.length ? `/${searchableSegments.join('/')}` : '';
  return normalizeSearchValue([
    item.name,
    searchableFolderPath,
    summary.event,
    summary.category,
    summary.location,
    summary.date,
    summary.createdAt,
    summary.modifiedAt
  ].filter(Boolean).join(' '));
}

function itemMatchesFilters(item, { q = '', category = '', date = '', dateFrom = '', dateTo = '', month = '' } = {}) {
  const text = itemSearchText(item);
  const query = normalizeSearchValue(q);
  const categoryText = normalizeSearchValue(category);

  return (!query || text.includes(query))
    && (!categoryText || text.includes(categoryText))
    && itemMatchesDateRange(item, { date, dateFrom, dateTo, month });
}

async function listFolderChildren({ driveId, folderId, limit = 100 }) {
  const payload = await graphRequest(buildChildrenEndpoint({ driveId, folderId, limit }));
  return Array.isArray(payload?.value) ? payload.value : [];
}

const descendantScanConcurrency = 10;

async function mapWithConcurrency(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

// Real event trees can be several folders deep (event/version/category) and
// wide (unrelated top-level folders like client records sit next to the
// actual media). A serial, narrowly-budgeted walk can exhaust its folder
// budget on shallow, image-free branches before ever reaching photos, so
// this scans one depth level at a time with folders within a level fetched
// concurrently, keeping wall-clock time reasonable at a larger fan-out.
async function collectDescendantMedia({ driveId, folders, filters, limit, maxDepth = 6, maxFolders = 300 }) {
  const collected = [];
  const visited = new Set();
  let level = folders.filter((folder) => folder?.id);
  let depth = 0;

  while (level.length && collected.length < limit && visited.size < maxFolders && depth <= maxDepth) {
    const batch = level
      .filter((folder) => !visited.has(folder.id))
      .slice(0, maxFolders - visited.size);
    if (!batch.length) break;
    batch.forEach((folder) => visited.add(folder.id));

    const childrenByFolder = await mapWithConcurrency(batch, descendantScanConcurrency, (folder) => (
      listFolderChildren({ driveId, folderId: folder.id, limit: 100 }).catch(() => [])
    ));

    const nextLevel = [];
    const seenNext = new Set();
    for (let i = 0; i < batch.length && collected.length < limit; i += 1) {
      const folder = batch[i];
      const parentMatches = itemMatchesFilters(folder, filters);
      for (const child of childrenByFolder[i] || []) {
        if (isSupportedImage(child) && itemMatchesFilters(child, filters)) {
          collected.push(child);
          if (collected.length >= limit) break;
          continue;
        }

        if (isFolder(child) && depth < maxDepth && !visited.has(child.id) && !seenNext.has(child.id)) {
          const childMatches = itemMatchesFilters(child, filters);
          if (childMatches || parentMatches || filters.category || filters.date || filters.dateFrom || filters.dateTo || filters.month) {
            seenNext.add(child.id);
            nextLevel.push(child);
          }
        }
      }
    }

    level = nextLevel;
    depth += 1;
  }

  return collected;
}

export async function searchOneDriveMedia({
  q = '',
  folderId = '',
  category = '',
  date = '',
  dateFrom = '',
  dateTo = '',
  month = '',
  page = '',
  limit = 50,
  cursor = '',
  includeDescendants = false,
  imagesOnly = false
} = {}) {
  const resolvedLimit = clampLimit(limit);
  const nextLink = decodeCursor(cursor || page);
  const { drive } = await resolveDrive();
  // Include filter values in the Graph search as well as the local metadata
  // filter. Without this, category/date-only searches fall back to browsing
  // the root and can miss media nested below the first folder level.
  const searchText = buildSearchText({ q, category, date });
  const endpoint = nextLink || (
    searchText
      ? buildSearchEndpoint({ driveId: drive.id, folderId, searchText, limit: resolvedLimit })
      : buildBrowseEndpoint({ driveId: drive.id, folderId, limit: resolvedLimit })
  );
  const payload = await graphRequest(endpoint);
  const rawItems = Array.isArray(payload?.value) ? payload.value : [];
  const hasDateFilter = Boolean(clean(date) || clean(dateFrom) || clean(dateTo) || clean(month));
  let resultItems = rawItems
    .filter((item) => (isFolder(item) || (imagesOnly ? isSupportedImage(item) : filterSearchResults([item]).length))
      && itemMatchesFilters(item, { q, category, date, dateFrom, dateTo, month }))
    .map(toMediaSearchItem);

  if (!nextLink && (includeDescendants || searchText || clean(category) || hasDateFilter)) {
    const folders = rawItems.filter(isFolder);
    const descendantItems = await collectDescendantMedia({
      driveId: drive.id,
      folders,
      filters: { q, category, date, dateFrom, dateTo, month },
      limit: resolvedLimit
    });
    const seen = new Set(resultItems.map((item) => item.id));
    resultItems = [
      ...resultItems,
      ...descendantItems.map(toMediaSearchItem).filter((item) => {
        if (seen.has(item.id)) return false;
        seen.add(item.id);
        return true;
      })
    ].slice(0, resolvedLimit);
  }

  return {
    items: resultItems,
    nextCursor: encodeCursor(payload?.['@odata.nextLink'] || ''),
    total: resultItems.length
  };
}

export function assertOneDriveMediaBrowseAccess(actor) {
  const allowedPermissions = browsePermissionsByRole[actor?.role] || [];
  const actorPermissions = Array.isArray(actor?.permissions) ? actor.permissions : [];
  if (!allowedPermissions.length || !(actorPermissions.includes('*') || actorPermissions.some((permission) => allowedPermissions.includes(permission)))) {
    const error = createError('You do not have permission to browse the shared OneDrive media library.', 403);
    error.code = 'ONEDRIVE_MEDIA_BROWSE_DENIED';
    throw error;
  }
}

export async function searchAuthorizedOneDriveMedia(input, actor) {
  assertOneDriveMediaBrowseAccess(actor);
  return searchOneDriveMedia(input);
}
