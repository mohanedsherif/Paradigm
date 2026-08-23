import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

// Regression test: /admin/departments create/edit/delete used to echo the
// request body back with a 200/201 as if it had been persisted, even though
// nothing was ever written and a page refresh would silently show the change
// reverted (see PRODUCTION_READINESS_REVIEW.md finding M7). They must now
// fail with a controlled, honest error instead of a fake success.
const databaseFile = path.join(os.tmpdir(), `paradigm-admin-departments-${process.pid}-${Date.now()}.json`);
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
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')];
  return {
    cookie: cookies.map((value) => value.split(';')[0]).join('; '),
    csrfToken: response.headers.get('x-csrf-token')
  };
}

test('admin departments: list still works, mutations fail honestly instead of faking success, non-super-admin is denied', async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const superAdmin = await login('admin', 'admin123');

  const list = await fetch(`${baseUrl}/api/admin/departments`, { headers: { cookie: superAdmin.cookie } });
  assert.equal(list.status, 200);
  const listPayload = await list.json();
  assert.ok(Array.isArray(listPayload.data) && listPayload.data.length > 0);

  const created = await fetch(`${baseUrl}/api/admin/departments`, {
    method: 'POST',
    headers: { cookie: superAdmin.cookie, 'x-csrf-token': superAdmin.csrfToken, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Marketing', key: 'marketing' })
  });
  assert.equal(created.status, 501);
  const createdPayload = await created.json();
  assert.equal(createdPayload.code, 'DEPARTMENTS_NOT_EDITABLE');

  const updated = await fetch(`${baseUrl}/api/admin/departments/dept-studio`, {
    method: 'PATCH',
    headers: { cookie: superAdmin.cookie, 'x-csrf-token': superAdmin.csrfToken, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Renamed' })
  });
  assert.equal(updated.status, 501);

  const removed = await fetch(`${baseUrl}/api/admin/departments/dept-studio`, {
    method: 'DELETE',
    headers: { cookie: superAdmin.cookie, 'x-csrf-token': superAdmin.csrfToken }
  });
  assert.equal(removed.status, 501);

  // The list must be provably unaffected by the rejected mutations above.
  const listAfter = await fetch(`${baseUrl}/api/admin/departments`, { headers: { cookie: superAdmin.cookie } });
  const listAfterPayload = await listAfter.json();
  assert.deepEqual(listAfterPayload.data, listPayload.data);

  const accountManager = await login('account.manager', 'account123');
  const denied = await fetch(`${baseUrl}/api/admin/departments`, { headers: { cookie: accountManager.cookie } });
  assert.equal(denied.status, 403);
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  fs.rmSync(databaseFile, { force: true });
});
