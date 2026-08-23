import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after, before } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-studio-task-workflow-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = '';

const app = (await import('../../../app/backend/app.js')).default;
const { insertRows } = await import('../services/localDatabase.service.js');

let server;
let baseUrl;
let studioCookie;
let studioCsrfToken;

async function login(username, password) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(response.status, 201);
  studioCsrfToken = response.headers.get('x-csrf-token');
  const cookies = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie')];
  return cookies.map((value) => value.split(';')[0]).join('; ');
}

async function request(pathname, options = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    ...options,
    headers: {
      cookie: studioCookie,
      'x-csrf-token': studioCsrfToken,
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
}

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  studioCookie = await login('studio', 'studio123');
});

test('Studio Employee task route uses the shared local task entity in development', async () => {
  const response = await request('/api/studio/tasks');
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.ok(payload.data.some((task) => task.id === 'task-001'));
});

test('task conversation persists messages and validates reply targets', async () => {
  const created = await request('/api/studio/tasks/task-001/messages', {
    method: 'POST',
    body: JSON.stringify({ content: 'The first task-scoped message.' })
  });
  assert.equal(created.status, 201);
  const createdPayload = await created.json();

  const reply = await request('/api/studio/tasks/task-001/messages', {
    method: 'POST',
    body: JSON.stringify({
      content: 'A reply in the same task.',
      replyToMessageId: createdPayload.data.id
    })
  });
  assert.equal(reply.status, 201);

  const invalidReply = await request('/api/studio/tasks/task-001/messages', {
    method: 'POST',
    body: JSON.stringify({ content: 'Invalid reply.', replyToMessageId: 'missing-message' })
  });
  assert.equal(invalidReply.status, 404);

  const listed = await request('/api/studio/tasks/task-001/messages');
  assert.equal(listed.status, 200);
  const listedPayload = await listed.json();
  assert.deepEqual(listedPayload.data.map((message) => message.content), [
    'The first task-scoped message.',
    'A reply in the same task.'
  ]);
});

test('Studio Employee cannot open or message an unrelated task', async () => {
  insertRows('tasks', {
    id: 'unrelated-studio-task',
    title: 'Private task',
    department: 'studio',
    assigneeRole: 'studio',
    assigneeUserId: 999,
    assignedTo: 999,
    status: 'assigned',
    priority: 'medium'
  });

  const detail = await request('/api/studio/tasks/unrelated-studio-task');
  assert.equal(detail.status, 403);

  const message = await request('/api/studio/tasks/unrelated-studio-task/messages', {
    method: 'POST',
    body: JSON.stringify({ content: 'Should be denied.' })
  });
  assert.equal(message.status, 403);
});

test('Studio Employee must attach delivery files before review and cannot approve their own submission', async () => {
  const statusOnlySubmission = await request('/api/studio/tasks/task-001/status', {
    method: 'PATCH',
    body: JSON.stringify({ status: 'ready_for_review' })
  });
  assert.equal(statusOnlySubmission.status, 409);
  const statusOnlyPayload = await statusOnlySubmission.json();
  assert.equal(statusOnlyPayload.code, 'TASK_SUBMISSION_FILES_REQUIRED');

  const emptyVersion = await request('/api/studio/tasks/task-001/versions', {
    method: 'POST',
    body: JSON.stringify({ versionLabel: 'Empty review version', status: 'ready_for_review', files: [] })
  });
  assert.equal(emptyVersion.status, 409);

  const submitted = await request('/api/studio/tasks/task-001/versions', {
    method: 'POST',
    body: JSON.stringify({
      versionLabel: 'Review version with delivery',
      status: 'ready_for_review',
      files: [{
        fileName: 'nile-heights-launch-teaser.pdf',
        fileUrl: 'https://storage.example.test/nile-heights-launch-teaser.pdf',
        fileType: 'application/pdf',
        fileSize: 1024
      }]
    })
  });
  assert.equal(submitted.status, 201);

  const detail = await request('/api/studio/tasks/task-001');
  assert.equal(detail.status, 200);
  const detailPayload = await detail.json();
  assert.equal(detailPayload.data.status, 'ready_for_review');
  assert.equal(detailPayload.data.mediaFiles.at(-1).fileName, 'nile-heights-launch-teaser.pdf');

  const approved = await request('/api/studio/tasks/task-001/status', {
    method: 'PATCH',
    body: JSON.stringify({ status: 'completed' })
  });
  assert.equal(approved.status, 403);
  const payload = await approved.json();
  assert.equal(payload.code, 'TASK_TRANSITION_DENIED');
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  fs.rmSync(databaseFile, { force: true });
});
