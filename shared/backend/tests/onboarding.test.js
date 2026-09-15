import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-onboarding-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows } = await import('../services/localDatabase.service.js');
const { hashPassword } = await import('../services/password.service.js');
const app = (await import('../../../app/backend/app.js')).default;

const primaryPassword = 'onboarding-primary-pass';
const secondaryPassword = 'onboarding-secondary-pass';

const primaryUser = insertRows('users', {
  username: 'onboarding.primary',
  email: 'onboarding.primary@paradigm.accounts',
  name: 'Onboarding Primary',
  password: hashPassword(primaryPassword),
  role: 'account_manager',
  department: 'account_management',
  disabled: false,
  assignedClientIds: [],
  assignedEventIds: []
}).data[0];

const secondaryUser = insertRows('users', {
  username: 'onboarding.secondary',
  email: 'onboarding.secondary@paradigm.accounts',
  name: 'Onboarding Secondary',
  password: hashPassword(secondaryPassword),
  role: 'account_manager',
  department: 'account_management',
  disabled: false,
  assignedClientIds: [],
  assignedEventIds: []
}).data[0];

let server;
let baseUrl;

async function loginAs(username, password) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(response.status, 201);
  const setCookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie')];
  const cookie = setCookies.filter(Boolean).map((value) => value.split(';')[0]).join('; ');
  const csrfToken = response.headers.get('x-csrf-token');
  return { cookie, csrfToken };
}

test('onboarding: HTTP setup', async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test('GET /api/me/onboarding requires authentication', async () => {
  const response = await fetch(`${baseUrl}/api/me/onboarding`);
  assert.equal(response.status, 401);
});

test('a user can start, advance, and complete a guide, and it persists', async () => {
  const { cookie, csrfToken } = await loginAs(primaryUser.username, primaryPassword);
  const headers = { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfToken };

  const start = await fetch(`${baseUrl}/api/me/onboarding/account-manager-tour/start`, {
    method: 'POST', headers, body: JSON.stringify({ guideVersion: 1 })
  });
  assert.equal(start.status, 200);
  const started = (await start.json()).data;
  assert.equal(started.status, 'in_progress');
  assert.equal(started.currentStep, 0);

  const progress = await fetch(`${baseUrl}/api/me/onboarding/account-manager-tour/progress`, {
    method: 'PATCH', headers, body: JSON.stringify({ guideVersion: 1, currentStep: 3 })
  });
  assert.equal(progress.status, 200);
  assert.equal((await progress.json()).data.currentStep, 3);

  const complete = await fetch(`${baseUrl}/api/me/onboarding/account-manager-tour/complete`, {
    method: 'POST', headers, body: JSON.stringify({ guideVersion: 1 })
  });
  assert.equal(complete.status, 200);
  const completed = (await complete.json()).data;
  assert.equal(completed.status, 'completed');
  assert.ok(completed.completedAt);

  const list = await fetch(`${baseUrl}/api/me/onboarding`, { headers: { cookie } });
  const rows = (await list.json()).data;
  const row = rows.find((entry) => entry.guideKey === 'account-manager-tour');
  assert.equal(row.status, 'completed');
});

test('dismissing a guide does not re-show it, and a version bump restarts it', async () => {
  const { cookie, csrfToken } = await loginAs(primaryUser.username, primaryPassword);
  const headers = { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfToken };

  await fetch(`${baseUrl}/api/me/onboarding/feature:media-search-v1/start`, { method: 'POST', headers, body: JSON.stringify({ guideVersion: 1 }) });
  const dismiss = await fetch(`${baseUrl}/api/me/onboarding/feature:media-search-v1/dismiss`, { method: 'POST', headers, body: JSON.stringify({ guideVersion: 1 }) });
  assert.equal(dismiss.status, 200);
  assert.equal((await dismiss.json()).data.status, 'dismissed');

  const stillDismissed = await fetch(`${baseUrl}/api/me/onboarding`, { headers: { cookie } });
  const row = (await stillDismissed.json()).data.find((entry) => entry.guideKey === 'feature:media-search-v1');
  assert.equal(row.status, 'dismissed');

  const bumped = await fetch(`${baseUrl}/api/me/onboarding/feature:media-search-v1/start`, { method: 'POST', headers, body: JSON.stringify({ guideVersion: 2 }) });
  const bumpedRow = (await bumped.json()).data;
  assert.equal(bumpedRow.guideVersion, 2);
  assert.equal(bumpedRow.status, 'in_progress');
});

test('a user cannot see or modify another user\'s onboarding progress', async () => {
  const primary = await loginAs(primaryUser.username, primaryPassword);
  await fetch(`${baseUrl}/api/me/onboarding/studio-request-guide/start`, {
    method: 'POST',
    headers: { cookie: primary.cookie, 'content-type': 'application/json', 'x-csrf-token': primary.csrfToken },
    body: JSON.stringify({ guideVersion: 1 })
  });

  const secondary = await loginAs(secondaryUser.username, secondaryPassword);
  const secondaryList = await fetch(`${baseUrl}/api/me/onboarding`, { headers: { cookie: secondary.cookie } });
  const secondaryRows = (await secondaryList.json()).data;
  assert.equal(secondaryRows.find((entry) => entry.guideKey === 'studio-request-guide'), undefined);
});

test('an invalid guide key is rejected', async () => {
  const { cookie, csrfToken } = await loginAs(primaryUser.username, primaryPassword);
  const response = await fetch(`${baseUrl}/api/me/onboarding/${encodeURIComponent('../etc')}/start`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', 'x-csrf-token': csrfToken },
    body: JSON.stringify({ guideVersion: 1 })
  });
  assert.equal(response.status, 400);
});

test('onboarding: HTTP teardown', () => {
  server.close();
});
