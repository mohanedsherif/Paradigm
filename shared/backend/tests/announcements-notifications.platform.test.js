import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-communications-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { listRows } = await import('../services/localDatabase.service.js');
const {
  acknowledgeAnnouncement,
  archiveAnnouncement,
  createAnnouncement,
  getAnnouncementAnalytics,
  listAnnouncementsForUser,
  previewAnnouncementAudience,
  publishAnnouncement,
  updateAnnouncement
} = await import('../services/announcement.service.js');
const { getUnreadNotificationCount, listNotifications, markRead } = await import('../services/notification.service.js');

const users = listRows('users').data;
const studioAdmin = users.find((user) => user.role === 'studio_admin');
const studioEmployee = users.find((user) => user.role === 'studio');
const accountManager = users.find((user) => user.role === 'account_manager');
const superAdmin = users.find((user) => user.role === 'super_admin');

test('department admins cannot preview or publish to another department', async () => {
  await assert.rejects(
    previewAnnouncementAudience(studioAdmin, { audiences: [{ type: 'DEPARTMENT', department: 'account_management' }] }),
    (error) => error.code === 'ANNOUNCEMENT_DEPARTMENT_FORBIDDEN' && error.status === 403
  );
  await assert.rejects(
    previewAnnouncementAudience(studioAdmin, { audiences: [{ type: 'USER', userId: accountManager.id }] }),
    (error) => error.code === 'ANNOUNCEMENT_USER_FORBIDDEN' && error.status === 403
  );
});

test('publishing snapshots recipients and creates one actionable notification per employee', async () => {
  const announcement = await createAnnouncement(studioAdmin, {
    title: 'Studio delivery policy',
    message: 'Review the updated delivery checklist before publishing.',
    category: 'POLICY',
    priority: 'IMPORTANT',
    requiresAcknowledgment: true,
    audiences: [{ type: 'DEPARTMENT', department: 'studio' }],
    status: 'PUBLISHED'
  });
  const recipients = listRows('announcement_recipients').data.filter((row) => String(row.announcementId) === String(announcement.id));
  assert.ok(recipients.length > 0);
  assert.equal(recipients.every((row) => users.find((user) => String(user.id) === String(row.userId))?.department === 'studio'), true);
  const notifications = listRows('notifications').data.filter((row) => String(row.resourceId) === String(announcement.id));
  assert.equal(notifications.length, recipients.length);
  assert.equal(notifications.every((row) => row.category === 'ANNOUNCEMENT' && row.priority === 'IMPORTANT'), true);

  await publishAnnouncement(studioAdmin, announcement.id);
  assert.equal(listRows('announcement_recipients').data.filter((row) => String(row.announcementId) === String(announcement.id)).length, recipients.length);
  assert.equal(listRows('notifications').data.filter((row) => String(row.resourceId) === String(announcement.id)).length, recipients.length);
});

test('viewing and acknowledgment are distinct and acknowledgment is idempotent', async () => {
  const announcement = await createAnnouncement(studioAdmin, {
    title: 'Required safety notice', message: 'Read and acknowledge this notice.', priority: 'URGENT',
    requiresAcknowledgment: true, audiences: [{ type: 'USER', userId: studioEmployee.id }], status: 'PUBLISHED'
  });
  let analytics = await getAnnouncementAnalytics(studioAdmin, announcement.id);
  assert.equal(analytics.viewed, 0);
  assert.equal(analytics.acknowledged, 0);
  await acknowledgeAnnouncement(studioEmployee, announcement.id);
  const first = await acknowledgeAnnouncement(studioEmployee, announcement.id);
  assert.ok(first.acknowledgedAt);
  analytics = await getAnnouncementAnalytics(studioAdmin, announcement.id);
  assert.equal(analytics.viewed, 1);
  assert.equal(analytics.acknowledged, 1);
});

test('company publication is restricted to Super Admin and excludes disabled users', async () => {
  const announcement = await createAnnouncement(superAdmin, {
    title: 'Company maintenance', message: 'Paradigm maintenance starts at 20:00.', category: 'MAINTENANCE',
    audiences: [{ type: 'COMPANY' }], status: 'PUBLISHED'
  });
  const recipientIds = new Set(listRows('announcement_recipients').data.filter((row) => String(row.announcementId) === String(announcement.id)).map((row) => String(row.userId)));
  assert.equal(users.filter((user) => !user.disabled && user.status !== 'DISABLED' && user.status !== 'INVITED').every((user) => recipientIds.has(String(user.id))), true);
  assert.equal(users.filter((user) => user.disabled || user.status === 'DISABLED').some((user) => recipientIds.has(String(user.id))), false);
});

test('notification reads are owner-scoped and server-side filters apply', async () => {
  const accountNotifications = await listNotifications(accountManager, { category: 'ANNOUNCEMENT', unread: true });
  assert.ok(accountNotifications.items.length > 0);
  const item = accountNotifications.items[0];
  assert.throws(() => markRead(item.id, studioEmployee, true), (error) => error.code === 'NOTIFICATION_NOT_FOUND');
  const updated = await markRead(item.id, accountManager, true);
  assert.ok(updated.readAt);
});

test('unread notification count uses the owner scope without paginated listing state', async () => {
  const before = await getUnreadNotificationCount(accountManager);
  const unread = await listNotifications(accountManager, { unread: true, pageSize: 1 });
  assert.equal(before.unreadCount, unread.total);

  if (unread.items[0]) {
    await markRead(unread.items[0].id, accountManager, true);
    const after = await getUnreadNotificationCount(accountManager);
    assert.equal(after.unreadCount, Math.max(0, before.unreadCount - 1));
  }
});

test('archive retains recipients and removes announcement from the active inbox', async () => {
  const announcement = await createAnnouncement(studioAdmin, {
    title: 'Temporary operating note', message: 'This note will be archived.', audiences: [{ type: 'USER', userId: studioEmployee.id }], status: 'PUBLISHED'
  });
  await archiveAnnouncement(studioAdmin, announcement.id);
  const active = await listAnnouncementsForUser(studioEmployee, { status: 'ACTIVE' });
  const history = await listAnnouncementsForUser(studioEmployee, { status: 'ALL' });
  assert.equal(active.items.some((item) => String(item.id) === String(announcement.id)), false);
  assert.equal(history.items.some((item) => String(item.id) === String(announcement.id)), true);
  assert.ok(listRows('announcement_recipients').data.some((row) => String(row.announcementId) === String(announcement.id)));
});

test('unsafe related URL schemes are rejected server-side', async () => {
  await assert.rejects(createAnnouncement(superAdmin, {
    title: 'Unsafe URL', message: 'Unsafe URL should fail.', relatedUrl: 'javascript:alert(1)', audiences: [{ type: 'COMPANY' }]
  }), (error) => error.code === 'ANNOUNCEMENT_URL_INVALID');
});

test('draft audiences can be replaced but published recipient snapshots are immutable', async () => {
  const draft = await createAnnouncement(studioAdmin, {
    title: 'Editable draft', message: 'Audience is still editable.',
    audiences: [{ type: 'DEPARTMENT', department: 'studio' }], status: 'DRAFT'
  });
  const updated = await updateAnnouncement(studioAdmin, draft.id, {
    audiences: [{ type: 'USER', userId: studioEmployee.id }]
  });
  assert.equal(updated.recipientCount, 1);
  assert.deepEqual(updated.audiences.map((item) => String(item.userId)), [String(studioEmployee.id)]);

  const published = await publishAnnouncement(studioAdmin, draft.id);
  await assert.rejects(updateAnnouncement(studioAdmin, published.id, {
    audiences: [{ type: 'DEPARTMENT', department: 'studio' }]
  }), (error) => error.code === 'ANNOUNCEMENT_RECIPIENTS_IMMUTABLE');
});

after(() => fs.rmSync(databaseFile, { force: true }));
