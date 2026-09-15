import assert from 'node:assert/strict';
import test from 'node:test';

process.env.NODE_ENV = 'test';
process.env.MICROSOFT_TENANT_ID = 'tenant';
process.env.MICROSOFT_CLIENT_ID = 'client';
process.env.MICROSOFT_CLIENT_SECRET = 'secret';
process.env.MICROSOFT_DRIVE_ID = 'test-drive';
process.env.MICROSOFT_ROOT_FOLDER_NAME = 'Paradigm-Studio';
process.env.ONEDRIVE_MAX_RETRIES = '0';

const { searchOneDriveMedia } = await import('../services/oneDriveMediaSearch.service.js');

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function graphItem(overrides) {
  return {
    id: 'item',
    name: 'item',
    size: 0,
    webUrl: '',
    createdDateTime: '2026-07-20T10:00:00Z',
    lastModifiedDateTime: '2026-07-20T10:00:00Z',
    parentReference: { driveId: 'test-drive', id: 'parent', path: '/drive/root:/Paradigm-Studio' },
    ...overrides
  };
}

test('OneDrive media search falls back to typo-tolerant nested browsing when Graph search is empty', async () => {
  const requestedUrls = [];
  const fetchImpl = async (url) => {
    const textUrl = String(url);
    requestedUrls.push(textUrl);

    if (textUrl.includes('login.microsoftonline.com')) {
      return jsonResponse({ access_token: 'token', expires_in: 3600 });
    }
    if (textUrl.endsWith('/drives/test-drive')) {
      return jsonResponse({ id: 'test-drive', name: 'Studio Drive' });
    }
    if (textUrl.includes("/root/search(q='poduim')")) {
      return jsonResponse({ value: [] });
    }
    if (textUrl.includes('/root:/Paradigm-Studio:/children')) {
      return jsonResponse({
        value: [
          graphItem({
            id: 'event-folder',
            name: 'CairoICT_2026-07-20_NewCairo_Event',
            folder: {},
            parentReference: { driveId: 'test-drive', id: 'root', path: '/drive/root:/Paradigm-Studio' }
          })
        ]
      });
    }
    if (textUrl.includes('/items/event-folder/children')) {
      return jsonResponse({
        value: [
          graphItem({
            id: 'podium-folder',
            name: 'Podium',
            folder: {},
            parentReference: { driveId: 'test-drive', id: 'event-folder', path: '/drive/root:/Paradigm-Studio/CairoICT_2026-07-20_NewCairo_Event' }
          })
        ]
      });
    }
    if (textUrl.includes('/items/podium-folder/children')) {
      return jsonResponse({
        value: [
          graphItem({
            id: 'podium-v2',
            name: 'podium_final_v2.jpg',
            size: 2048,
            file: { mimeType: 'image/jpeg' },
            parentReference: { driveId: 'test-drive', id: 'podium-folder', path: '/drive/root:/Paradigm-Studio/CairoICT_2026-07-20_NewCairo_Event/Podium' }
          })
        ]
      });
    }

    return jsonResponse({ value: [] });
  };

  const result = await searchOneDriveMedia({ q: 'poduim', limit: 10, fetchImpl });

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].id, 'podium-v2');
  assert.equal(result.items[0].name, 'podium_final_v2.jpg');
  assert.equal(result.items[0].previewUrl, '/api/onedrive/items/test-drive/podium-v2/preview');
  assert.equal(result.items[0].downloadUrl, '/api/onedrive/items/test-drive/podium-v2/download');
  assert.ok(requestedUrls.some((url) => url.includes("/root/search(q='poduim')")));
  assert.ok(requestedUrls.some((url) => url.includes('/root:/Paradigm-Studio:/children')));
});

test('OneDrive media items expose original preview while keeping thumbnail lightweight', async () => {
  const fetchImpl = async (url) => {
    const textUrl = String(url);

    if (textUrl.includes('login.microsoftonline.com')) {
      return jsonResponse({ access_token: 'token', expires_in: 3600 });
    }
    if (textUrl.endsWith('/drives/test-drive')) {
      return jsonResponse({ id: 'test-drive', name: 'Studio Drive' });
    }
    if (textUrl.includes('/root:/Paradigm-Studio:/children')) {
      return jsonResponse({
        value: [
          graphItem({
            id: 'photo-1',
            name: 'podium.jpg',
            size: 4096,
            file: { mimeType: 'image/jpeg' },
            '@microsoft.graph.downloadUrl': 'https://download.example/original.jpg',
            thumbnails: [{
              small: { url: 'https://thumb.example/small.jpg' },
              medium: { url: 'https://thumb.example/medium.jpg' },
              large: { url: 'https://thumb.example/large.jpg' }
            }]
          })
        ]
      });
    }

    return jsonResponse({ value: [] });
  };

  const result = await searchOneDriveMedia({ limit: 10, fetchImpl });

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].thumbnailUrl, 'https://thumb.example/medium.jpg');
  assert.equal(result.items[0].previewUrl, 'https://download.example/original.jpg');
  assert.equal(result.items[0].downloadUrl, 'https://download.example/original.jpg');
});
