import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-storage-event-date-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.PARADIGM_ENABLE_DEMO_SEED = 'false';

const { insertRows } = await import('../services/localDatabase.service.js');
const { previewSubmissionDestination } = await import('../services/studioSubmission.service.js');

after(() => {
  fs.rmSync(databaseFile, { force: true });
});

test('submissions on later days keep the same event folder', async () => {
  const actor = { id: 3, role: 'studio_admin' };
  const event = insertRows('events', {
    id: 'event-valeo',
    name: 'Valeo',
    eventName: 'Valeo',
    eventDate: '2026-11-07',
    date: '2026-11-07',
    location: 'New Cairo',
    department: 'studio'
  }).data[0];
  const task = insertRows('tasks', {
    id: 'task-valeo',
    title: 'Valeo images',
    eventId: event.id,
    eventName: event.name,
    department: 'studio',
    assignedTo: actor.id
  }).data[0];

  const firstDay = await previewSubmissionDestination(task.id, {
    categoryIds: ['default-podium'],
    versionNumber: 1,
    submittedAt: '2026-11-07T23:55:00.000Z'
  }, actor);
  const nextDay = await previewSubmissionDestination(task.id, {
    categoryIds: ['default-podium'],
    versionNumber: 1,
    submittedAt: '2026-11-08T08:00:00.000Z'
  }, actor);

  assert.deepEqual(nextDay, firstDay);
  assert.equal(firstDay[0].path, 'Paradigm-Studio/Events/Valeo/2026/Valeo_2026-11-07_NewCairo/V01/Podium');
  assert.doesNotMatch(nextDay[0].path, /2026-11-08/);
});
