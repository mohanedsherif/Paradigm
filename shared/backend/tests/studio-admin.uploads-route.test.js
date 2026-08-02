import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-studio-admin-uploads-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const app = (await import('../../../app/backend/app.js')).default;

let server;
let baseUrl;

async function login(username, password) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(response.status, 201);
  return response.headers.get('set-cookie').split(';')[0];
}

test('studio admin upload activity route is readable by Studio Admin only', async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const studioAdminCookie = await login('studio.admin', 'studioadmin123');
  const allowed = await fetch(`${baseUrl}/api/studio-admin/uploads`, { headers: { cookie: studioAdminCookie } });
  assert.equal(allowed.status, 200);
  const payload = await allowed.json();
  assert.ok(Array.isArray(payload.data));

  const accountManagerCookie = await login('account.manager', 'account123');
  const denied = await fetch(`${baseUrl}/api/studio-admin/uploads`, { headers: { cookie: accountManagerCookie } });
  assert.equal(denied.status, 403);
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  fs.rmSync(databaseFile, { force: true });
});
