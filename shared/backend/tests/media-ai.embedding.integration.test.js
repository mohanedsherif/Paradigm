import test from 'node:test';
import assert from 'node:assert/strict';

const enabled = process.env.RUN_AI_INTEGRATION_TESTS === 'true';
const endpoint = String(process.env.CLIP_EMBEDDING_ENDPOINT || '').replace(/\/+$/, '');
const apiKey = process.env.CLIP_EMBEDDING_API_KEY || '';
const integration = enabled && endpoint && apiKey ? test : test.skip;

async function post(path, body, key = apiKey) {
  return fetch(`${endpoint}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-API-Key': key },
    body: JSON.stringify(body),
  });
}

function norm(vector) {
  return Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
}

integration('OpenCLIP health reports the configured GPU/model/vector space', async () => {
  const response = await fetch(`${endpoint}/health`);
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.status, 'ok');
  assert.equal(payload.modelName, 'open_clip');
  assert.equal(payload.architecture, 'ViT-L-14');
  assert.equal(payload.pretrained, 'openai');
  assert.equal(payload.embeddingSpace, 'ViT-L-14:openai');
  assert.equal(payload.dimensions, 768);
  assert.ok(['cpu', 'cuda'].includes(payload.device));
});

integration('embedding endpoints enforce API authentication', async () => {
  assert.equal((await post('/embed-text', { text: 'podium' }, 'invalid-key')).status, 401);
  assert.equal((await fetch(`${endpoint}/embed-text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'podium' }),
  })).status, 401);
});

integration('real text and image embeddings are normalized and deterministic', async () => {
  const firstResponse = await post('/embed-text', { text: 'speaker standing behind a podium' });
  const secondResponse = await post('/embed-text', { text: 'speaker standing behind a podium' });
  assert.equal(firstResponse.status, 200);
  assert.equal(secondResponse.status, 200);
  const first = await firstResponse.json();
  const second = await secondResponse.json();
  assert.equal(first.embedding.length, 768);
  assert.ok(Math.abs(norm(first.embedding) - 1) < 1e-4);
  assert.deepEqual(first.embedding, second.embedding);

  // Test fixture only: a valid 1x1 PNG.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const imageResponse = await post('/embed-image', { imageBase64: png, mimeType: 'image/png' });
  assert.equal(imageResponse.status, 200);
  const image = await imageResponse.json();
  assert.equal(image.embedding.length, 768);
  assert.ok(Math.abs(norm(image.embedding) - 1) < 1e-4);
  assert.equal(image.embeddingSpace, first.embeddingSpace);
});

integration('batch, empty input, corrupt image, and SSRF controls behave safely', async () => {
  const batchResponse = await post('/embed-text-batch', { texts: ['podium', 'registration counter'] });
  assert.equal(batchResponse.status, 200);
  const batch = await batchResponse.json();
  assert.equal(batch.count, 2);
  assert.equal(batch.embeddings[0].length, 768);
  assert.equal((await post('/embed-text', { text: '   ' })).status, 400);
  assert.equal((await post('/embed-image', { imageBase64: 'bm90LWFuLWltYWdl', mimeType: 'image/png' })).status, 400);
  assert.equal((await post('/embed-image', { imageUrl: 'http://127.0.0.1/private' })).status, 400);
  assert.equal((await post('/embed-image', { imageUrl: 'https://example.com/image.jpg' })).status, 400);
});
