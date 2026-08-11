import fs from 'fs';
import crypto from 'crypto';
import { getMicrosoftStorageConfig } from '../config/env.js';
import { maskIdentifier } from '../utils/storageNaming.js';

const graphJsonHeaders = { 'Content-Type': 'application/json' };
let cachedToken = null;
let inflightTokenPromise = null;

function createStorageError(code, message, status = 500, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  error.details = details;
  return error;
}

function graphBaseUrl(config = getMicrosoftStorageConfig()) {
  return config.graphBaseUrl.replace(/\/+$/, '');
}

function authEndpoint(config = getMicrosoftStorageConfig()) {
  return `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`;
}

function isTokenFresh(token) {
  return token?.accessToken && token.expiresAt - Date.now() > 120_000;
}

function redactGraphMessage(message) {
  return String(message || '')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer [redacted]')
    .replace(/https:\/\/[^\s"]+upload[^\s"]+/gi, '[redacted-upload-url]');
}

async function requestClientSecretToken(config, fetchImpl) {
  const response = await fetchImpl(authEndpoint(config), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      grant_type: 'client_credentials',
      scope: 'https://graph.microsoft.com/.default'
    })
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorText = payload.error_description || payload.error || `Token request failed with ${response.status}`;
    throw createStorageError('STORAGE_AUTH_FAILED', redactGraphMessage(errorText), response.status >= 500 ? 502 : 401);
  }

  return {
    accessToken: payload.access_token,
    expiresAt: Date.now() + Number(payload.expires_in || 3599) * 1000
  };
}

async function requestCertificateToken(config, _fetchImpl) {
  if (!fs.existsSync(config.clientCertificatePath)) {
    throw createStorageError('STORAGE_AUTH_FAILED', 'Configured Microsoft client certificate file was not found.', 500);
  }
  throw createStorageError(
    'STORAGE_AUTH_FAILED',
    'Certificate authentication is configured but this runtime needs a signed client assertion provider before use.',
    501
  );
}

async function requestManagedIdentityToken() {
  throw createStorageError(
    'STORAGE_AUTH_FAILED',
    'Managed identity authentication is configured but no managed identity provider is available in this runtime.',
    501
  );
}

export async function getGraphAccessToken({ fetchImpl = fetch, forceRefresh = false } = {}) {
  const config = getMicrosoftStorageConfig();
  if (!forceRefresh && isTokenFresh(cachedToken)) return cachedToken.accessToken;
  if (!forceRefresh && inflightTokenPromise) return inflightTokenPromise;

  inflightTokenPromise = (async () => {
    try {
      if (config.authMode === 'client_secret') cachedToken = await requestClientSecretToken(config, fetchImpl);
      if (config.authMode === 'certificate') cachedToken = await requestCertificateToken(config, fetchImpl);
      if (config.authMode === 'managed_identity') cachedToken = await requestManagedIdentityToken(config, fetchImpl);
      return cachedToken.accessToken;
    } finally {
      inflightTokenPromise = null;
    }
  })();

  return inflightTokenPromise;
}

function retryDelayMs(response, attempt) {
  const retryAfter = Number(response?.headers?.get?.('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter * 1000;
  const base = Math.min(30_000, 500 * 2 ** attempt);
  return base + crypto.randomInt(0, 250);
}

function isRetryableStatus(status) {
  return [408, 409, 412, 416, 429, 500, 502, 503, 504].includes(Number(status));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function graphRequest(pathname, options = {}) {
  const config = getMicrosoftStorageConfig();
  const fetchImpl = options.fetchImpl || fetch;
  const url = pathname.startsWith('http') ? pathname : `${graphBaseUrl(config)}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
  const startedAt = Date.now();
  const maxRetries = Number(options.maxRetries ?? config.upload.maxRetries);
  let lastError = null;
  let authRetried = false;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const accessToken = await getGraphAccessToken({ fetchImpl });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), Number(options.timeoutMs || config.upload.requestTimeoutMs));

    try {
      const response = await fetchImpl(url, {
        ...options,
        signal: options.signal || controller.signal,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          ...(options.body && !(options.body instanceof Buffer) ? graphJsonHeaders : {}),
          ...(options.headers || {})
        }
      });
      clearTimeout(timeout);

      if (response.status === 204) return null;
      const contentType = String(response.headers.get('content-type') || '');
      const payload = contentType.includes('application/json') ? await response.json().catch(() => ({})) : await response.text();

      if (response.ok) return payload;

      // A cached token can be rejected by Graph before it hits its own expiry
      // (e.g. the client secret was rotated in Entra). Force exactly one
      // re-acquisition and retry before giving up, rather than repeatedly
      // replaying a token Graph has already rejected.
      if (response.status === 401 && !authRetried) {
        authRetried = true;
        cachedToken = null;
        attempt -= 1;
        continue;
      }

      const graphRequestId = response.headers.get('request-id') || response.headers.get('client-request-id') || '';
      const message = redactGraphMessage(payload?.error?.message || payload?.error_description || payload || `Graph returned ${response.status}`);
      const code = response.status === 403 ? 'STORAGE_PERMISSION_DENIED' : response.status === 404 ? 'STORAGE_DRIVE_NOT_FOUND' : 'SYNC_FAILED';
      lastError = createStorageError(code, message, response.status >= 500 ? 502 : response.status, {
        graphStatus: response.status,
        graphRequestId,
        attempt,
        durationMs: Date.now() - startedAt
      });

      if (!isRetryableStatus(response.status) || attempt === maxRetries) throw lastError;
      await sleep(retryDelayMs(response, attempt));
    } catch (error) {
      clearTimeout(timeout);
      if (error.name === 'AbortError') {
        lastError = createStorageError('SYNC_FAILED', 'Microsoft Graph request timed out.', 504, { attempt });
      } else {
        lastError = error.code ? error : createStorageError('SYNC_FAILED', redactGraphMessage(error.message), 502, { attempt });
      }
      if (attempt === maxRetries) throw lastError;
      await sleep(500 + crypto.randomInt(0, 250));
    }
  }

  throw lastError;
}

export function toDriveItemSummary(item = {}) {
  return {
    id: item.id,
    name: item.name,
    size: item.size,
    webUrl: item.webUrl,
    eTag: item.eTag,
    cTag: item.cTag,
    parentReference: item.parentReference,
    folder: item.folder || null,
    file: item.file || null,
    deleted: item.deleted || null
  };
}

export function storageConfigSummary() {
  const config = getMicrosoftStorageConfig();
  return {
    tenantId: maskIdentifier(config.tenantId),
    clientId: maskIdentifier(config.clientId),
    authMode: config.authMode,
    siteHostname: config.siteHostname,
    sitePath: config.sitePath,
    siteId: config.siteId || null,
    driveId: config.driveId || null,
    libraryName: config.libraryName || null,
    rootFolderName: config.rootFolderName,
    graphBaseUrl: config.graphBaseUrl,
    uploadMode: config.upload.mode,
    chunkSizeBytes: config.upload.chunkSizeBytes,
    maxConcurrentUploads: config.upload.maxConcurrentUploads,
    maxRetries: config.upload.maxRetries
  };
}
