import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.env.DATABASE_URL = '';

// These services select their persistence adapter during module evaluation.
// Load them only after the local-test environment is established so a .env
// DATABASE_URL cannot make this fixture attempt a remote PostgreSQL connection.
const { deleteRows, insertRows } = await import('../services/localDatabase.service.js');
const { getStudioAdminTask, listStudioAdminTasks } = await import('../services/studioAdmin.service.js');

const databasePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/database.json');

function restoreNextIds(nextIds) {
  const database = JSON.parse(fs.readFileSync(databasePath, 'utf8'));
  database._meta = database._meta || {};
  database._meta.nextIds = { ...(database._meta.nextIds || {}), ...nextIds };
  fs.writeFileSync(databasePath, `${JSON.stringify(database, null, 2)}\n`);
}

test('Studio Admin task list omits heavy file payloads while detail keeps them', async () => {
  const initialNextIds = JSON.parse(fs.readFileSync(databasePath, 'utf8'))._meta?.nextIds || {};
  const taskId = `task-list-slim-${Date.now()}`;
  insertRows('tasks', {
    id: taskId,
    title: 'Payload trim regression task',
    department: 'studio',
    assigneeRole: 'studio',
    assigneeUserId: 2,
    assignedTo: 2,
    assignedBy: 3,
    status: 'assigned',
    priority: 'medium',
    deadline: '2026-07-30',
    dueDate: '2026-07-30',
    progressPercentage: 0,
    referenceFiles: [{
      fileName: 'large-reference.png',
      fileType: 'image/png',
      fileSize: 123,
      fileUrl: 'data:image/png;base64,heavy'
    }],
    createdAt: '2026-07-26T00:00:00.000Z',
    updatedAt: '2026-07-26T00:00:00.000Z'
  });
  insertRows('studio_media_files', {
    taskId,
    versionId: null,
    fileName: 'large-media.png',
    fileType: 'image/png',
    fileSize: 456,
    fileUrl: 'data:image/png;base64,also-heavy',
    uploadedBy: 3,
    createdAt: '2026-07-26T00:00:00.000Z'
  });

  try {
    const listedTask = listStudioAdminTasks().find((task) => String(task.id) === taskId);
    assert.ok(listedTask);
    assert.equal(listedTask.referenceFiles[0].fileName, 'large-reference.png');
    assert.equal(listedTask.referenceFiles[0].fileUrl, undefined);
    assert.equal(listedTask.mediaFiles[0].fileName, 'large-media.png');
    assert.equal(listedTask.mediaFiles[0].fileUrl, undefined);

    const detailedTask = await getStudioAdminTask(taskId);
    assert.equal(detailedTask.referenceFiles[0].fileUrl, 'data:image/png;base64,heavy');
    assert.equal(detailedTask.mediaFiles[0].fileUrl, 'data:image/png;base64,also-heavy');
  } finally {
    deleteRows('studio_media_files', [{ column: 'taskId', value: taskId }]);
    deleteRows('tasks', [{ column: 'id', value: taskId }]);
    restoreNextIds({
      tasks: initialNextIds.tasks,
      studio_media_files: initialNextIds.studio_media_files
    });
  }
});

test('Studio Admin detail preserves existing task display aliases', async () => {
  const initialNextIds = JSON.parse(fs.readFileSync(databasePath, 'utf8'))._meta?.nextIds || {};
  const taskId = `task-alias-${Date.now()}`;
  insertRows('tasks', {
    id: taskId,
    title: 'Task alias fixture',
    department: 'studio',
    status: 'assigned',
    priority: 'high',
    assignedTo: 'profile-123',
    assigneeUserId: 'profile-123',
    assignedEmployee: 'Mona Studio',
    assignedEmployeeName: 'Mona Studio',
    assignedByName: 'Salma Admin',
    currentVersionLabel: 'Production V2',
    trackedSeconds: 120,
    timerStartedAt: null,
    createdAt: '2026-07-26T00:00:00.000Z',
    updatedAt: '2026-07-26T00:00:00.000Z'
  });

  try {
    const detail = await getStudioAdminTask(taskId);
    assert.equal(detail.assignedEmployee, 'Mona Studio');
    assert.equal(detail.assignedByName, 'Salma Admin');
    assert.equal(detail.currentVersionLabel, 'Production V2');
  } finally {
    deleteRows('tasks', [{ column: 'id', value: taskId }]);
    restoreNextIds({ tasks: initialNextIds.tasks });
  }
});
