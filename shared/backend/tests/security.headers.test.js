import assert from 'node:assert/strict';
import test from 'node:test';
import { buildContentSecurityPolicy } from '../middleware/securityHeaders.middleware.js';

test('local development CSP allows same-origin resources and the Vite dev origin', () => {
  const policy = buildContentSecurityPolicy(
    { realDeployment: false, frontendUrl: undefined, publicApiUrl: undefined },
    { devOrigins: ['http://localhost:5173'] }
  );
  assert.match(policy, /default-src 'self'/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /connect-src[^;]*'self'/);
  assert.match(policy, /connect-src[^;]*http:\/\/localhost:5173/);
});

test('production CSP includes the cross-subdomain API origin and drops dev origins', () => {
  const policy = buildContentSecurityPolicy(
    {
      realDeployment: true,
      frontendUrl: 'https://app.paradigm.example',
      publicApiUrl: 'https://api.paradigm.example/api'
    },
    { devOrigins: ['http://localhost:5173'] }
  );
  assert.match(policy, /connect-src[^;]*https:\/\/app\.paradigm\.example/);
  assert.match(policy, /connect-src[^;]*https:\/\/api\.paradigm\.example/);
  assert.doesNotMatch(policy, /localhost/);
});

test('a malformed configured URL is skipped instead of throwing', () => {
  assert.doesNotThrow(() => {
    const policy = buildContentSecurityPolicy({ realDeployment: true, frontendUrl: 'not-a-url', publicApiUrl: '' });
    assert.match(policy, /connect-src 'self'/);
  });
});
