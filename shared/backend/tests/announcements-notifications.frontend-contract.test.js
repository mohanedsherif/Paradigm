import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (file) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');

test('shared announcement experience is wired into every employee portal', () => {
  const portal = read('../../frontend/portals/PortalPage.jsx');
  const navigation = read('../../frontend/config/productionNavigation.js');
  const page = read('../../frontend/components/shared/AnnouncementsPage.jsx');
  const english = read('../../../app/frontend/i18n/locales/en/site.js');
  assert.match(portal, /AnnouncementsPage/);
  for (const route of ['/studio/announcements', '/studio-admin/announcements', '/manager/announcements', '/account-manager/announcements', '/account-manager-admin/announcements', '/admin/announcements']) {
    assert.ok(navigation.includes(route), `${route} is missing from production navigation`);
  }
  for (const capability of ['View recipients', 'Preview announcement', 'Schedule', 'Require acknowledgment', 'Search name, email, or department']) {
    assert.match(`${page}\n${english}`, new RegExp(capability));
  }
});

test('notification bell and history expose unread, filters, pagination and deep-link opening', () => {
  const bell = read('../../../app/frontend/components/NotificationBell.jsx');
  const provider = read('../../../app/frontend/providers/NotificationProvider.jsx');
  const history = read('../../frontend/components/shared/NotificationsPage.jsx');
  assert.match(bell, /unreadCount/);
  assert.match(bell, /notifications\.viewAll/);
  assert.match(provider, /BroadcastChannel/);
  assert.match(provider, /30_000/);
  for (const capability of ['Unread', 'Photography', 'Announcements', 'priority', 'dateFrom', 'page']) {
    assert.match(history, new RegExp(capability, 'i'));
  }
});
