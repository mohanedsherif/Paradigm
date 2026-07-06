async function requestJson(pathname, options) {
  const response = await fetch(pathname, options);

  if (!response.ok) {
    let errorMessage = `Request failed: ${response.status}`;

    try {
      const errorPayload = await response.json();
      errorMessage = errorPayload.error || errorMessage;
    } catch (_error) {
      // Ignore invalid error payloads and fall back to the status code.
    }

    throw new Error(errorMessage);
  }

  return response.json();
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
