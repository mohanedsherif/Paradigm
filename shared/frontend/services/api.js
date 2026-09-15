function resolveApiBaseUrl() {
  if (import.meta.env.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '');
  }
  // Use the serving origin by default. In development Vite proxies `/api` to
  // the backend; production can opt into a separate API origin explicitly.
  return '';
}

const API_BASE_URL = resolveApiBaseUrl();
let authToken = '';
let csrfToken = '';
const portalResponseCache = new Map();
const PORTAL_CACHE_TTL_MS = 15_000;

export function getAuthToken() {
  return authToken;
}

export function resolveApiAssetUrl(pathname) {
  if (!pathname) return '';
  if (/^https?:\/\//i.test(pathname)) return pathname;
  return `${API_BASE_URL}${pathname}`;
}

export function setAuthToken(token) {
  authToken = token || '';
  if (!authToken) {
    csrfToken = '';
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('paradigm.authToken');
      } catch (_error) {
        // Storage can be unavailable in hardened/private browser contexts.
      }
    }
  }
  // Portal responses are scoped to the authenticated user, even when the
  // browser session is carried by an HttpOnly cookie rather than this token.
  // Clearing on every auth transition prevents a subsequent user from
  // receiving the previous user's cached private response for the same path.
  portalResponseCache.clear();
}

async function requestJson(pathname, options = {}) {
  const token = getAuthToken();
  const headers = {
    ...(options.headers || {})
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  if (csrfToken && !['GET', 'HEAD'].includes(String(options.method || 'GET').toUpperCase())) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  const response = await fetch(`${API_BASE_URL}${pathname}`, { ...options, headers, credentials: 'include' });
  csrfToken = response.headers.get('X-CSRF-Token') || csrfToken;

  if (!response.ok) {
    if (response.status === 401) {
      setAuthToken('');

      const isPublicPhotographerUpload = typeof window !== 'undefined'
        && window.location.pathname.startsWith('/photographer-upload/');
      if (typeof window !== 'undefined' && !isPublicPhotographerUpload && window.location.pathname !== '/login') {
        window.sessionStorage.setItem('paradigm.returnTo', `${window.location.pathname}${window.location.search}${window.location.hash}`);
        window.location.assign('/login');
      }
    }

    let errorMessage = `Request failed: ${response.status}`;

    let errorPayload = null;
    try {
      errorPayload = await response.json();
    } catch (_error) {
      // Ignore invalid error payloads and fall back to the status code.
    }

    errorMessage = errorPayload?.error || errorMessage;
    const requestError = new Error(errorMessage);
    requestError.code = errorPayload?.code || `HTTP_${response.status}`;
    requestError.details = errorPayload?.details;
    requestError.status = response.status;
    throw requestError;
  }

  return response.json();
}

export function login(email, password, rememberMe = false) {
  invalidatePortalCache();
  return requestJson('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, rememberMe })
  });
}

export function refreshAuthSession() {
  return requestJson('/api/auth/refresh', { method: 'POST' });
}

export function getCurrentUser() {
  return requestJson('/api/auth/me');
}

export function logout() {
  invalidatePortalCache();
  return requestJson('/api/auth/logout', {
    method: 'POST'
  });
}

export function getPreferences() { return requestJson('/api/me/preferences'); }
export function patchPreferences(payload) { return requestJson('/api/me/preferences', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }); }
export function getNotifications(params = {}) { const query = new URLSearchParams(params).toString(); return requestJson(`/api/notifications${query ? `?${query}` : ''}`); }
export function getNotificationUnreadCount() { return requestJson('/api/notifications/unread-count'); }
export function postNotificationAction(pathname) { return requestJson(`/api/notifications/${pathname}`, { method: 'POST' }); }
export function deleteNotification(id) { return requestJson(`/api/notifications/${id}`, { method: 'DELETE' }); }

export function getAnnouncements(params = {}) {
  const query = new URLSearchParams(params).toString();
  return requestJson(`/api/announcements${query ? `?${query}` : ''}`);
}

export function getManagedAnnouncements(params = {}) {
  const query = new URLSearchParams(params).toString();
  return requestJson(`/api/announcements/manage${query ? `?${query}` : ''}`);
}

export function getAnnouncementAudienceOptions() {
  return requestJson('/api/announcements/audience-options');
}

export function previewAnnouncementAudience(payload) {
  return requestJson('/api/announcements/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function createAnnouncement(payload) {
  return requestJson('/api/announcements', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function getAnnouncement(id) {
  return requestJson(`/api/announcements/${encodeURIComponent(id)}`);
}

export function getAnnouncementAnalytics(id, pending = false) {
  return requestJson(`/api/announcements/${encodeURIComponent(id)}/analytics${pending ? '?pending=true' : ''}`);
}

export function postAnnouncementAction(id, action) {
  return requestJson(`/api/announcements/${encodeURIComponent(id)}/${encodeURIComponent(action)}`, { method: 'POST' });
}

export function getPortalDashboard(portal) {
  return requestJson(`/api/${portal}/dashboard`);
}

export function getPortalResource(pathname, { forceRefresh = false } = {}) {
  const cacheKey = String(pathname || '');
  const cached = portalResponseCache.get(cacheKey);
  const now = Date.now();

  if (!forceRefresh && cached && now - cached.createdAt < PORTAL_CACHE_TTL_MS) {
    return cached.promise;
  }

  const promise = requestJson(`/api/${pathname}`)
    .catch((error) => {
      portalResponseCache.delete(cacheKey);
      throw error;
    });
  portalResponseCache.set(cacheKey, { createdAt: now, promise });
  return promise;
}

export function getSystemLogs(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')).toString();
  return requestJson(`/api/super-admin/system/logs${query ? `?${query}` : ''}`);
}

export function getSystemLogSummary() { return requestJson('/api/super-admin/system/logs/summary'); }
export function getSystemLogDetails(logId) { return requestJson(`/api/super-admin/system/logs/${encodeURIComponent(logId)}`); }
export function getSystemLogExportUrl(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')).toString();
  return `${API_BASE_URL}/api/super-admin/system/logs/export${query ? `?${query}` : ''}`;
}

export function getSystemQueue(params = {}) { const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== '')).toString(); return requestJson(`/api/super-admin/system/queue${query ? `?${query}` : ''}`); }
export function getSystemQueueSummary() { return requestJson('/api/super-admin/system/queue/summary'); }
export function getSystemQueueJob(jobId) { return requestJson(`/api/super-admin/system/queue/${encodeURIComponent(jobId)}`); }
export function retrySystemQueueJob(jobId) { return requestJson(`/api/super-admin/system/queue/${encodeURIComponent(jobId)}/retry`, { method: 'POST' }); }
export function cancelSystemQueueJob(jobId) { return requestJson(`/api/super-admin/system/queue/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' }); }

function invalidatePortalCache() {
  portalResponseCache.clear();
}

export function postPortalResource(pathname, payload = {}) {
  return requestJson(`/api/${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).finally(invalidatePortalCache);
}

export function patchPortalResource(pathname, payload = {}) {
  return requestJson(`/api/${pathname}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).finally(invalidatePortalCache);
}

export function putPortalResource(pathname, payload = {}) {
  return requestJson(`/api/${pathname}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  }).finally(invalidatePortalCache);
}

export function deletePortalResource(pathname) {
  return requestJson(`/api/${pathname}`, {
    method: 'DELETE'
  }).finally(invalidatePortalCache);
}

export function getHealth() {
  return requestJson('/api/health');
}

export function getMessage() {
  return requestJson('/api/message');
}

export function getMediaWorkspace() {
  return requestJson('/api/media/workspace');
}

export function searchOneDriveMedia(params = {}) {
  const search = new URLSearchParams();

  ['q', 'folderId', 'folderPath', 'category', 'date', 'dateFrom', 'dateTo', 'month', 'phase', 'mediaGroup', 'mediaType', 'approvalStatus', 'designVersion', 'page', 'limit', 'cursor'].forEach((key) => {
    if (params[key] !== undefined && params[key] !== null && String(params[key]).trim() !== '') {
      search.set(key, params[key]);
    }
  });

  const query = search.toString();
  return requestJson(`/api/onedrive/search${query ? `?${query}` : ''}`);
}

export function searchSemanticMedia(payload = {}) {
  return requestJson('/api/media/search/semantic', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function verifyTwoFactor(challengeId, code) {
  invalidatePortalCache();
  return requestJson('/api/auth/2fa/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ challengeId, code })
  });
}

export function createMediaAccessLinks(mediaId) {
  return requestJson(`/api/media/${encodeURIComponent(mediaId)}/access-links`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
}

export function createOneDriveShareLink(driveId, itemId) {
  return requestJson(`/api/onedrive/items/${encodeURIComponent(driveId)}/${encodeURIComponent(itemId)}/share-link`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  });
}

export function getOneDriveAuthorizeUrl() {
  return requestJson('/api/integrations/onedrive/authorize-url');
}

export function disconnectOneDrive() {
  return requestJson('/api/integrations/onedrive', {
    method: 'DELETE'
  });
}

export function listOneDriveFiles(params = {}) {
  const search = new URLSearchParams();

  if (params.itemId) search.set('itemId', params.itemId);
  if (params.path) search.set('path', params.path);
  if (params.search) search.set('search', params.search);

  const query = search.toString();
  return requestJson(`/api/integrations/onedrive/files${query ? `?${query}` : ''}`);
}

export function uploadOneDriveSmallFile(payload) {
  return requestJson('/api/integrations/onedrive/files/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function createOneDriveUploadSession(payload) {
  return requestJson('/api/integrations/onedrive/files/upload-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function uploadOneDriveSessionChunk(payload) {
  return requestJson('/api/integrations/onedrive/files/upload-session', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function createFolder(payload) {
  return requestJson('/api/media/folders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function updateFolder(folderId, payload) {
  return requestJson(`/api/media/folders/${encodeURIComponent(folderId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function createAsset(payload) {
  return requestJson('/api/media/assets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function updateAsset(assetId, payload) {
  return requestJson(`/api/media/assets/${encodeURIComponent(assetId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function updateAssetTags(assetId, tags) {
  return requestJson(`/api/media/assets/${encodeURIComponent(assetId)}/tags`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tags })
  });
}

export function createSyncJob(payload) {
  return requestJson('/api/media/sync-jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

export function getOnboardingProgress() { return requestJson('/api/me/onboarding'); }
export function startOnboardingGuide(guideKey, payload = {}) {
  return requestJson(`/api/me/onboarding/${encodeURIComponent(guideKey)}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
}
export function patchOnboardingProgress(guideKey, payload = {}) {
  return requestJson(`/api/me/onboarding/${encodeURIComponent(guideKey)}/progress`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
}
export function completeOnboardingGuide(guideKey, payload = {}) {
  return requestJson(`/api/me/onboarding/${encodeURIComponent(guideKey)}/complete`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
}
export function dismissOnboardingGuide(guideKey, payload = {}) {
  return requestJson(`/api/me/onboarding/${encodeURIComponent(guideKey)}/dismiss`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
}
