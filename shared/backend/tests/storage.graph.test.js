import assert from 'node:assert/strict';
import test from 'node:test';

process.env.MICROSOFT_TENANT_ID = 'tenant-test';
process.env.MICROSOFT_CLIENT_ID = 'client-test';
process.env.MICROSOFT_CLIENT_SECRET = 'secret-test';
process.env.MICROSOFT_AUTH_MODE = 'client_secret';

const { getGraphAccessToken, graphRequest } = await import('../services/microsoftGraph.service.js');

function jsonResponse(payload, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        return headers[name.toLowerCase()] || (name.toLowerCase() === 'content-type' ? 'application/json' : '');
      }
    },
    async json() {
      return payload;
    },
    async text() {
      return JSON.stringify(payload);
    }
  };
}

test('client credential token is cached between calls', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    return jsonResponse({ access_token: `token-${calls}`, expires_in: 3600 });
  };

  const first = await getGraphAccessToken({ fetchImpl, forceRefresh: true });
  const second = await getGraphAccessToken({ fetchImpl });

  assert.equal(first, 'token-1');
  assert.equal(second, 'token-1');
  assert.equal(calls, 1);
});

test('graphRequest retries 429 after Retry-After', async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    if (String(url).includes('login.microsoftonline.com')) {
      return jsonResponse({ access_token: 'token-retry', expires_in: 3600 });
    }
    if (calls === 2) return jsonResponse({ error: { message: 'throttled' } }, 429, { 'retry-after': '0' });
    return jsonResponse({ id: 'item-1' });
  };

  await getGraphAccessToken({ fetchImpl, forceRefresh: true });
  const payload = await graphRequest('/drives/drive/items/item', { fetchImpl, maxRetries: 1 });

  assert.equal(payload.id, 'item-1');
  assert.equal(calls, 3);
});
