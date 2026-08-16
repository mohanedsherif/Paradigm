import crypto from 'crypto';
import { deleteRows, listRows, upsertRow } from './dataStore.service.js';
import { createSyncJob } from './mediaCrud.service.js';
import { env } from '../config/env.js';
import { getMicrosoftIntegrationConfig } from './integrationSettings.service.js';
import { decryptSensitiveValue, encryptSensitiveValue, getSensitiveStorageStatus } from './secureValue.service.js';
import { sanitizeOneDriveName } from '../utils/storageNaming.js';

const CONNECTION_SETTING_KEY = 'onedrive_connection';
const STATE_SETTING_KEY = 'onedrive_oauth_state';

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function getRedirectUri() {
  const config = getMicrosoftIntegrationConfig();
  return config.redirectUri || `${env.publicApiUrl}/api/integrations/onedrive/callback`;
}

function getGraphUrl(pathname) {
  const { graphBaseUrl } = getMicrosoftIntegrationConfig();
  const baseUrl = graphBaseUrl.endsWith('/') ? graphBaseUrl.slice(0, -1) : graphBaseUrl;
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return `${baseUrl}${path}`;
}

function getTokenEndpoint() {
  const { tenantId } = getMicrosoftIntegrationConfig();
  return `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;
}

function getAuthorizeEndpoint() {
  const { tenantId } = getMicrosoftIntegrationConfig();
  return `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/authorize`;
}

function getConnectionRecord() {
  const row = getSetting(CONNECTION_SETTING_KEY);
  if (!row?.value) return null;
  const storageStatus = getSensitiveStorageStatus(row.value);

  // Legacy plaintext OAuth records are never usable at runtime. If an
  // encryption key is configured, migrate the record before returning it;
  // otherwise report the integration as disconnected until an administrator
  // configures the key and runs the migration/reconnect flow.
  if (storageStatus.needsMigration) {
    if (!storageStatus.encryptionConfigured) return null;
    const connection = readJsonSetting(CONNECTION_SETTING_KEY);
    if (!connection) return null;
    setSetting(CONNECTION_SETTING_KEY, connection, { sensitive: true });
    return connection;
  }

  return readJsonSetting(CONNECTION_SETTING_KEY, { sensitive: true });
}

function requireOneDriveConfig() {
  const config = getMicrosoftIntegrationConfig();
  if (!config.clientId || !config.clientSecret) {
    throw createError(
      'OneDrive is not configured yet. Add Azure settings from the Microsoft Integration page first.',
      400
    );
  }
}

function getSetting(key) {
  if (process.env.NODE_ENV === 'production') return null;
  return listRows('app_settings', {
    filters: [{ column: 'key', value: key }],
    single: true
  }).data;
}

function setSetting(key, value, { sensitive = false } = {}) {
  if (process.env.NODE_ENV === 'production') return null;
  const serialized = JSON.stringify(value);
  return upsertRow(
    'app_settings',
    {
      key,
      value: sensitive ? encryptSensitiveValue(serialized) : serialized
    },
    'key'
  ).data[0];
}

function deleteSetting(key) {
  if (process.env.NODE_ENV === 'production') return [];
  return deleteRows('app_settings', [{ column: 'key', value: key }]).data;
}

function readJsonSetting(key, { sensitive = false } = {}) {
  const row = getSetting(key);

  if (!row?.value) {
    return null;
  }

  try {
    return JSON.parse(sensitive ? decryptSensitiveValue(row.value) : row.value);
  } catch (_error) {
    return null;
  }
}

function toConnectionSummary(connection) {
  if (!connection) {
    return {
      provider: 'OneDrive',
      connected: false,
      status: 'not_connected'
    };
  }

  return {
    provider: 'OneDrive',
    connected: true,
    status: 'connected',
    connectedAt: connection.connectedAt,
    expiresAt: connection.expiresAt,
    scope: connection.scope,
    account: connection.account,
    drive: connection.drive
  };
}

async function requestMicrosoftToken(code) {
  const config = getMicrosoftIntegrationConfig();
  const response = await fetch(getTokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: getRedirectUri()
    })
  });

  const payload = await response.json();

  if (!response.ok) {
    const details = payload.error_description || payload.error || 'Token exchange failed.';
    throw createError(`Microsoft token exchange failed: ${details}`, 502);
  }

  return payload;
}

async function refreshMicrosoftToken(refreshToken) {
  const config = getMicrosoftIntegrationConfig();
  const response = await fetch(getTokenEndpoint(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
      redirect_uri: getRedirectUri(),
      scope: config.scopes
    })
  });

  const payload = await response.json();

  if (!response.ok) {
    const details = payload.error_description || payload.error || 'Refresh token exchange failed.';
    throw createError(`Microsoft token refresh failed: ${details}`, 502);
  }

  return payload;
}

function updateStoredConnection(patch) {
  const current = getConnectionRecord();

  if (!current) {
    throw createError('OneDrive is not connected yet.', 409);
  }

  setSetting(CONNECTION_SETTING_KEY, {
    ...current,
    ...patch
  }, { sensitive: true });

  return getConnectionRecord();
}

function ensureConnection() {
  requireOneDriveConfig();

  const connection = getConnectionRecord();

  if (!connection?.refreshToken && !connection?.accessToken) {
    throw createError('OneDrive is not connected yet.', 409);
  }

  return connection;
}

function shouldRefreshConnection(connection) {
  if (!connection?.accessToken) {
    return true;
  }

  if (!connection?.expiresAt) {
    return true;
  }

  return Date.parse(connection.expiresAt) - Date.now() <= 60 * 1000;
}

async function getValidAccessToken() {
  const connection = ensureConnection();

  if (!shouldRefreshConnection(connection)) {
    return connection.accessToken;
  }

  if (!connection.refreshToken) {
    throw createError('OneDrive connection is missing a refresh token. Reconnect the account and try again.', 409);
  }

  const tokenPayload = await refreshMicrosoftToken(connection.refreshToken);

  updateStoredConnection({
    accessToken: tokenPayload.access_token,
    refreshToken: tokenPayload.refresh_token || connection.refreshToken,
    expiresAt: new Date(Date.now() + Number(tokenPayload.expires_in || 0) * 1000).toISOString(),
    scope: tokenPayload.scope || connection.scope
  });

  return tokenPayload.access_token;
}

async function graphRequest(pathname, options = {}) {
  const accessToken = await getValidAccessToken();
  const headers = {
    Authorization: `Bearer ${accessToken}`,
    ...(options.headers || {})
  };

  const response = await fetch(getGraphUrl(pathname), {
    ...options,
    headers
  });

  if (response.status === 204) {
    return null;
  }

  const isJson = String(response.headers.get('content-type') || '').includes('application/json');
  const payload = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const message = payload?.error?.message || payload?.error_description || payload || `Graph API returned ${response.status}`;
    throw createError(`Microsoft Graph request failed: ${message}`, response.status >= 500 ? 502 : response.status);
  }

  return payload;
}

function normalizeDrivePath(input = '') {
  return String(input || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/')
    .replace(/\/+$/, '');
}

function encodeDrivePath(input = '') {
  return normalizeDrivePath(input)
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function buildChildrenEndpoint({ itemId, path }) {
  if (itemId) {
    return `/me/drive/items/${encodeURIComponent(itemId)}/children?$expand=thumbnails`;
  }

  const normalizedPath = normalizeDrivePath(path);
  if (!normalizedPath) {
    return '/me/drive/root/children?$expand=thumbnails';
  }

  return `/me/drive/root:/${encodeDrivePath(normalizedPath)}:/children?$expand=thumbnails`;
}

function normalizeSearchTerm(value = '') {
  return String(value || '').trim().replace(/\s+/g, ' ').slice(0, 120);
}

function buildSearchEndpoint({ search, path }) {
  const query = normalizeSearchTerm(search);
  if (!query) return '';
  const escaped = query.replaceAll("'", "''");
  const normalizedPath = normalizeDrivePath(path);
  const base = normalizedPath
    ? `/me/drive/root:/${encodeDrivePath(normalizedPath)}:`
    : '/me/drive/root';
  return `${base}/search(q='${encodeURIComponent(escaped)}')?$expand=thumbnails`;
}

function buildUploadContentEndpoint({ parentItemId, parentPath, fileName }) {
  const encodedName = encodeURIComponent(String(fileName || '').trim());
  const normalizedPath = normalizeDrivePath(parentPath);

  if (parentItemId) {
    return `/me/drive/items/${encodeURIComponent(parentItemId)}:/${encodedName}:/content`;
  }

  if (!normalizedPath) {
    return `/me/drive/root:/${encodedName}:/content`;
  }

  return `/me/drive/root:/${encodeDrivePath(`${normalizedPath}/${fileName}`)}:/content`;
}

function buildUploadSessionEndpoint({ parentItemId, parentPath, fileName }) {
  const encodedName = encodeURIComponent(String(fileName || '').trim());
  const normalizedPath = normalizeDrivePath(parentPath);

  if (parentItemId) {
    return `/me/drive/items/${encodeURIComponent(parentItemId)}:/${encodedName}:/createUploadSession`;
  }

  if (!normalizedPath) {
    return `/me/drive/root:/${encodedName}:/createUploadSession`;
  }

  return `/me/drive/root:/${encodeDrivePath(`${normalizedPath}/${fileName}`)}:/createUploadSession`;
}

function requireString(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw createError(`${field} is required.`);
  }

  return value.trim();
}

function decodeBase64Content(contentBase64) {
  try {
    return Buffer.from(contentBase64, 'base64');
  } catch (_error) {
    throw createError('contentBase64 must be valid base64.', 400);
  }
}

function toDriveItemSummary(item) {
  return {
    id: item.id,
    name: item.name,
    size: item.size,
    webUrl: item.webUrl,
    createdDateTime: item.createdDateTime,
    lastModifiedDateTime: item.lastModifiedDateTime,
    eTag: item.eTag,
    cTag: item.cTag,
    parentReference: item.parentReference,
    folder: item.folder || null,
    file: item.file || null,
    image: item.image || null,
    thumbnails: item.thumbnails || [],
    fileSystemInfo: item.fileSystemInfo || null
  };
}

export async function listOneDriveItems({ itemId = '', path = '', search = '' } = {}) {
  const normalizedSearch = normalizeSearchTerm(search);
  const endpoint = normalizedSearch ? buildSearchEndpoint({ search: normalizedSearch, path }) : buildChildrenEndpoint({ itemId, path });
  const payload = await graphRequest(endpoint);

  return {
    location: {
      itemId: itemId || null,
      path: normalizeDrivePath(path) || '/',
      search: normalizedSearch || null
    },
    items: Array.isArray(payload?.value) ? payload.value.map(toDriveItemSummary) : []
  };
}

// Photographer review media may be staged before the app-only Microsoft Graph
// credentials are configured. Reuse the connected OneDrive session for reads
// when one exists; callers can still fall back to the app-only storage adapter.
export async function getOneDrivePreviewReference(driveId, itemId) {
  if (!getOneDriveConnection()) return null;
  const endpoint = `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}?select=id,name,@microsoft.graph.downloadUrl`;
  const item = await graphRequest(endpoint);
  return item?.['@microsoft.graph.downloadUrl'] || null;
}

export async function getOneDriveThumbnailSets(driveId, itemId) {
  if (!getOneDriveConnection()) return [];
  const endpoint = `/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(itemId)}/thumbnails`;
  const payload = await graphRequest(endpoint);
  return Array.isArray(payload?.value) ? payload.value : [];
}

export async function uploadOneDriveSmallFile({
  fileName,
  contentBase64,
  contentType = 'application/octet-stream',
  parentPath = '',
  parentItemId = ''
}) {
  const resolvedFileName = requireString(fileName, 'fileName');
  const resolvedContentBase64 = requireString(contentBase64, 'contentBase64');
  const body = decodeBase64Content(resolvedContentBase64);
  const maxDirectUploadBytes = 250 * 1024 * 1024;

  if (body.byteLength > maxDirectUploadBytes) {
    throw createError('Direct upload supports files up to 250 MB. Use an upload session for larger files.', 400);
  }

  const payload = await graphRequest(
    buildUploadContentEndpoint({ parentItemId, parentPath, fileName: resolvedFileName }),
    {
      method: 'PUT',
      headers: { 'Content-Type': contentType || 'application/octet-stream' },
      body
    }
  );

  createSyncJob({
    source: 'OneDrive',
    status: 'completed',
    tone: 'blue',
    title: 'OneDrive upload completed',
    detail: `${resolvedFileName} was uploaded to OneDrive.`,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    processedCount: 1
  });

  return {
    item: toDriveItemSummary(payload)
  };
}

export async function createOneDriveUploadSession({
  fileName,
  parentPath = '',
  parentItemId = '',
  conflictBehavior = 'replace'
}) {
  const resolvedFileName = requireString(fileName, 'fileName');
  const payload = await graphRequest(
    buildUploadSessionEndpoint({ parentItemId, parentPath, fileName: resolvedFileName }),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        item: {
          '@microsoft.graph.conflictBehavior': conflictBehavior,
          name: resolvedFileName
        }
      })
    }
  );

  return {
    uploadUrl: payload.uploadUrl,
    expirationDateTime: payload.expirationDateTime,
    nextExpectedRanges: payload.nextExpectedRanges || []
  };
}

export async function uploadOneDriveSessionChunk({
  uploadUrl,
  contentBase64,
  start,
  end,
  total
}) {
  const resolvedUploadUrl = requireString(uploadUrl, 'uploadUrl');
  const resolvedContentBase64 = requireString(contentBase64, 'contentBase64');
  const chunk = decodeBase64Content(resolvedContentBase64);
  const numericStart = Number(start);
  const numericEnd = Number(end);
  const numericTotal = Number(total);

  if (![numericStart, numericEnd, numericTotal].every((value) => Number.isInteger(value) && value >= 0)) {
    throw createError('start, end, and total must be non-negative integers.');
  }

  if (numericEnd < numericStart) {
    throw createError('end must be greater than or equal to start.');
  }

  if (numericEnd >= numericTotal) {
    throw createError('end must be less than total.');
  }

  if (chunk.byteLength !== (numericEnd - numericStart + 1)) {
    throw createError('Chunk size does not match the provided byte range.');
  }

  const response = await fetch(resolvedUploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Length': String(chunk.byteLength),
      'Content-Range': `bytes ${numericStart}-${numericEnd}/${numericTotal}`
    },
    body: chunk
  });

  const isJson = String(response.headers.get('content-type') || '').includes('application/json');
  const payload = isJson ? await response.json() : await response.text();

  if (!response.ok) {
    const message = payload?.error?.message || payload || `Upload session returned ${response.status}`;
    throw createError(`Microsoft upload session failed: ${message}`, response.status >= 500 ? 502 : response.status);
  }

  if (response.status === 202) {
    return {
      completed: false,
      nextExpectedRanges: payload.nextExpectedRanges || []
    };
  }

  createSyncJob({
    source: 'OneDrive',
    status: 'completed',
    tone: 'blue',
    title: 'OneDrive large upload completed',
    detail: payload?.name ? `${payload.name} finished uploading to OneDrive.` : 'A large file finished uploading to OneDrive.',
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    processedCount: 1
  });

  return {
    completed: true,
    item: toDriveItemSummary(payload)
  };
}

async function requestMicrosoftProfile(accessToken) {
  const headers = { Authorization: `Bearer ${accessToken}` };

  const [profileResponse, driveResponse] = await Promise.all([
    fetch(getGraphUrl('/me?$select=displayName,userPrincipalName'), { headers }),
    fetch(getGraphUrl('/me/drive?$select=id,driveType,webUrl'), { headers })
  ]);

  const [profilePayload, drivePayload] = await Promise.all([
    profileResponse.json(),
    driveResponse.json()
  ]);

  if (!profileResponse.ok) {
    const details = profilePayload.error?.message || 'Unable to read Microsoft profile.';
    throw createError(`Microsoft Graph profile request failed: ${details}`, 502);
  }

  if (!driveResponse.ok) {
    const details = drivePayload.error?.message || 'Unable to read OneDrive details.';
    throw createError(`Microsoft Graph drive request failed: ${details}`, 502);
  }

  return {
    account: {
      displayName: profilePayload.displayName || 'Microsoft user',
      email: profilePayload.userPrincipalName || ''
    },
    drive: {
      id: drivePayload.id,
      driveType: drivePayload.driveType,
      webUrl: drivePayload.webUrl
    }
  };
}

function buildFrontendRedirect(result, message = '') {
  const url = new URL(env.frontendUrl);
  url.searchParams.set('onedrive', result);

  if (message) {
    url.searchParams.set('message', message);
  }

  return url.toString();
}

export function getOneDriveFailureRedirect(message) {
  return buildFrontendRedirect('error', message);
}

export function getOneDriveConnection() {
  const row = getSetting(CONNECTION_SETTING_KEY);
  return { ...toConnectionSummary(getConnectionRecord()), credentialStorage: getSensitiveStorageStatus(row?.value) };
}

export async function ensureOneDriveFolderPath(segments = []) {
  if (!Array.isArray(segments) || !segments.length) throw createError('At least one folder segment is required.');
  let parentItemId = '';
  const folders = [];

  for (const rawSegment of segments) {
    const name = sanitizeOneDriveName(rawSegment, { fallbackPrefix: 'Folder' });
    let listing = await listOneDriveItems({ itemId: parentItemId });
    let folder = listing.items.find((item) => item.folder && item.name.toLowerCase() === name.toLowerCase());
    let created = false;

    if (!folder) {
      try {
        const payload = await graphRequest(buildChildrenEndpoint({ itemId: parentItemId, path: '' }), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'fail' })
        });
        folder = toDriveItemSummary(payload);
        created = true;
      } catch (error) {
        if (error.status !== 409) throw error;
        listing = await listOneDriveItems({ itemId: parentItemId });
        folder = listing.items.find((item) => item.folder && item.name.toLowerCase() === name.toLowerCase());
        if (!folder) throw error;
      }
    }

    folders.push({ ...folder, created });
    parentItemId = folder.id;
  }

  return { path: segments.join('/'), folders };
}

export function getOneDriveAuthorizeUrl() {
  requireOneDriveConfig();
  const config = getMicrosoftIntegrationConfig();

  const state = crypto.randomBytes(24).toString('hex');
  setSetting(STATE_SETTING_KEY, { state, createdAt: new Date().toISOString() });

  const url = new URL(getAuthorizeEndpoint());
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', getRedirectUri());
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', config.scopes);
  url.searchParams.set('state', state);

  return url.toString();
}

export async function completeOneDriveAuthorization({ code, state, error, errorDescription }) {
  if (error) {
    return buildFrontendRedirect('error', errorDescription || error);
  }

  if (!code || !state) {
    throw createError('Missing OneDrive authorization code or state.', 400);
  }

  const pendingState = readJsonSetting(STATE_SETTING_KEY);

  if (!pendingState?.state || pendingState.state !== state) {
    throw createError('OneDrive sign-in state did not match. Please try connecting again.', 400);
  }

  const tokenPayload = await requestMicrosoftToken(code);
  const microsoftProfile = await requestMicrosoftProfile(tokenPayload.access_token);
  const expiresAt = new Date(Date.now() + Number(tokenPayload.expires_in || 0) * 1000).toISOString();

  setSetting(CONNECTION_SETTING_KEY, {
    provider: 'OneDrive',
    connectedAt: new Date().toISOString(),
    expiresAt,
    scope: tokenPayload.scope,
    accessToken: tokenPayload.access_token,
    refreshToken: tokenPayload.refresh_token || '',
    account: microsoftProfile.account,
    drive: microsoftProfile.drive
  }, { sensitive: true });

  deleteSetting(STATE_SETTING_KEY);

  createSyncJob({
    source: 'OneDrive',
    status: 'completed',
    tone: 'blue',
    title: 'OneDrive connected',
    detail: `${microsoftProfile.account.displayName} connected a OneDrive workspace.`,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    processedCount: 1
  });

  return buildFrontendRedirect('connected');
}

export function disconnectOneDrive() {
  const current = getConnectionRecord();

  deleteSetting(CONNECTION_SETTING_KEY);
  deleteSetting(STATE_SETTING_KEY);

  createSyncJob({
    source: 'OneDrive',
    status: 'completed',
    tone: 'amber',
    title: 'OneDrive disconnected',
    detail: current?.account?.displayName
      ? `${current.account.displayName} disconnected the OneDrive workspace.`
      : 'The OneDrive workspace connection was removed.',
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    processedCount: 0
  });

  return { disconnected: true };
}

export function migrateOneDriveConnectionSecrets() {
  const row = getSetting(CONNECTION_SETTING_KEY);
  if (!row?.value) return { migrated: 0, credentialStorage: getSensitiveStorageStatus('') };
  if (!getSensitiveStorageStatus(row.value).needsMigration) return { migrated: 0, credentialStorage: getSensitiveStorageStatus(row.value) };
  const connection = readJsonSetting(CONNECTION_SETTING_KEY);
  if (!connection) throw createError('The stored OneDrive connection could not be migrated.', 500);
  setSetting(CONNECTION_SETTING_KEY, connection, { sensitive: true });
  return { migrated: 1, credentialStorage: getSensitiveStorageStatus(getSetting(CONNECTION_SETTING_KEY)?.value) };
}
