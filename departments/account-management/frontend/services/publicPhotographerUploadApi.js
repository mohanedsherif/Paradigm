function apiBaseUrl() {
  if (import.meta.env.VITE_API_BASE_URL) return import.meta.env.VITE_API_BASE_URL;
  if (typeof window === 'undefined') return '';
  const { hostname, port, protocol } = window.location;
  return (['localhost', '127.0.0.1'].includes(hostname) && port === '5173') ? `${protocol}//${hostname}:3002` : '';
}

async function request(path, options = {}) {
  const response = await fetch(`${apiBaseUrl()}${path}`, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(options.headers || {}) },
    credentials: 'omit',
  });
  if (!response.ok) {
    let payload = null;
    try { payload = await response.json(); } catch { /* Safe generic error below. */ }
    throw new Error(payload?.error || `Upload request failed (${response.status}).`);
  }
  return response.status === 204 ? null : response.json().then((payload) => payload?.data ?? payload);
}

function tokenPath(token) {
  return `/api/public/photographer-upload/${encodeURIComponent(token)}`;
}

export const publicPhotographerUploadApi = {
  getContext: (token) => request(tokenPath(token)),
  initializeFile: (token, payload) => request(`${tokenPath(token)}/files`, { method: 'POST', body: JSON.stringify(payload) }),
  reportProgress: (token, mediaFileId, payload) => request(`${tokenPath(token)}/files/${encodeURIComponent(mediaFileId)}/progress`, { method: 'PATCH', body: JSON.stringify(payload) }),
  uploadContent: (token, mediaFileId, contentBase64) => request(`${tokenPath(token)}/files/${encodeURIComponent(mediaFileId)}/content`, { method: 'POST', body: JSON.stringify({ contentBase64 }) }),
  completeFile: (token, mediaFileId, payload) => request(`${tokenPath(token)}/files/${encodeURIComponent(mediaFileId)}/complete`, { method: 'POST', body: JSON.stringify(payload) }),
  submit: (token) => request(`${tokenPath(token)}/submit`, { method: 'POST', body: JSON.stringify({}) }),
};

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Unable to read the selected file.'));
    reader.onload = () => resolve(String(reader.result || '').split(',').pop() || '');
    reader.readAsDataURL(file);
  });
}

export async function sha256File(file) {
  if (!globalThis.crypto?.subtle) return undefined;
  // SubtleCrypto has no streaming digest API. Avoid reading a multi-gigabyte
  // photographer original into browser memory; proxy uploads are hashed by the
  // backend and large resumable uploads retain provider verification evidence.
  if (Number(file?.size || 0) > 128 * 1024 * 1024) return undefined;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function temporaryUploadOffset(uploadUrl, fallback = 0) {
  const response = await fetch(uploadUrl, { method: 'GET', credentials: 'omit' });
  if (!response.ok) throw new Error(`Temporary upload session is unavailable (${response.status}).`);
  const payload = await response.json().catch(() => ({}));
  const range = String(payload.nextExpectedRanges?.[0] || '');
  const match = /^(\d+)-/.exec(range);
  return match ? Number(match[1]) : Math.max(0, Number(fallback) || 0);
}

export async function cancelTemporaryUpload(uploadUrl) {
  const response = await fetch(uploadUrl, { method: 'DELETE', credentials: 'omit' });
  if (!response.ok && response.status !== 404) throw new Error(`Temporary upload cancellation failed (${response.status}).`);
}

export async function uploadTemporaryChunks({ file, uploadUrl, chunkSizeBytes, onProgress, signal, startOffset = 0 }) {
  const chunkSize = Math.max(320 * 1024, Number(chunkSizeBytes) || 5 * 1024 * 1024);
  let uploadedBytes = Math.max(0, Math.min(Number(startOffset) || 0, Number(file.size) || 0));
  let finalPayload = null;
  while (uploadedBytes < file.size) {
    const endExclusive = Math.min(file.size, uploadedBytes + chunkSize);
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Range': `bytes ${uploadedBytes}-${endExclusive - 1}/${file.size}`,
      },
      body: file.slice(uploadedBytes, endExclusive),
      credentials: 'omit',
      signal,
    });
    if (!response.ok) throw new Error(`Temporary upload failed (${response.status}).`);
    finalPayload = await response.json().catch(() => ({}));
    uploadedBytes = endExclusive;
    await onProgress?.(uploadedBytes, file.size);
  }
  return finalPayload || {};
}
