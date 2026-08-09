import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-photographer-workflow-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
const realDatabaseUrl = process.env.DATABASE_URL;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows } = await import('../services/localDatabase.service.js');
const { getPublicUploadContext } = await import('../services/photographerUpload.service.js');
const { assertOwnedPhotographerTask } = await import('../services/accountManagerPolicy.service.js');

after(() => fs.rmSync(databaseFile, { force: true }));

test('task-scoped public upload exposes only Setup and General and stores no raw token', () => {
  const publicToken = 'workflow-public-token-that-is-never-stored';
  const client = insertRows('clients', { id: 'client-photo-workflow', name: 'Paradigm' }).data[0];
  const event = insertRows('events', {
    id: 'event-photo-workflow',
    clientId: client.id,
    name: 'Desert Ceremony',
    date: '2026-08-04',
    venue: 'Cairo'
  }).data[0];
  const task = insertRows('photographer_tasks', {
    id: 'task-photo-workflow',
    taskNumber: 'PHT-2026-00142',
    eventId: event.id,
    clientId: client.id,
    assignedBy: 901,
    title: 'Desert Ceremony photography delivery',
    status: 'waiting_for_upload',
    uploadDeadline: new Date(Date.now() + 86_400_000).toISOString()
  }).data[0];
  const request = insertRows('photographer_upload_requests', {
    event_id: event.id,
    photographer_task_id: task.id,
    photographer_name: 'Ahmed Hassan',
    token_hash: crypto.createHash('sha256').update(publicToken).digest('hex'),
    category_restrictions: JSON.stringify(['setup', 'general']),
    status: 'active',
    expires_at: new Date(Date.now() + 60_000).toISOString()
  }).data[0];
  insertRows('photographer_submissions', {
    upload_request_id: request.id,
    event_id: event.id,
    upload_status: 'created'
  });

  const context = getPublicUploadContext(publicToken);
  assert.deepEqual(context.categories.map((category) => category.key), ['setup', 'general']);
  assert.equal(request.token_hash.includes(publicToken), false);
  assert.equal(Object.values(request).includes(publicToken), false);
  assert.equal(context.task.id, task.id);
  assert.equal(context.event.id, event.id);
});

test('an Account Manager can access a photographer task through an assigned existing event', () => {
  const actor = { id: 902, role: 'account_manager', assignedEventIds: ['event-shared-photo'], assignedClientIds: ['client-shared-photo'] };
  insertRows('clients', { id: 'client-shared-photo', name: 'Shared Client' });
  insertRows('events', { id: 'event-shared-photo', clientId: 'client-shared-photo', name: 'Shared Event' });
  const task = insertRows('photographer_tasks', {
    id: 'task-shared-photo',
    eventId: 'event-shared-photo',
    clientId: 'client-shared-photo',
    assignedBy: 999,
    title: 'Shared event photography'
  }).data[0];
  assert.equal(assertOwnedPhotographerTask(actor, task.id).id, task.id);
});

test('PostgreSQL migration references existing events/media and defines queue indexes', () => {
  const migration = fs.readFileSync(new URL('../../../supabase/migrations/202607300004_photographer_task_workflow.sql', import.meta.url), 'utf8');
  assert.match(migration, /event_id uuid not null references public\.events/);
  assert.match(migration, /media_id uuid not null references public\.media/);
  assert.match(migration, /token_hash text not null unique/);
  assert.match(migration, /media_processing_jobs_queue_idx/);
  assert.doesNotMatch(migration, /create table[^;]*photographer_events/i);
});

test('migrated PostgreSQL exposes all durable photographer workflow tables', { skip: process.env.RUN_DATABASE_INTEGRATION_TESTS !== 'true' }, async () => {
  process.env.DATABASE_URL = realDatabaseUrl;
  await import('../config/env.js');
  const { getDatabasePool } = await import('../db/client.js');
  const database = getDatabasePool();
  assert.ok(database, 'DATABASE_URL must be configured');
  const { rows } = await database.query(`
    select table_name
    from information_schema.tables
    where table_schema = 'public'
      and table_name = any($1::text[])
    order by table_name
  `, [[
    'photographer_tasks',
    'photographer_upload_links',
    'photographer_media',
    'media_classifications',
    'media_processing_jobs',
    'photographer_task_audit'
  ]]);
  assert.equal(rows.length, 6);
  await database.end();
});
