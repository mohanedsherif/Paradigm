import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-studio-admin-announcements-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows, listRows } = await import('../services/localDatabase.service.js');
const {
  createStudioAdminAnnouncement,
  createStudioAdminTask,
  reassignStudioAdminTask
} = await import('../services/studioAdmin.service.js');
const { authorizeNotificationOpen } = await import('../services/notification.service.js');

const studioAdmin = listRows('users', { filters: [{ column: 'username', value: 'studio.admin' }], single: true }).data;

test('Studio Admin announcements notify active employees across departments', () => {
  const announcement = createStudioAdminAnnouncement({
    title: 'All hands',
    content: 'Please check the updated delivery plan.',
    priority: 'important',
    audienceType: 'all_employees',
    status: 'published'
  }, studioAdmin);

  const activeEmployees = listRows('users').data.filter((user) => (
    !user.disabled
    && user.department
    && user.role !== 'super_admin'
  ));
  const notifications = listRows('notifications').data.filter((item) => (
    item.type === 'ADMIN_ANNOUNCEMENT'
    && String(item.resourceId) === String(announcement.id)
  ));

  assert.equal(announcement.recipientCount, activeEmployees.length);
  assert.equal(notifications.length, activeEmployees.length);
  assert.ok(notifications.some((item) => String(item.userId) === '6'));
  assert.ok(notifications.some((item) => String(item.userId) === '4'));

  const accountManager = listRows('users', { filters: [{ column: 'id', value: 6 }], single: true }).data;
  const accountManagerNotification = notifications.find((item) => String(item.userId) === String(accountManager.id));
  assert.equal(authorizeNotificationOpen(accountManagerNotification.id, accountManager).destination, '/account-manager/notifications');
});

test('reassigning a Studio task notifies the new assignee', async () => {
  const nextEmployee = insertRows('users', {
    username: 'studio.employee.two',
    email: 'studio.employee.two@paradigm.studio',
    name: 'Studio Employee Two',
    password: 'test',
    role: 'studio',
    department: 'studio',
    disabled: false
  }).data[0];

  const task = createStudioAdminTask({
    title: 'Reassign notification test',
    eventId: 'event-001',
    requiredCategoryIds: ['people'],
    brief: 'Check that reassignment notifies the next owner.',
    assignedTo: 2,
    priority: 'normal',
    deadline: '2026-08-01',
    requiredOutputType: 'photos'
  }, studioAdmin);

  await reassignStudioAdminTask(task.id, { assignedTo: nextEmployee.id, reason: 'Coverage change.' }, studioAdmin);
  const notification = listRows('notifications').data.find((item) => (
    String(item.userId) === String(nextEmployee.id)
    && String(item.resourceId) === String(task.id)
    && item.type === 'TASK_ASSIGNED'
    && String(item.eventKey || '').startsWith(`TASK_ASSIGNED:${task.id}:${nextEmployee.id}:`)
  ));

  assert.ok(notification);
});

after(() => {
  fs.rmSync(databaseFile, { force: true });
});
