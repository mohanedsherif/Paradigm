import assert from 'node:assert/strict';
import express from 'express';
import test from 'node:test';
import authRoutes from '../routes/auth.routes.js';

function startServer() {
  const app = express();
  app.use(express.json());
  app.use('/api', authRoutes);
  const server = app.listen(0, '127.0.0.1');
  return new Promise((resolve, reject) => {
    server.once('listening', () => resolve(server));
    server.once('error', reject);
  });
}

test('logout clears browser auth cookies even without an authenticated session', async () => {
  const server = await startServer();
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${origin}/api/auth/logout`, { method: 'POST' });
    const cookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [response.headers.get('set-cookie')].filter(Boolean);

    assert.equal(response.status, 200);
    assert.ok(cookies.some((cookie) => cookie.startsWith('paradigm_session=') && /Max-Age=0/i.test(cookie)));
    assert.ok(cookies.some((cookie) => cookie.startsWith('paradigm_csrf=') && /Max-Age=0/i.test(cookie)));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
