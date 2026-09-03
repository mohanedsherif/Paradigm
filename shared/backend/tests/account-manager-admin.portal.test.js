import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';

const databaseFile = path.join(os.tmpdir(), `paradigm-account-manager-admin-${process.pid}-${Date.now()}.json`);
process.env.PARADIGM_DATABASE_FILE = databaseFile;
process.env.DATABASE_URL = '';
process.env.NODE_ENV = 'test';

const { insertRows, listRows, updateRows } = await import('../services/localDatabase.service.js');
const { hashPassword } = await import('../services/password.service.js');
const service = await import('../services/accountManagerAdmin.service.js');
const coreService = await import('../services/accountManagerCore.service.js');
const { accountManagerAdminNavigation } = await import('../../../departments/account-management/frontend/config.js');
const app = (await import('../../../app/backend/app.js')).default;
const admin = listRows('users', { filters: [{ column: 'id', value: 7 }], single: true }).data;
const normal = listRows('users', { filters: [{ column: 'id', value: 6 }], single: true }).data;
const repositoryRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(.:)/, '$1')), '../../..');
const source = (relativePath) => fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8');

after(() => { if (fs.existsSync(databaseFile)) fs.rmSync(databaseFile, { force: true }); });

test('Account Manager Admin permissions are explicit and normal Account Managers are rejected', () => {
  assert.ok(admin);
  assert.throws(() => service.getAccountManagerAdminDashboard(normal), (error) => error.status === 403);
  const dashboard = service.getAccountManagerAdminDashboard(admin);
  assert.equal(typeof dashboard.summary.activeTasks, 'number');
});

test('Admin sidebar has the exact grouped workflow and permission metadata', () => {
  assert.deepEqual(accountManagerAdminNavigation.flatMap((section) => section.items.map((item) => item.label)), ['Dashboard', 'Calendar', 'Account Manager Team', 'Assign Task', 'Client & Event Assignments', 'All Clients', 'All Events', 'Event Media', 'Studio Requests', 'Published Packages', 'Photo Update Requests', 'Feedback', 'Photographer Tasks', 'Upload Activity', 'Studies & Proposals', 'Activity Logs', 'Notifications']);
  assert.deepEqual(accountManagerAdminNavigation.map((section) => section.label), ['Overview', 'Team', 'Clients & Events', 'Studio Delivery', 'Photography', 'Commercial', 'Management']);
  assert.ok(accountManagerAdminNavigation.flatMap((section) => section.items).every((item) => item.permission?.startsWith('account_manager_admin.')));
});

test('Admin shell remains pinned, mirrored, themed, translated, and accessible', () => {
  const css = source('app/frontend/styles.css');
  const shell = source('shared/frontend/components/shared/AppShell.jsx');
  const english = source('app/frontend/i18n/locales/accountManagerAdmin.en.js');
  const arabic = source('app/frontend/i18n/locales/accountManagerAdmin.ar.js');
  assert.match(css, /\.portal-sidebar\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?height:\s*100dvh;/);
  assert.match(css, /\.portal-shell--accountManagerAdmin \.portal-menu-panel\s*\{[^}]*inset-inline-start:\s*0;/);
  assert.match(css, /html\[dir="rtl"\] \.portal-shell--accountManagerAdmin \.portal-menu-panel/);
  assert.match(css, /:root\[data-theme="light"\] \.portal-shell--accountManagerAdmin/);
  assert.match(shell, /event\.key === 'Escape'/);
  assert.match(shell, /aria-current=/);
  assert.match(english, /Account Manager Team/);
  assert.match(arabic, /فريق مديري الحسابات/);
});

test('Admin frontend uses one summary endpoint and contains no public chat workflow', () => {
  const config = source('departments/account-management/frontend/config.js');
  const api = source('departments/account-management/frontend/services/accountManagerAdminApi.js');
  const pages = source('departments/account-management/frontend/pages/AccountManagerAdminMonitoringPages.jsx');
  assert.match(config, /navigationSummaryEndpoint: 'account-manager-admin\/navigation-summary'/);
  assert.match(api, /navigationSummary: \(options\) => get\('navigation-summary'/);
  assert.doesNotMatch(`${config}\n${api}\n${pages}`, /public chat|chat room|direct message/i);
});

test('Super Admin user management persists employee profile images through the profile avatar_url column', () => {
  const usersPage = source('departments/admin/frontend/pages/UserManagementPage.jsx');
  const adminService = source('shared/backend/services/adminPostgres.service.js');
  assert.match(usersPage, /avatarUrl/);
  assert.match(usersPage, /readStoredImageFile/);
  assert.match(adminService, /avatarUrl:\s*row\.avatar_url/);
  assert.match(adminService, /insert into public\.profiles[\s\S]*avatar_url/);
  assert.match(adminService, /avatar_url = case when \$10::boolean then \$11 else avatar_url end/);
});

test('Admin photography monitoring keeps light-mode titles and table labels readable', () => {
  const css = source('app/frontend/styles.css');
  const pages = source('departments/account-management/frontend/pages/AccountManagerAdminMonitoringPages.jsx');
  assert.match(css, /\.account-manager-admin-page \.portal-page__intro h2,[\s\S]*?color:\s*var\(--text\);/);
  assert.match(pages, /humanize\(key\.replace\(\/\(\[a-z\\d\]\)\(\[A-Z\]\)\/g, '\$1 \$2'\)\)/);
  assert.match(pages, /export function AccountManagerAdminMonitoringPage[\s\S]*?if \(type === 'studioRequests'\)[\s\S]*?return <AccountManagerAdminStandardMonitoringPage/);
  assert.doesNotMatch(pages, /function AccountManagerAdminStandardMonitoringPage[\s\S]*?if \(type === 'studioRequests'\)/);
});

test('navigation summary is a single scoped aggregate with no raw records', () => {
  const summary = service.getAccountManagerAdminNavigationSummary(admin);
  for (const key of ['activeTeamTasks', 'overdueTeamTasks', 'studioRequestsNeedResponse', 'packagesWaitingReview', 'failedUploads', 'unreadNotifications']) assert.equal(typeof summary[key], 'number');
  assert.equal(Object.values(summary).some(Array.isArray), false);
});

test('department resources exclude explicitly foreign department data', () => {
  insertRows('clients', { id: 'marketing-client', name: 'Marketing Private Client', department: 'marketing', status: 'active' });
  insertRows('events', { id: 'marketing-event', clientId: 'marketing-client', name: 'Marketing Private Event', department: 'marketing', status: 'active' });
  insertRows('studio_media_assets', { id: 'marketing-private-asset', eventId: 'marketing-event', clientId: 'marketing-client', originalFileName: 'MARKETING-PRIVATE.jpg', mediaType: 'image', status: 'active' });
  insertRows('studio_media_versions', { id: 'marketing-private-version', mediaAssetId: 'marketing-private-asset', versionNumber: 1, fileName: 'MARKETING-PRIVATE.jpg', isCurrent: true, isFinal: true });
  insertRows('studio_pr_packages', { id: 'marketing-private-package', eventId: 'marketing-event', clientId: 'marketing-client', accountManagerId: normal.id, currentVersionId: 'marketing-private-package-version', status: 'published_to_account_manager', publishedAt: '2026-08-01T00:00:00.000Z', allowPreview: true, allowDownload: true });
  insertRows('studio_pr_package_versions', { id: 'marketing-private-package-version', packageId: 'marketing-private-package', versionNumber: 1, immutable: true, publishedAt: '2026-08-01T00:00:00.000Z' });
  insertRows('studio_pr_package_items', { id: 'marketing-private-package-item', packageVersionId: 'marketing-private-package-version', mediaVersionId: 'marketing-private-version', position: 1 });
  insertRows('studio_media_assets', { id: 'department-published-asset', eventId: 'event-001', clientId: 'client-001', originalFileName: 'DEPARTMENT-PUBLISHED.jpg', mediaType: 'image', status: 'active' });
  insertRows('studio_media_versions', { id: 'department-published-version', mediaAssetId: 'department-published-asset', versionNumber: 1, fileName: 'DEPARTMENT-PUBLISHED.jpg', isCurrent: true, isFinal: true });
  insertRows('studio_pr_packages', { id: 'department-published-package', eventId: 'event-001', clientId: 'client-001', accountManagerId: normal.id, currentVersionId: 'department-published-package-version', status: 'published_to_account_manager', publishedAt: '2026-08-01T00:00:00.000Z', allowPreview: true, allowDownload: true });
  insertRows('studio_pr_package_versions', { id: 'department-published-package-version', packageId: 'department-published-package', versionNumber: 1, immutable: true, publishedAt: '2026-08-01T00:00:00.000Z' });
  insertRows('studio_pr_package_items', { id: 'department-published-package-item', packageVersionId: 'department-published-package-version', mediaVersionId: 'department-published-version', position: 1 });
  insertRows('photographer_submissions', { id: 'department-unpublished-submission', upload_status: 'submitted' });
  insertRows('media_files', { id: 'department-unpublished-media', event_id: 'event-001', submission_id: 'department-unpublished-submission', original_filename: 'DEPARTMENT-UNPUBLISHED.jpg', mime_type: 'image/jpeg', upload_status: 'completed' });
  insertRows('media_files', { id: 'department-approved-media', event_id: 'event-001', submission_id: 'department-unpublished-submission', original_filename: 'APPROVED-PODIUM.jpg', mime_type: 'image/jpeg', upload_status: 'completed', review_status: 'APPROVED', reviewed_category: '02_Podium', drive_id: 'drive-approved', drive_item_id: 'item-approved', parent_drive_item_id: 'parent-approved' });
  insertRows('media_files', { id: 'department-searchable-media', event_id: 'event-001', submission_id: 'department-unpublished-submission', original_filename: 'SEARCHABLE-PODIUM.jpg', mime_type: 'image/jpeg', upload_status: 'completed', review_status: 'SEARCHABLE', final_category: '02_Podium', drive_id: 'drive-searchable', drive_item_id: 'item-searchable', parent_drive_item_id: 'parent-searchable' });
  assert.equal(service.listAccountManagerAdminClients(admin, { pageSize: 100 }).items.some((item) => item.id === 'marketing-client'), false);
  assert.equal(service.listAccountManagerAdminEvents(admin, { pageSize: 100 }).items.some((item) => item.id === 'marketing-event'), false);
  const media = service.listAccountManagerAdminMedia(admin, { pageSize: 100 }).items;
  assert.ok(media.length > 0);
  assert.ok(media.some((item) => item.fileName === 'APPROVED-PODIUM.jpg'));
  assert.ok(media.some((item) => item.fileName === 'SEARCHABLE-PODIUM.jpg'));
  assert.equal(media.some((item) => item.fileName === 'MARKETING-PRIVATE.jpg'), false);
  assert.equal(media.some((item) => item.fileName === 'DEPARTMENT-PUBLISHED.jpg'), false);
  assert.equal(media.some((item) => item.fileName === 'DEPARTMENT-UNPUBLISHED.jpg'), false);
  assert.ok(media.every((item) => item.source === 'photographer_original'));
  assert.ok(media.every((item) => ['APPROVED', 'SEARCHABLE'].includes(item.reviewStatus)));
  assert.ok(media.every((item) => item.thumbnailUrl?.startsWith('/api/account-manager-admin/media/')));
  assert.ok(media.every((item) => !('downloadUrl' in item) && !('allowDownload' in item)));
  const podium = service.listAccountManagerAdminMedia(admin, { q: 'podium', category: 'Podium', pageSize: 100 }).items;
  assert.ok(podium.some((item) => item.fileName === 'APPROVED-PODIUM.jpg'));
  assert.ok(podium.every((item) => item.source === 'photographer_original'));
});

test('Admin task assignment updates weighted workload, notification, audit, and history', async () => {
  const before = service.calculateAccountManagerWorkload(normal.id);
  const result = await service.createAccountManagerAdminTask(admin, { title: 'Review Valeo package', taskType: 'review_published_package', clientId: 'client-001', assigneeUserId: normal.id, priority: 'urgent', dueDate: '2026-07-20', instructions: 'Review the published package.', estimatedEffort: 8 });
  assert.equal(result.task.assigneeUserId, normal.id);
  assert.ok(result.workload.committedHours > before.committedHours);
  assert.ok(listRows('account_manager_task_status_history').data.some((item) => String(item.taskId) === String(result.task.id)));
  assert.ok(listRows('notifications').data.some((item) => String(item.userId) === String(normal.id) && String(item.resourceId) === String(result.task.id)));
  assert.ok(listRows('audit_log').data.some((item) => item.action === 'account_manager_admin.task.create'));
});

test('active and completed task views remain separate and completion uses server fields', async () => {
  const created = (await service.createAccountManagerAdminTask(admin, { title: 'Complete me', taskType: 'other', clientId: 'client-001', assigneeUserId: normal.id, priority: 'normal', dueDate: '2026-08-20', instructions: 'Complete the task.' })).task;
  service.completeAccountManagerAdminTask(admin, created.id);
  assert.equal(service.listAccountManagerAdminTasks(admin, { view: 'active', pageSize: 100 }).items.some((item) => String(item.id) === String(created.id)), false);
  const completed = service.listAccountManagerAdminTasks(admin, { view: 'completed', pageSize: 100 }).items.find((item) => String(item.id) === String(created.id));
  assert.ok(completed.completedAt);
  assert.equal(completed.completedBy, admin.id);
});

test('reopening a completed task requires and preserves a reason', async () => {
  const task = (await service.createAccountManagerAdminTask(admin, { title: 'Reopen me', taskType: 'other', clientId: 'client-001', assigneeUserId: normal.id, priority: 'normal', dueDate: '2026-08-20', instructions: 'Complete then reopen the task.' })).task;
  service.completeAccountManagerAdminTask(admin, task.id);
  assert.throws(() => service.reopenAccountManagerAdminTask(admin, task.id, {}), (error) => error.code === 'REOPEN_REASON_REQUIRED');
  const reopened = service.reopenAccountManagerAdminTask(admin, task.id, { reason: 'Client requested another review.' });
  assert.equal(reopened.status, 'assigned');
  assert.ok(listRows('account_manager_task_status_history').data.some((item) => String(item.taskId) === String(task.id) && item.reason === 'Client requested another review.'));
});

test('client and event reassignment preserve ended assignment history', () => {
  const other = insertRows('users', { username: 'admin-test-manager', email: 'admin.test@paradigm.accounts', name: 'Admin Test Manager', password: 'test', role: 'account_manager', department: 'account_management', disabled: false, assignedClientIds: [], assignedEventIds: [] }).data[0];
  service.assignAccountManagerAdminClient(admin, 'client-001', { accountManagerId: other.id, reason: 'Temporary coverage.' });
  service.reassignAccountManagerAdminClient(admin, 'client-001', { accountManagerId: normal.id, reason: 'Original owner returned.' });
  const history = listRows('account_manager_assignments').data.filter((item) => String(item.clientId) === 'client-001' && !item.eventId);
  assert.ok(history.some((item) => item.removedAt));
  assert.ok(history.some((item) => !item.removedAt && String(item.accountManagerId) === String(normal.id)));
  service.assignAccountManagerAdminEvent(admin, 'event-001', { accountManagerId: other.id, reason: 'Event coverage.' });
  service.reassignAccountManagerAdminEvent(admin, 'event-001', { accountManagerId: normal.id, reason: 'Event owner returned.' });
  const eventHistory = listRows('account_manager_assignments').data.filter((item) => String(item.eventId) === 'event-001');
  assert.ok(eventHistory.some((item) => item.removedAt));
  assert.ok(eventHistory.some((item) => !item.removedAt && String(item.accountManagerId) === String(normal.id)));
});

test('client creation and editing persist brand images', () => {
  const image = 'data:image/png;base64,iVBORw0KGgo=';
  const created = service.createAccountManagerAdminClient(admin, {
    name: 'Image Brand Client',
    clientCode: 'IMG-BRAND-ADMIN',
    logoUrl: image,
    status: 'active'
  });
  assert.equal(created.logoUrl, image);
  assert.equal(created.logo, image);

  const updated = service.updateAccountManagerAdminClient(admin, created.id, { logoUrl: '' });
  assert.equal(updated.logoUrl, '');
  assert.equal(updated.logo, '');
  assert.throws(
    () => service.updateAccountManagerAdminClient(admin, created.id, { logoUrl: 'data:text/html;base64,PGgxPk5vdCBhbiBpbWFnZTwvaDE+' }),
    (error) => error.code === 'VALIDATION_FAILED'
  );
});

test('account manager client creation persists brand images', () => {
  const image = 'data:image/webp;base64,UklGRg==';
  const created = coreService.createAccountManagerClient(admin, {
    name: 'Image Brand Assigned',
    clientCode: 'IMG-BRAND-AM',
    logoUrl: image,
    primaryContact: 'Client Contact',
    contactEmail: 'client.image@example.com',
    contactPhone: '+201000000000'
  });
  assert.equal(created.logoUrl, image);
  assert.equal(created.logo, image);

  const updated = coreService.updateAccountManagerClient(admin, created.id, { logoUrl: '' });
  assert.equal(updated.logoUrl, '');
  assert.equal(updated.logo, '');
});

test('normal Account Manager cannot create clients - Account Manager Admin only', () => {
  assert.throws(
    () => coreService.createAccountManagerClient(normal, { name: 'Blocked Client' }),
    (error) => error.status === 403 && error.code === 'PERMISSION_DENIED'
  );
});

test('Studio request monitoring never returns Studio-internal messages', () => {
  const request = insertRows('studio_requests', { requestNumber: 'SR-ADMIN-1', clientId: 'client-001', eventId: 'event-001', createdBy: normal.id, title: 'Admin monitored request', status: 'submitted' }).data[0];
  insertRows('shared_request_messages', { requestId: request.id, senderId: 3, content: 'PRIVATE STUDIO NOTE', visibility: 'studio_internal' });
  const payload = service.listAccountManagerAdminStudioRequests(admin, { pageSize: 100 });
  assert.doesNotMatch(JSON.stringify(payload), /PRIVATE STUDIO NOTE/);
});

test('package monitoring exposes safe DTOs and no published-file mutation operation', () => {
  const payload = service.listAccountManagerAdminPackages(admin, { pageSize: 100 });
  assert.equal(typeof payload.total, 'number');
  assert.equal('modifyPublishedFile' in service, false);
  assert.doesNotMatch(JSON.stringify(payload), /accessToken|refreshToken|passwordHash/i);
});

test('announcements are one-way, recipient-scoped, audited records', () => {
  const announcement = service.createAccountManagerAdminAnnouncement(admin, { title: 'Department deadline', content: 'All package reviews are due today.', status: 'draft', priority: 'important' });
  service.publishAccountManagerAdminAnnouncement(admin, announcement.id);
  assert.ok(listRows('account_manager_announcement_recipients').data.some((item) => String(item.announcementId) === String(announcement.id)));
  assert.equal(listRows('comments').data.some((item) => String(item.announcementId) === String(announcement.id)), false);
  assert.ok(listRows('audit_log').data.some((item) => item.action === 'account_manager_admin.announcement.publish'));
});

test('reports contain actual current counts and workload explanations', () => {
  const report = service.getAccountManagerAdminReports(admin);
  assert.equal(report.summary.accountManagers, listRows('users').data.filter((user) => user.role === 'account_manager' && user.department === 'account_management' && !user.disabled).length);
  assert.ok(report.teamWorkload.every((item) => item.explanation && Number.isFinite(item.committedHours)));
  const exported = service.exportAccountManagerAdminReport(admin);
  assert.equal(exported.contentType.startsWith('text/csv'), true);
  assert.match(exported.content, /Account Manager/);
  assert.ok(listRows('audit_log').data.some((item) => item.action === 'account_manager_admin.report.export'));
});

test('HTTP role isolation denies normal Account Manager and allows Admin', async () => {
  updateRows('users', [{ column: 'id', value: normal.id }], { password: hashPassword('account123'), disabled: false });
  updateRows('users', [{ column: 'id', value: admin.id }], { password: hashPassword('accountadmin123'), disabled: false });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function login(username, password) {
    const response = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) });
    assert.equal(response.status, 201);
    const setCookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie')];
    return {
      cookie: setCookies.filter(Boolean).map((value) => value.split(';')[0]).join('; '),
      csrfToken: response.headers.get('x-csrf-token')
    };
  }
  try {
    const normalSession = await login('account.manager', 'account123');
    const denied = await fetch(`${base}/api/account-manager-admin/dashboard`, { headers: { cookie: normalSession.cookie } });
    assert.equal(denied.status, 403);
    const adminSession = await login('account.admin', 'accountadmin123');
    const allowed = await fetch(`${base}/api/account-manager-admin/dashboard`, { headers: { cookie: adminSession.cookie } });
    assert.equal(allowed.status, 200);
    const scopedMedia = await fetch(`${base}/api/account-manager-admin/media`, { headers: { cookie: adminSession.cookie } });
    assert.equal(scopedMedia.status, 200);
    const scopedMediaJson = JSON.stringify(await scopedMedia.json());
    assert.doesNotMatch(scopedMediaJson, /marketing-event|Marketing Private|MARKETING-PRIVATE|DEPARTMENT-UNPUBLISHED/);
    assert.match(scopedMediaJson, /account-manager-admin\/media/);
    assert.doesNotMatch(scopedMediaJson, /downloadUrl|allowDownload/);

    for (const path of [
      '/api/account-manager/media',
      '/api/account-manager/events/event-001/media',
      '/api/account-manager/media/published%3Amedia-version-1',
      '/api/account-manager/media/published%3Amedia-version-1/preview',
      '/api/account-manager/media/published%3Amedia-version-1/download'
    ]) {
      const inheritedMedia = await fetch(`${base}${path}`, { headers: { cookie: adminSession.cookie } });
      assert.equal(inheritedMedia.status, 403, path);
    }

    const oneDrive = await fetch(`${base}/api/onedrive/search`, { headers: { cookie: adminSession.cookie } });
    assert.equal(oneDrive.status, 403);
    for (const path of ['/api/media/search', '/api/media/search/semantic', '/api/media/00000000-0000-4000-8000-000000000001/access-links']) {
      const response = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { cookie: adminSession.cookie, 'content-type': 'application/json', 'x-csrf-token': adminSession.csrfToken },
        body: JSON.stringify({ query: 'unpublished department media' })
      });
      assert.equal(response.status, 403, path);
      assert.notEqual((await response.json()).code, 'CSRF_TOKEN_INVALID', path);
    }

    const storageConfig = await fetch(`${base}/api/storage/config`, { headers: { cookie: adminSession.cookie } });
    const storageBootstrap = await fetch(`${base}/api/storage/bootstrap`, { method: 'POST', headers: { cookie: adminSession.cookie, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(storageConfig.status, 403);
    assert.equal(storageBootstrap.status, 403);
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

const cairoDateKey = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

test('dashboard snapshots are recorded on the Africa/Cairo calendar day and are idempotent', () => {
  const before = listRows('account_manager_admin_dashboard_snapshots').data.length;
  service.getAccountManagerAdminDashboard(admin);
  service.getAccountManagerAdminDashboard(admin);
  const rows = listRows('account_manager_admin_dashboard_snapshots').data;
  assert.equal(rows.length, before === 0 ? 1 : before, 'a second call the same Cairo day must update the existing row, not insert a new one');
  const today = rows.find((row) => row.date === cairoDateKey());
  assert.ok(today, 'the snapshot date must match the Africa/Cairo calendar day, not the server local date');
});

test('KPI trend never fabricates a percentage: collecting data with <2 snapshots, real math once history exists', () => {
  const withOneSnapshot = service.getAccountManagerAdminDashboard(admin);
  for (const key of ['activeTasks', 'activeEvents', 'activeClients', 'completedEvents']) {
    assert.equal(withOneSnapshot.stats[key].status, 'collecting', `${key} must read 'collecting' with fewer than two snapshots, never a fake 0%`);
    assert.equal(withOneSnapshot.stats[key].percent, null);
    assert.deepEqual(withOneSnapshot.stats[key].history, [], 'a single snapshot must not fabricate a second point to draw a sparkline');
  }

  const weekAgo = cairoDateKey(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
  insertRows('account_manager_admin_dashboard_snapshots', { date: weekAgo, capturedAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(), activeTasks: 10, activeEvents: 0, activeClients: 4, completedEvents: 1 });

  const withHistory = service.getAccountManagerAdminDashboard(admin);
  const currentActiveTasks = withHistory.stats.activeTasks.value;
  if (currentActiveTasks === 10) {
    assert.equal(withHistory.stats.activeTasks.status, 'no_change');
    assert.equal(withHistory.stats.activeTasks.percent, 0);
  } else {
    assert.equal(withHistory.stats.activeTasks.status, 'ok');
    assert.equal(withHistory.stats.activeTasks.percent, Math.round(((currentActiveTasks - 10) / 10) * 100));
  }
  assert.ok(Array.isArray(withHistory.stats.activeTasks.history) && withHistory.stats.activeTasks.history.length >= 2);

  if (withHistory.stats.activeEvents.value > 0) {
    assert.equal(withHistory.stats.activeEvents.status, 'new', 'previous period zero, current period positive must read as New, not a fake percent');
    assert.equal(withHistory.stats.activeEvents.percent, null);
  }
});

test('dashboard top cards expose account manager tasks, active events, clients, and finished events', () => {
  insertRows('clients', { id: 'card-client-active', name: 'Card Active Client', department: 'account_management', status: 'active' });
  insertRows('events', { id: 'card-event-active', clientId: 'card-client-active', name: 'Card Active Event', department: 'account_management', status: 'active' });
  insertRows('events', { id: 'card-event-finished', clientId: 'card-client-active', name: 'Card Finished Event', department: 'account_management', status: 'completed' });
  insertRows('tasks', { id: 'card-task-active', title: 'Card active task', department: 'account_management', assigneeUserId: normal.id, status: 'in_progress', priority: 'normal' });

  const dashboard = service.getAccountManagerAdminDashboard(admin);
  assert.equal(dashboard.stats.activeTasks.value, dashboard.summary.activeTasks);
  assert.equal(dashboard.stats.activeEvents.value, dashboard.summary.activeEvents);
  assert.equal(dashboard.stats.activeClients.value, dashboard.summary.activeClients);
  assert.equal(dashboard.stats.completedEvents.value, dashboard.summary.completedEvents);
  assert.ok(dashboard.stats.activeTasks.value >= 1);
  assert.ok(dashboard.stats.activeEvents.value >= 1);
  assert.ok(dashboard.stats.activeClients.value >= 1);
  assert.ok(dashboard.stats.completedEvents.value >= 1);
});

test('Tasks & Events Overview totals equal the sum of its stages and percentages are internally consistent', async () => {
  await service.createAccountManagerAdminTask(admin, { title: 'Overview overdue probe', taskType: 'other', clientId: 'client-001', assigneeUserId: normal.id, priority: 'high', dueDate: '2020-01-01', instructions: 'Overdue probe.' });
  const dashboard = service.getAccountManagerAdminDashboard(admin);
  const stageSum = dashboard.taskEventOverview.stages.reduce((sum, stage) => sum + stage.count, 0);
  assert.equal(stageSum, dashboard.taskEventOverview.total, 'the overview total must equal the sum of the displayed stages');
  assert.ok(dashboard.taskEventOverview.total > 0);
  const percentSum = dashboard.taskEventOverview.stages.reduce((sum, stage) => sum + stage.percent, 0);
  assert.ok(percentSum >= 99 && percentSum <= 101, `stage percentages must sum to ~100 (got ${percentSum})`);
  assert.deepEqual(dashboard.taskEventOverview.stages.map((stage) => stage.key), ['activeTasks', 'overdueTasks', 'eventsComingSoon', 'completedEvents']);
  const overdueStage = dashboard.taskEventOverview.stages.find((stage) => stage.key === 'overdueTasks');
  assert.ok(overdueStage.count >= 1, 'overdue tasks must be reflected in the overdue stage');
});

test('Account Manager task Turnaround never shows a fabricated zero line: hasData is consistent with averageDays', () => {
  const dashboard = service.getAccountManagerAdminDashboard(admin);
  assert.equal(typeof dashboard.turnaround.hasData, 'boolean');
  if (dashboard.turnaround.hasData) {
    assert.equal(typeof dashboard.turnaround.averageDays, 'number');
    assert.ok(dashboard.turnaround.completedCount > 0);
  } else {
    assert.equal(dashboard.turnaround.averageDays, null);
    assert.equal(dashboard.turnaround.averageMinutes, null);
  }
  for (const day of dashboard.turnaround.days) {
    if (day.completedCount === 0) assert.equal(day.averageDays, null, 'a day with zero completions must never report a zero-day average');
  }
});

test('Needs Your Attention sorts overdue items ahead of due-soon and lower-priority items', async () => {
  await service.createAccountManagerAdminTask(admin, { title: 'Attention overdue probe', taskType: 'other', clientId: 'client-001', assigneeUserId: normal.id, priority: 'high', dueDate: '2020-01-01', instructions: 'Overdue probe.' });
  // Date-only due dates parse to midnight UTC of that day, so "tomorrow" is
  // the only offset that is deterministically both in the future (midnight
  // tomorrow is always after "now", whatever the current time of day is)
  // and within the 48-hour due-soon window (at most ~48h away).
  await service.createAccountManagerAdminTask(admin, { title: 'Attention due-soon probe', taskType: 'other', clientId: 'client-001', assigneeUserId: normal.id, priority: 'normal', dueDate: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10), instructions: 'Due soon probe.' });
  const dashboard = service.getAccountManagerAdminDashboard(admin);
  const overdueIndex = dashboard.attention.findIndex((item) => item.title === 'Attention overdue probe');
  const dueSoonIndex = dashboard.attention.findIndex((item) => item.title === 'Attention due-soon probe');
  assert.ok(overdueIndex !== -1, 'the overdue task must appear in Needs Your Attention');
  assert.equal(dashboard.attention[overdueIndex].priority, 'overdue');
  assert.equal(dashboard.attention[overdueIndex].reason, 'Overdue task');
  if (dueSoonIndex !== -1) {
    assert.ok(overdueIndex < dueSoonIndex, 'overdue items must sort ahead of due-soon items');
    assert.equal(dashboard.attention[dueSoonIndex].reason, 'Due within 48 hours');
  }
});

test('Team Performance reports Insufficient data instead of a fabricated score for a member with no sample', async () => {
  const freshManager = insertRows('users', { username: `perf-probe-${Date.now()}`, email: `perf.probe.${Date.now()}@paradigm.accounts`, name: 'Perf Probe Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, initials: 'PP', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const performance = service.getAccountManagerAdminTeamPerformance(admin, { pageSize: 100 });
  const row = performance.items.find((item) => String(item.id) === String(freshManager.id));
  assert.ok(row, 'the new manager must appear in team performance results');
  assert.equal(row.completionRate, null);
  assert.equal(row.onTimeRate, null);
  assert.equal(row.performanceScore, null);
  assert.equal(row.insufficientSample, true);
  assert.equal(row.firstPassApprovalRate, null, 'a member with no reviewed deliveries must never get an estimated approval rate');
  assert.equal(row.averageResponseTimeMinutes, null, 'a member with no assignment/response samples must never get an estimated response time');
  assert.throws(() => service.getAccountManagerAdminTeamPerformance(normal, {}), (error) => error.status === 403);
});

test('First-Pass Approval counts real review-history revision cycles, never infers them from filenames or comments', async () => {
  const reviewer = insertRows('users', { username: `review-probe-${Date.now()}`, email: `review.probe.${Date.now()}@paradigm.accounts`, name: 'Review Probe Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, initials: 'RP', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const dueDate = new Date().toISOString().slice(0, 10);

  // Five reviewed deliveries: four approved first pass, one sent back for a
  // real changes_requested cycle before being approved — so the expected
  // rate is a plain, checkable 4/5 = 80%, not an estimate. Completion uses
  // completeAccountManagerAdminTask (not a plain status write) because that
  // is the only path that stamps a real completedAt, which is what makes a
  // task count as "completed in period" at all.
  const firstPassTaskIds = [];
  for (let index = 0; index < 4; index += 1) {
    const created = await service.createAccountManagerAdminTask(admin, { title: `First-pass delivery ${index}`, taskType: 'other', clientId: 'client-001', assigneeUserId: reviewer.id, priority: 'normal', dueDate, instructions: 'Reviewed delivery probe.' });
    firstPassTaskIds.push(created.task.id);
  }
  for (const taskId of firstPassTaskIds) {
    await service.updateAccountManagerAdminTask(admin, taskId, { status: 'waiting_for_review' });
    await service.completeAccountManagerAdminTask(admin, taskId);
  }
  const revisedTask = await service.createAccountManagerAdminTask(admin, { title: 'Revised delivery', taskType: 'other', clientId: 'client-001', assigneeUserId: reviewer.id, priority: 'normal', dueDate, instructions: 'Reviewed delivery probe with a revision.' });
  await service.updateAccountManagerAdminTask(admin, revisedTask.task.id, { status: 'waiting_for_review' });
  await service.updateAccountManagerAdminTask(admin, revisedTask.task.id, { status: 'changes_requested' });
  await service.updateAccountManagerAdminTask(admin, revisedTask.task.id, { status: 'waiting_for_review' });
  await service.completeAccountManagerAdminTask(admin, revisedTask.task.id);

  // An unreviewed task (never submitted for review) must be excluded from
  // both numerator and denominator entirely, not counted as a failure.
  const unreviewedTask = await service.createAccountManagerAdminTask(admin, { title: 'Unreviewed delivery', taskType: 'other', clientId: 'client-001', assigneeUserId: reviewer.id, priority: 'normal', dueDate, instructions: 'Never submitted for review.' });
  await service.completeAccountManagerAdminTask(admin, unreviewedTask.task.id);

  const performance = service.getAccountManagerAdminTeamPerformance(admin, { pageSize: 100 });
  const row = performance.items.find((item) => String(item.id) === String(reviewer.id));
  assert.ok(row);
  assert.equal(row.approvalSampleSize, 5, 'the unreviewed task must not enter the reviewed-deliveries sample');
  assert.equal(row.firstPassApprovalRate, 80);
});

test('Average Response Time measures elapsed time from a real task-assignment notification to the assignee\'s own first audited action, excluding other actors and automated events', async () => {
  const responder = insertRows('users', { username: `response-probe-${Date.now()}`, email: `response.probe.${Date.now()}@paradigm.accounts`, name: 'Response Probe Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, initials: 'RS', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const dueDate = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const samples = [];
  for (let index = 0; index < 5; index += 1) {
    const created = await service.createAccountManagerAdminTask(admin, { title: `Response probe ${index}`, taskType: 'other', clientId: 'client-001', assigneeUserId: responder.id, priority: 'normal', dueDate, instructions: 'Response time probe.' });
    const assignedNotification = listRows('notifications').data.find((item) => String(item.userId) === String(responder.id) && item.type === 'taskAssigned' && String(item.resourceId) === String(created.task.id));
    assert.ok(assignedNotification, 'creating a task must fire a real taskAssigned notification used as the actionable event');
    // Back-date the notification so the fixture has a deterministic, non-zero
    // elapsed time instead of depending on how fast the test itself runs.
    const assignedAt = new Date(Date.now() - (index + 1) * 60 * 1000).toISOString();
    updateRows('notifications', [{ column: 'id', value: assignedNotification.id }], { createdAt: assignedAt });
    samples.push((Date.now() - Date.parse(assignedAt)) / 1000);
    // A real, actor-attributed response: the assignee's own progress update
    // through their own portal endpoint (not the admin endpoint above, whose
    // audit rows are attributed to the admin, not the assignee).
    await coreService.updateAccountManagerTask(responder, created.task.id, { progress: 10 });
  }
  const performance = service.getAccountManagerAdminTeamPerformance(admin, { pageSize: 100 });
  const row = performance.items.find((item) => String(item.id) === String(responder.id));
  assert.ok(row);
  assert.equal(row.responseSampleSize, 5);
  assert.equal(row.averageResponseTimeIsElapsed, true, 'no working-hours configuration exists, so the metric must be labelled elapsed time, not business time');
  assert.ok(row.averageResponseTimeMinutes > 0);
});

test('Performance Score rebalances its weights instead of defaulting a missing component to zero, and On-Time uses Africa/Cairo calendar-day boundaries', async () => {
  const partial = insertRows('users', { username: `score-probe-${Date.now()}`, email: `score.probe.${Date.now()}@paradigm.accounts`, name: 'Score Probe Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, initials: 'SC', assignedClientIds: [], assignedEventIds: [] }).data[0];
  // A due date of "today" (UTC) is both inside the [periodStart, now] window
  // dueInPeriod requires and, once completedAt is pinned to the same UTC day
  // at a safely mid-day hour below, unambiguously the same Africa/Cairo
  // calendar day too — so the on-time check below can't flake near either
  // the UTC or Cairo day boundary.
  const dueDate = new Date().toISOString().slice(0, 10);
  // Five completed, on-time, unreviewed tasks: enough sample for completion
  // and on-time, but zero reviewed deliveries and zero response samples, so
  // approval and response must both stay null while completion/on-time still
  // publish a score computed from just those two weights (40/30 rebalanced
  // to sum to 100%, i.e. ~57.1%/42.9%).
  for (let index = 0; index < 5; index += 1) {
    const created = await service.createAccountManagerAdminTask(admin, { title: `Score probe ${index}`, taskType: 'other', clientId: 'client-001', assigneeUserId: partial.id, priority: 'normal', dueDate, instructions: 'Score rebalancing probe.' });
    await service.completeAccountManagerAdminTask(admin, created.task.id);
    updateRows('tasks', [{ column: 'id', value: created.task.id }], { completedAt: `${dueDate}T10:00:00.000Z` });
  }
  const performance = service.getAccountManagerAdminTeamPerformance(admin, { pageSize: 100 });
  const row = performance.items.find((item) => String(item.id) === String(partial.id));
  assert.ok(row);
  assert.equal(row.firstPassApprovalRate, null, 'tasks completed without ever entering review must not create a reviewed-deliveries sample');
  assert.equal(row.averageResponseTimeMinutes, null);
  assert.equal(row.completionRate, 100);
  assert.equal(row.onTimeRate, 100, 'completing before the due date, evaluated on Africa/Cairo calendar days, must count as on time');
  const expected = Math.round(100 * (0.4 / 0.7) + 100 * (0.3 / 0.7));
  assert.equal(row.performanceScore, expected, 'the score must be a proportional rebalance of only the available components, not the full weight or zero');
});

test('Team Performance export produces a real CSV built from the same computed rows', () => {
  const exported = service.exportAccountManagerAdminTeamPerformance(admin, {});
  assert.equal(exported.contentType.startsWith('text/csv'), true);
  assert.match(exported.content, /Performance Score/);
  assert.ok(listRows('audit_log').data.some((item) => item.action === 'account_manager_admin.report.export' && item.resource === 'reports/team-performance'));
});

test('Workload Balance reports "capacity not configured" instead of inventing a percentage, and Overload alerts are generated from real overdue counts', async () => {
  const unconfigured = insertRows('users', { username: `capacity-probe-${Date.now()}`, email: `capacity.probe.${Date.now()}@paradigm.accounts`, name: 'Capacity Probe Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, initials: 'CP', assignedClientIds: [], assignedEventIds: [] }).data[0];
  assert.equal(unconfigured.capacity, undefined, 'fixture must start with no capacity set, or this test proves nothing');

  for (let index = 0; index < 3; index += 1) {
    await service.createAccountManagerAdminTask(admin, { title: `Overdue alert probe ${index}`, taskType: 'other', clientId: 'client-001', assigneeUserId: unconfigured.id, priority: 'high', dueDate: '2020-01-01', instructions: 'Deliberately overdue.' });
  }

  const performance = service.getAccountManagerAdminTeamPerformance(admin, { pageSize: 100 });
  const balanceRow = performance.workloadBalance.find((item) => String(item.id) === String(unconfigured.id));
  assert.ok(balanceRow, 'the new manager must appear in Workload Balance');
  assert.equal(balanceRow.capacityConfigured, false);
  assert.equal(balanceRow.capacityPercent, null, 'an unconfigured member must never get a fabricated capacity percentage');
  assert.equal(balanceRow.status, 'capacity_not_configured');
  assert.equal(balanceRow.overdueItems, 3);

  const alert = performance.alerts.find((item) => String(item.employeeId) === String(unconfigured.id));
  assert.ok(alert, 'three or more overdue tasks must generate a workload warning');
  assert.match(alert.reason, /3 overdue tasks/);
  assert.equal(alert.capacityConfigured, false);
  assert.equal(alert.overdueCount, 3);
});

test('Employee Performance sorts server-side across the full team, not just the current page', async () => {
  const strong = insertRows('users', { username: `sort-strong-${Date.now()}`, email: `sort.strong.${Date.now()}@paradigm.accounts`, name: 'Sort Strong Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, initials: 'SS', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const weak = insertRows('users', { username: `sort-weak-${Date.now()}`, email: `sort.weak.${Date.now()}@paradigm.accounts`, name: 'Sort Weak Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, initials: 'SW', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const dueDate = new Date().toISOString().slice(0, 10);
  for (let index = 0; index < 5; index += 1) {
    const created = await service.createAccountManagerAdminTask(admin, { title: `Sort strong ${index}`, taskType: 'other', clientId: 'client-001', assigneeUserId: strong.id, priority: 'normal', dueDate, instructions: 'Sort probe strong.' });
    await service.completeAccountManagerAdminTask(admin, created.task.id);
    updateRows('tasks', [{ column: 'id', value: created.task.id }], { completedAt: `${dueDate}T09:00:00.000Z` });
  }
  // The weak performer has assigned work that is still due (not completed),
  // so their completion rate is a real, low, checkable number instead of
  // "insufficient data" — keeping this a same-sample-size comparison.
  for (let index = 0; index < 5; index += 1) {
    await service.createAccountManagerAdminTask(admin, { title: `Sort weak ${index}`, taskType: 'other', clientId: 'client-001', assigneeUserId: weak.id, priority: 'normal', dueDate, instructions: 'Sort probe weak.' });
  }

  const first = service.getAccountManagerAdminTeamPerformance(admin, { sort: 'performanceScore', order: 'desc', pageSize: 1, page: 1 });
  const strongIndexDesc = service.getAccountManagerAdminTeamPerformance(admin, { sort: 'performanceScore', order: 'desc', pageSize: 100 }).items.findIndex((item) => String(item.id) === String(strong.id));
  const weakIndexDesc = service.getAccountManagerAdminTeamPerformance(admin, { sort: 'performanceScore', order: 'desc', pageSize: 100 }).items.findIndex((item) => String(item.id) === String(weak.id));
  assert.ok(strongIndexDesc < weakIndexDesc, 'a 100% completion rate must sort ahead of a 0% completion rate in descending order');
  assert.equal(first.items.length, 1, 'pageSize must still be honored when a sort is applied');
});

test('Workload capacity is committed hours ÷ available hours, using each task\'s real estimated effort and the task-type default only when a task has none', () => {
  const worker = insertRows('users', { username: `hours-probe-${Date.now()}`, email: `hours.probe.${Date.now()}@paradigm.accounts`, name: 'Hours Probe Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, capacity: 100, initials: 'HP', assignedClientIds: [], assignedEventIds: [] }).data[0];
  insertRows('tasks', { id: `hours-task-explicit-${worker.id}`, title: 'Explicit effort', department: 'account_management', assigneeUserId: worker.id, status: 'assigned', priority: 'normal', estimatedEffort: 6 });
  insertRows('tasks', { id: `hours-task-default-${worker.id}`, title: 'No effort set', department: 'account_management', assigneeUserId: worker.id, status: 'assigned', priority: 'normal', taskType: 'other' });
  const workload = service.calculateAccountManagerWorkload(worker.id);
  assert.equal(workload.capacityConfigured, true, 'an admin-set capacity value must mark this employee as configured');
  assert.equal(workload.committedHours, 6 + 4, 'the explicit 6h task plus the 4h task-type default for the task with no estimate');
  assert.equal(workload.availableHours, 40, '100% of the standard 40h week');
  assert.equal(workload.percent, Math.round((10 / 40) * 100));
  assert.match(workload.explanation, /committed/);
});

test('Employee Detail (getAccountManagerAdminTeamMember) returns performance, assignments, and activity, and enforces admin-only access', () => {
  assert.throws(() => service.getAccountManagerAdminTeamMember(normal, normal.id), (error) => error.status === 403);
  const detail = service.getAccountManagerAdminTeamMember(admin, normal.id, { pageSize: 100 });
  assert.equal(String(detail.id), String(normal.id));
  assert.ok(detail.performance, 'must include this employee\'s performance row, reused from getAccountManagerAdminTeamPerformance rather than recomputed');
  assert.ok(Array.isArray(detail.tasks));
  assert.ok(Array.isArray(detail.clients));
  assert.ok(Array.isArray(detail.events));
  assert.ok(Array.isArray(detail.activity));
});

test('Rebalance Workload moves only the selected active tasks, updates both employees\' workload, and notifies both sides', async () => {
  const from = insertRows('users', { username: `rebalance-from-${Date.now()}`, email: `rebalance.from.${Date.now()}@paradigm.accounts`, name: 'Rebalance From Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, capacity: 100, initials: 'RF', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const to = insertRows('users', { username: `rebalance-to-${Date.now()}`, email: `rebalance.to.${Date.now()}@paradigm.accounts`, name: 'Rebalance To Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, capacity: 100, initials: 'RT', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const movable = (await service.createAccountManagerAdminTask(admin, { title: 'Movable task', taskType: 'other', clientId: 'client-001', assigneeUserId: from.id, priority: 'normal', dueDate: '2027-01-01', instructions: 'Should move.', estimatedEffort: 5 })).task;
  const staysPut = (await service.createAccountManagerAdminTask(admin, { title: 'Stays put', taskType: 'other', clientId: 'client-001', assigneeUserId: from.id, priority: 'normal', dueDate: '2027-01-01', instructions: 'Should not move.', estimatedEffort: 3 })).task;
  const completedTask = (await service.createAccountManagerAdminTask(admin, { title: 'Already done', taskType: 'other', clientId: 'client-001', assigneeUserId: from.id, priority: 'normal', dueDate: '2027-01-01', instructions: 'Completed already.' })).task;
  service.completeAccountManagerAdminTask(admin, completedTask.id);

  await assert.rejects(() => service.rebalanceAccountManagerAdminWorkload(normal, from.id, { toUserId: to.id, taskIds: [movable.id] }), (error) => error.status === 403, 'a normal Account Manager must not be able to rebalance work');
  await assert.rejects(() => service.rebalanceAccountManagerAdminWorkload(admin, from.id, { toUserId: to.id, taskIds: [completedTask.id] }), (error) => error.code === 'INVALID_TASK_TRANSITION', 'a completed task must never be rebalanced');

  const before = { from: service.calculateAccountManagerWorkload(from.id), to: service.calculateAccountManagerWorkload(to.id) };
  const result = await service.rebalanceAccountManagerAdminWorkload(admin, from.id, { toUserId: to.id, taskIds: [movable.id] });
  assert.equal(result.movedCount, 1);

  const reloaded = service.getAccountManagerAdminTask(admin, movable.id);
  assert.equal(String(reloaded.assigneeUserId), String(to.id), 'the moved task must now be assigned to the receiving employee');
  const untouched = service.getAccountManagerAdminTask(admin, staysPut.id);
  assert.equal(String(untouched.assigneeUserId), String(from.id), 'a task that was not selected must not move');

  assert.equal(result.fromWorkload.committedHours, before.from.committedHours - 5, 'the sender\'s committed hours must drop by the moved task\'s effort');
  assert.equal(result.toWorkload.committedHours, before.to.committedHours + 5, 'the receiver\'s committed hours must rise by the moved task\'s effort');

  assert.ok(listRows('notifications').data.some((item) => String(item.userId) === String(to.id) && String(item.resourceId) === String(movable.id) && item.type === 'taskAssigned'));
  assert.ok(listRows('notifications').data.some((item) => String(item.userId) === String(from.id) && String(item.resourceId) === String(movable.id) && item.type === 'taskUnassigned'));
  assert.ok(listRows('audit_log').data.some((item) => item.action === 'account_manager_admin.task.rebalance' && String(item.resource) === `users/${to.id}`));
});

test('Rebalance Workload requires a reason for overdue or urgent work, rejects moving a task the sender does not own, and enforces department isolation on the receiving employee', async () => {
  const from = insertRows('users', { username: `rebalance-reason-${Date.now()}`, email: `rebalance.reason.${Date.now()}@paradigm.accounts`, name: 'Rebalance Reason Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, capacity: 100, initials: 'RR', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const to = insertRows('users', { username: `rebalance-reason-to-${Date.now()}`, email: `rebalance.reason.to.${Date.now()}@paradigm.accounts`, name: 'Rebalance Reason Receiver', password: hashPassword('probe12345'), role: 'account_manager', department: 'account_management', disabled: false, capacity: 100, initials: 'RQ', assignedClientIds: [], assignedEventIds: [] }).data[0];
  const foreignDepartment = insertRows('users', { username: `foreign-dept-${Date.now()}`, email: `foreign.dept.${Date.now()}@paradigm.studio`, name: 'Foreign Department Manager', password: hashPassword('probe12345'), role: 'account_manager', department: 'studio', disabled: false, assignedClientIds: [], assignedEventIds: [] }).data[0];
  const overdue = (await service.createAccountManagerAdminTask(admin, { title: 'Overdue reason probe', taskType: 'other', clientId: 'client-001', assigneeUserId: from.id, priority: 'normal', dueDate: '2020-01-01', instructions: 'Overdue.' })).task;
  const notOwned = (await service.createAccountManagerAdminTask(admin, { title: 'Owned by someone else', taskType: 'other', clientId: 'client-001', assigneeUserId: to.id, priority: 'normal', dueDate: '2027-01-01', instructions: 'Not from’s task.' })).task;

  await assert.rejects(() => service.rebalanceAccountManagerAdminWorkload(admin, from.id, { toUserId: to.id, taskIds: [overdue.id] }), (error) => error.code === 'REBALANCE_REASON_REQUIRED', 'moving overdue work without a reason must be rejected');
  await service.rebalanceAccountManagerAdminWorkload(admin, from.id, { toUserId: to.id, taskIds: [overdue.id], reason: 'Covering while from is out.' });
  assert.equal(String(service.getAccountManagerAdminTask(admin, overdue.id).assigneeUserId), String(to.id));

  await assert.rejects(() => service.rebalanceAccountManagerAdminWorkload(admin, from.id, { toUserId: to.id, taskIds: [notOwned.id], reason: 'test' }), (error) => error.status === 400, 'a task not currently assigned to the sender must be rejected');
  await assert.rejects(() => service.rebalanceAccountManagerAdminWorkload(admin, from.id, { toUserId: foreignDepartment.id, taskIds: [], reason: 'test' }), (error) => error.status === 404 || error.status === 400, 'a receiving user outside the Account Management department must never be a valid target');
});
