import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

// Regression test for studioSubmission.service.js's assignedToTask() check:
// it must authorize a Studio employee against their *profile* id, never
// their legacy numeric user id. A task's assignedTo column stores the
// profile id (see productionTaskWorkflow.service.js's canAccessTask, which
// uses the same actor?.profileId || actor?.id resolution). Comparing against
// actor.id alone both locks out legitimately assigned employees whose
// profileId differs from their legacy id, and would let a different user
// through if their legacy id happens to collide with someone else's profile
// id string.
const databaseFile = path.join(os.tmpdir(), `paradigm-studio-submission-auth-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.PARADIGM_ENABLE_DEMO_SEED = 'false';

const { insertRows } = await import('../services/localDatabase.service.js');
const { previewSubmissionDestination } = await import('../services/studioSubmission.service.js');

after(() => {
  fs.rmSync(databaseFile, { force: true });
});

function seedTask() {
  const event = insertRows('events', {
    id: `event-${Date.now()}`,
    name: 'Profile Auth Event',
    eventName: 'Profile Auth Event',
    eventDate: '2026-11-07',
    date: '2026-11-07',
    location: 'New Cairo',
    department: 'studio'
  }).data[0];
  const task = insertRows('tasks', {
    id: `task-${Date.now()}`,
    title: 'Profile auth task',
    eventId: event.id,
    eventName: event.name,
    department: 'studio',
    assignedTo: 'profile-aaa'
  }).data[0];
  return task;
}

test('the employee whose profileId matches task.assignedTo is authorized', async () => {
  const task = seedTask();
  const owner = { id: 5, profileId: 'profile-aaa', role: 'studio' };
  await assert.doesNotReject(() => previewSubmissionDestination(task.id, { categoryIds: ['default-podium'], versionNumber: 1 }, owner));
});

test('an actor whose legacy id collides with another profile\'s assignedTo is denied (profileId, not id, must be checked)', async () => {
  const task = seedTask();
  // This actor's legacy `id` equals the task's assignedTo profile id, but
  // their real profileId does not. Pre-fix code compared actor.id directly
  // and would have wrongly authorized this actor.
  const impostor = { id: 'profile-aaa', profileId: 'profile-bbb', role: 'studio' };
  await assert.rejects(
    () => previewSubmissionDestination(task.id, { categoryIds: ['default-podium'], versionNumber: 1 }, impostor),
    /not assigned to this Studio task/
  );
});

test('an unrelated employee is denied outright', async () => {
  const task = seedTask();
  const stranger = { id: 9, profileId: 'profile-zzz', role: 'studio' };
  await assert.rejects(
    () => previewSubmissionDestination(task.id, { categoryIds: ['default-podium'], versionNumber: 1 }, stranger),
    /not assigned to this Studio task/
  );
});
