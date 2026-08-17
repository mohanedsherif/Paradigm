import assert from 'node:assert/strict';
import test from 'node:test';

// audit.repository.js and tasks.repository.js used to call getDatabasePool()
// and immediately .query() the result with no null check, unlike every other
// repository in this directory (media.repository.js, mediaDetections, etc.).
// With DATABASE_URL unset, getDatabasePool() returns null and the bare call
// threw an opaque "Cannot read properties of null (reading 'query')"
// TypeError instead of a clear configuration error - notably on the
// audit-log write path, where an opaque failure is hardest to diagnose.
const originalDatabaseUrl = process.env.DATABASE_URL;
process.env.DATABASE_URL = '';

const { writeAuditLog } = await import('../db/repositories/audit.repository.js');
const { createTask, updateTask } = await import('../db/repositories/tasks.repository.js');

test.after(() => {
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
});

test('writeAuditLog fails closed with a clear config error when DATABASE_URL is unset', async () => {
  await assert.rejects(() => writeAuditLog({ action: 'test.action', entityType: 'test' }), /DATABASE_URL is required/);
});

test('createTask fails closed with a clear config error when DATABASE_URL is unset', async () => {
  await assert.rejects(() => createTask({ title: 'test' }), /DATABASE_URL is required/);
});

test('updateTask fails closed with a clear config error when DATABASE_URL is unset', async () => {
  await assert.rejects(() => updateTask('00000000-0000-0000-0000-000000000000', { status: 'DONE' }), /DATABASE_URL is required/);
});
