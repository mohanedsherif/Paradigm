import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-notification-dispatch-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows, listRows } = await import('../services/localDatabase.service.js');
const { createStudioAdminTask, reassignStudioAdminTask } = await import('../services/studioAdmin.service.js');
const { createAdminAssignedTask, updateAdminAssignedTask } = await import('../services/portalData.service.js');

const superAdmin = listRows('users', { filters: [{ column: 'id', value: 1 }], single: true }).data;
const studioEmployee = listRows('users', { filters: [{ column: 'id', value: 2 }], single: true }).data;
const manager = listRows('users', { filters: [{ column: 'id', value: 4 }], single: true }).data;

function taskAssignedNotificationsFor(taskId, userId) {
  return listRows('notifications').data.filter((item) => (
    item.type === 'TASK_ASSIGNED'
    && String(item.resourceId) === String(taskId)
    && String(item.userId) === String(userId)
  ));
}

test('assigning a generic admin task creates exactly one HIGH priority in-app notification with an action link', () => {
  const task = createAdminAssignedTask({
    title: 'Prepare event proposal',
    description: 'Draft the first version for review.',
    assigneeUserId: studioEmployee.id
  }, superAdmin);

  const notifications = taskAssignedNotificationsFor(task.id, studioEmployee.id);
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0].priority, 'HIGH');
  assert.equal(notifications[0].actionUrl, `/studio/tasks/${task.id}`);
});

test('reassigning a generic admin task notifies the new assignee and unassigns the previous one', () => {
  const task = createAdminAssignedTask({
    title: 'Prepare Vodafone proposal',
    assigneeUserId: studioEmployee.id
  }, superAdmin);

  updateAdminAssignedTask(task.id, { assigneeUserId: manager.id }, superAdmin);

  assert.equal(taskAssignedNotificationsFor(task.id, manager.id).length, 1);
  const unassigned = listRows('notifications').data.find((item) => (
    item.type === 'TASK_UNASSIGNED'
    && String(item.resourceId) === String(task.id)
    && String(item.userId) === String(studioEmployee.id)
  ));
  assert.ok(unassigned, 'previous assignee should receive a TASK_UNASSIGNED notification');
});

test('re-submitting the same admin task reassignment to the same employee does not duplicate notifications', () => {
  const task = createAdminAssignedTask({
    title: 'Prepare stage layout',
    assigneeUserId: studioEmployee.id
  }, superAdmin);

  // Simulate a double-click: the same reassignment payload submitted twice.
  updateAdminAssignedTask(task.id, { assigneeUserId: manager.id }, superAdmin);
  updateAdminAssignedTask(task.id, { assigneeUserId: manager.id }, superAdmin);

  assert.equal(taskAssignedNotificationsFor(task.id, manager.id).length, 1);
});

test('a double-submitted Studio task reassignment to the same employee does not duplicate notifications', async () => {
  const studioAdmin = listRows('users', { filters: [{ column: 'username', value: 'studio.admin' }], single: true }).data;
  const nextEmployee = insertRows('users', {
    username: 'studio.employee.duplicate-guard',
    email: 'studio.employee.duplicate-guard@paradigm.studio',
    name: 'Studio Employee Duplicate Guard',
    password: 'test',
    role: 'studio',
    department: 'studio',
    disabled: false
  }).data[0];

  const task = createStudioAdminTask({
    title: 'Duplicate reassignment guard',
    eventId: 'event-001',
    requiredCategoryIds: ['people'],
    assignedTo: studioEmployee.id,
    priority: 'normal',
    deadline: '2026-08-01',
    requiredOutputType: 'photos'
  }, studioAdmin);

  // Simulate a double-click: the same reassignment payload submitted twice.
  await reassignStudioAdminTask(task.id, { assignedTo: nextEmployee.id }, studioAdmin);
  await reassignStudioAdminTask(task.id, { assignedTo: nextEmployee.id }, studioAdmin);

  assert.equal(taskAssignedNotificationsFor(task.id, nextEmployee.id).length, 1);
});

after(() => {
  fs.rmSync(databaseFile, { force: true });
});
