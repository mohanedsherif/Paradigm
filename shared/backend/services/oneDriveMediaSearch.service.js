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

function buildSearchText({ q, category, date, phase, mediaGroup, mediaType, approvalStatus, designVersion }) {
  return [q, category, date, phase, mediaGroup, mediaType, approvalStatus, designVersion]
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

function stripExtension(name = '') {
  return String(name || '').replace(/\.[a-z0-9]{1,5}$/i, '');
}

// A trailing "_0004" sequence number or a generated hash like "667b0cd55b"
// carries no meaning to a person browsing media - it's noise left over from
// how the file was named on upload, not a real category/location word.
function isNoiseFilenamePart(part = '') {
  return /^\d+$/.test(part) || /^[0-9a-f]{6,}$/i.test(part);
}

function extractEventMetadata(item = {}) {
  const segments = getFolderSegments(item);
  const folderCategory = isSupportedImage(item) ? segments.at(-1) || '' : item.name || segments.at(-1) || '';
  // The naming convention embeds Event_..._Date_Location in a FOLDER name,
  // with the category coming from a subfolder. Files uploaded flat (no
  // event folder above them) instead embed Event_..._Date_Category_Sequence
  // directly in the FILENAME - the words after the date there are a
  // category, not a location, and the trailing sequence/extension is noise.
  const matchedFolder = segments.find(isEventFolderName);
  const eventFromFileName = !matchedFolder && isEventFolderName(item.name) ? stripExtension(item.name) : '';
  const eventFolder = matchedFolder || eventFromFileName || segments.at(-1) || '';
  const eventParts = String(eventFolder || '').split('_').filter(Boolean);
  const dateIndex = eventParts.findIndex((part) => /^\d{4}-\d{2}-\d{2}$/.test(part));

  if (dateIndex === -1) {
    return {
      event: humanizeToken(eventFolder),
      category: humanizeToken(folderCategory),
      location: '',
      date: ''
    };
  }

  const event = humanizeToken(eventParts.slice(0, dateIndex).join(' '));
  const date = eventParts[dateIndex];

  if (eventFromFileName) {
    const trailingCategory = humanizeToken(eventParts.slice(dateIndex + 1).filter((part) => !isNoiseFilenamePart(part)).join(' '));
    return { event, category: humanizeToken(folderCategory) || trailingCategory, location: '', date };
  }

  return {
    event,
    category: humanizeToken(folderCategory),
    location: humanizeToken(eventParts.slice(dateIndex + 1).join(' ')),
    date
  };
}

function pickThumbnailUrls(item = {}) {
  const thumbnailSet = Array.isArray(item.thumbnails) ? item.thumbnails[0] : null;
  return {
    thumbnailUrl: thumbnailSet?.medium?.url || thumbnailSet?.small?.url || thumbnailSet?.large?.url || '',
    previewUrl: thumbnailSet?.large?.url || thumbnailSet?.medium?.url || thumbnailSet?.small?.url || ''
  };
}

function oneDriveMediaAccessPath(item = {}, mode = 'preview') {
  const driveId = item.parentReference?.driveId || '';
  if (!driveId || !item.id || isFolder(item)) return '';
  return `/api/onedrive/items/${encodeURIComponent(driveId)}/${encodeURIComponent(item.id)}/${mode}`;
}

function toMediaSearchItem(item = {}) {
  const metadata = extractEventMetadata(item);
  const folderSegments = getFolderSegments(item);
  const type = isFolder(item) ? 'folder' : 'image';
  const downloadUrl = item['@microsoft.graph.downloadUrl'] || '';
  const thumbnailUrls = pickThumbnailUrls(item);
  const previewUrl = downloadUrl || oneDriveMediaAccessPath(item, 'preview') || thumbnailUrls.previewUrl;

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
    thumbnailUrl: thumbnailUrls.thumbnailUrl,
    previewUrl,
    downloadUrl: downloadUrl || oneDriveMediaAccessPath(item, 'download'),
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

function buildFolderScopePath(folderId, folderPath) {
  if (folderId) return `/items/${encodeURIComponent(folderId)}`;
  if (folderPath) return buildRootPath([getConfiguredRootPath(), folderPath].filter(Boolean).join('/'));
  return '';
}

function buildSearchEndpoint({ driveId, folderId, folderPath, searchText, limit }) {
  const params = new URLSearchParams({
    '$top': String(limit),
    '$select': itemSelect,
    '$expand': 'thumbnails'
  });

  // Scoping the search to /items/{folderId}/search instead of /root/search
  // keeps results inside the current event folder instead of matching
  // across the whole drive. A folderPath (no known folderId, e.g. an
  // in-between breadcrumb segment) is resolved the same way.
  const scope = buildFolderScopePath(folderId, folderPath) || '/root';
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

function buildBrowseEndpoint({ driveId, folderId, folderPath, limit }) {
  const params = new URLSearchParams({
    '$top': String(limit),
    '$select': itemSelect,
    '$expand': 'thumbnails'
  });
  const itemPath = buildFolderScopePath(folderId, folderPath) || buildRootPath(getConfiguredRootPath());

  return `/drives/${encodeURIComponent(driveId)}${itemPath}/children?${params}`;
}

function normalizeSearchValue(value = '') {
  return humanizeToken(value).toLowerCase();
}

function uniqueTokens(value = '') {
  return [...new Set(normalizeSearchValue(value).split(' ').filter(Boolean))];
}

function editDistance(a = '', b = '') {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_value, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1] + 1,
        previous[j] + 1,
        previous[j - 1] + cost
      );
    }
    previous = current;
  }
  return previous[b.length];
}

function fuzzyToleranceFor(length) {
  if (length >= 5) return 2;
  if (length >= 3) return 1;
  return 0;
}

function tokenMatches(queryToken, textTokens) {
  if (!queryToken) return true;
  if (textTokens.some((token) => token.includes(queryToken) || (token.length >= 3 && queryToken.includes(token)))) return true;
  const tolerance = fuzzyToleranceFor(queryToken.length);
  return tolerance > 0 && textTokens.some((token) => Math.abs(token.length - queryToken.length) <= tolerance && editDistance(queryToken, token) <= tolerance);
}

const searchStopwords = new Set(['and', 'or', 'the', 'a', 'an', 'in', 'of', 'at', 'to', 'for', 'on', 'with', 'by']);

function meaningfulQueryTokens(tokens) {
  const filtered = tokens.filter((token) => !searchStopwords.has(token));
  return filtered.length ? filtered : tokens;
}

// A free-text query often combines a brand, a category, a location, and a
// month in one box ("Podium Cairo July"). Requiring every single word to
// match punishes the whole query for one typo or one word phrased
// differently than the folder/file names, so once there are 3+ meaningful
// words we allow one miss instead of demanding a strict AND across all of
// them.
function textMatchesQuery(text, query) {
  const normalizedQuery = normalizeSearchValue(query);
  if (!normalizedQuery) return true;
  if (text.includes(normalizedQuery)) return true;
  const textTokens = uniqueTokens(text);
  const queryTokens = meaningfulQueryTokens(uniqueTokens(normalizedQuery));
  const matchedCount = queryTokens.filter((token) => tokenMatches(token, textTokens)).length;
  const requiredMatches = queryTokens.length <= 2 ? queryTokens.length : queryTokens.length - 1;
  return matchedCount >= requiredMatches;
}

function derivedMetadataTokens(item = {}) {
  const name = String(item.name || '');
  const extension = getExtension(name);
  const mimeType = String(item.file?.mimeType || '').toLowerCase();
  const joined = normalizeSearchValue([name, item.parentReference?.path].filter(Boolean).join(' '));
  const tokens = [extension, mimeType];

  if (isFolder(item)) tokens.push('folder');
  if (isSupportedImage(item)) tokens.push('image', 'photo');
  if (/\b(design|mockup|layout|artwork|creative|proposal)\b/.test(joined)) tokens.push('design');
  if (/\b(v\d+|version|revision|rev|final|approved|draft|review)\b/.test(joined)) tokens.push('version');
  if (/\b(pre event|pre)\b/.test(joined)) tokens.push('pre event', 'pre_event');
  if (/\b(post event|post)\b/.test(joined)) tokens.push('post event', 'post_event');

  return tokens;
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

const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// Dates are stored as ISO tokens ("2026-07-20"), but people search by month
// name ("July") and year ("2026") in the free-text box, so surface both as
// separate searchable words instead of only the numeric form.
function itemMonthTokens(item = {}) {
  const tokens = [];
  for (const isoDate of itemDateTokens(item)) {
    const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(isoDate);
    if (!match) continue;
    const monthName = monthNames[Number(match[2]) - 1];
    if (monthName) tokens.push(monthName, monthName.slice(0, 3));
    tokens.push(match[1]);
  }
  return tokens;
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
    summary.modifiedAt,
    ...derivedMetadataTokens(item),
    ...itemMonthTokens(item)
  ].filter(Boolean).join(' '));
}

function hasActiveFilters({ q = '', category = '', date = '', dateFrom = '', dateTo = '', month = '', phase = '', mediaGroup = '', mediaType = '', approvalStatus = '', designVersion = '' } = {}) {
  return [q, category, date, dateFrom, dateTo, month, phase, mediaGroup, mediaType, approvalStatus, designVersion].some((value) => Boolean(clean(value)));
}

function itemMatchesFilters(item, { q = '', category = '', date = '', dateFrom = '', dateTo = '', month = '', phase = '', mediaGroup = '', mediaType = '', approvalStatus = '', designVersion = '' } = {}) {
  const text = itemSearchText(item);

  return textMatchesQuery(text, q)
    && textMatchesQuery(text, category)
    && textMatchesQuery(text, phase)
    && textMatchesQuery(text, mediaGroup)
    && textMatchesQuery(text, mediaType)
    && textMatchesQuery(text, approvalStatus)
    && textMatchesQuery(text, designVersion)
    && itemMatchesDateRange(item, { date, dateFrom, dateTo, month });
}

// Traversal order (which folder happened to be scanned first) is not the
// same as relevance, so rank matches by how closely they hit the query
// instead of returning them in walk order.
function relevanceScore(mediaItem, q) {
  const normalizedQuery = normalizeSearchValue(q);
  if (!normalizedQuery) return 0;

  const text = normalizeSearchValue([
    mediaItem.name,
    mediaItem.event,
    mediaItem.category,
    mediaItem.location,
    mediaItem.folderPath
  ].filter(Boolean).join(' '));
  const textTokens = uniqueTokens(text);
  const queryTokens = uniqueTokens(normalizedQuery);
  if (!queryTokens.length) return 0;

  let score = text.includes(normalizedQuery) ? 10 : 0;
  for (const token of queryTokens) {
    if (textTokens.includes(token)) score += 3;
    else if (tokenMatches(token, textTokens)) score += 1;
  }
  if (mediaItem.type === 'image') score += 0.5;
  return score;
}

// Microsoft Graph's /search endpoint is known to omit
// @microsoft.graph.downloadUrl from results even though it's explicitly
// requested via $select, while /children reliably includes it. The same
// file can therefore show up once from /search (no download URL, so the
// UI falls back to a blurry thumbnail) and again from our browse/descendant
// scan (full download URL) - keep whichever copy is actually usable instead
// of whichever one happened to be seen first.
function pickBetterMediaItem(current, candidate) {
  if (!current) return candidate;
  if (!current.downloadUrl && candidate.downloadUrl) return candidate;
  return current;
}

function mergeMediaItems(base, additions) {
  const byId = new Map(base.map((item) => [item.id, item]));
  for (const item of additions) {
    byId.set(item.id, pickBetterMediaItem(byId.get(item.id), item));
  }
  return [...byId.values()];
}

function sortByRelevance(items, q) {
  if (!clean(q)) return items;
  return items
    .map((item, index) => ({ item, index, score: relevanceScore(item, q) }))
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .map(({ item }) => item);
}

async function listFolderChildren({ driveId, folderId, limit = 100, fetchImpl }) {
  const payload = await graphRequest(buildChildrenEndpoint({ driveId, folderId, limit }), { fetchImpl });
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
async function collectDescendantMedia({ driveId, folders, filters, limit, maxDepth = 6, maxFolders = 300, fetchImpl }) {
  const collected = [];
  const visited = new Set();
  // Any active filter can be satisfied by a file/folder several levels deep
  // whose ancestors don't themselves mention the search term (e.g. a brand
  // name only appears in the image's own filename), so once a search is in
  // progress we keep descending everywhere rather than pruning branches
  // whose folder names don't match.
  const exploreAllBranches = hasActiveFilters(filters);
  let level = folders.filter((folder) => folder?.id);
  let depth = 0;

  while (level.length && collected.length < limit && visited.size < maxFolders && depth <= maxDepth) {
    const batch = level
      .filter((folder) => !visited.has(folder.id))
      .slice(0, maxFolders - visited.size);
    if (!batch.length) break;
    batch.forEach((folder) => visited.add(folder.id));

    const childrenByFolder = await mapWithConcurrency(batch, descendantScanConcurrency, (folder) => (
      listFolderChildren({ driveId, folderId: folder.id, limit: 100, fetchImpl }).catch(() => [])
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
          if (childMatches || parentMatches || exploreAllBranches) {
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
  folderPath = '',
  category = '',
  date = '',
  dateFrom = '',
  dateTo = '',
  month = '',
  phase = '',
  mediaGroup = '',
  mediaType = '',
  approvalStatus = '',
  designVersion = '',
  page = '',
  limit = 50,
  cursor = '',
  includeDescendants = false,
  imagesOnly = false,
  fetchImpl
} = {}) {
  const resolvedLimit = clampLimit(limit);
  const nextLink = decodeCursor(cursor || page);
  const { drive } = await resolveDrive({ fetchImpl });
  // Include filter values in the Graph search as well as the local metadata
  // filter. Without this, category/date-only searches fall back to browsing
  // the root and can miss media nested below the first folder level.
  const filters = { q, category, date, dateFrom, dateTo, month, phase, mediaGroup, mediaType, approvalStatus, designVersion };
  const searchText = buildSearchText({ q, category, date, phase, mediaGroup, mediaType, approvalStatus, designVersion });
  const endpoint = nextLink || (
    searchText
      ? buildSearchEndpoint({ driveId: drive.id, folderId, folderPath, searchText, limit: resolvedLimit })
      : buildBrowseEndpoint({ driveId: drive.id, folderId, folderPath, limit: resolvedLimit })
  );
  const payload = await graphRequest(endpoint, { fetchImpl });
  const rawItems = Array.isArray(payload?.value) ? payload.value : [];
  let resultItems = rawItems
    .filter((item) => (isFolder(item) || (imagesOnly ? isSupportedImage(item) : filterSearchResults([item]).length))
      && itemMatchesFilters(item, filters))
    .map(toMediaSearchItem);

  // Microsoft's own /search endpoint is not typo-tolerant and can return a
  // partial hit (e.g. only a file whose metadata already spells the query
  // correctly) while missing everything else that only our local fuzzy
  // matching would catch. Trusting that partial result and skipping the
  // full local scan is what let "vodafone podum" (a typo) return 1 result
  // while the correctly-spelled "vodafone podium" returned 8 — so once any
  // filter is active, always browse the full folder tree from this scope
  // and merge it in, regardless of how many hits the initial call found.
  if (!nextLink && (includeDescendants || hasActiveFilters(filters))) {
    const browsePayload = await graphRequest(buildBrowseEndpoint({ driveId: drive.id, folderId, folderPath, limit: resolvedLimit }), { fetchImpl });
    const browseRawItems = Array.isArray(browsePayload?.value) ? browsePayload.value : [];
    const browseItems = browseRawItems
      .filter((item) => (isFolder(item) || (imagesOnly ? isSupportedImage(item) : filterSearchResults([item]).length))
        && itemMatchesFilters(item, filters))
      .map(toMediaSearchItem);

    const seenFolderIds = new Set();
    const folders = [...rawItems.filter(isFolder), ...browseRawItems.filter(isFolder)].filter((folder) => {
      if (!folder?.id || seenFolderIds.has(folder.id)) return false;
      seenFolderIds.add(folder.id);
      return true;
    });
    const descendantItems = await collectDescendantMedia({
      driveId: drive.id,
      folders,
      filters,
      limit: resolvedLimit,
      fetchImpl
    });

    resultItems = mergeMediaItems(resultItems, [...browseItems, ...descendantItems.map(toMediaSearchItem)]).slice(0, resolvedLimit);
  }

  resultItems = sortByRelevance(resultItems, q);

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
