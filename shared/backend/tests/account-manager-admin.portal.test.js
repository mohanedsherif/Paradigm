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
  assert.deepEqual(accountManagerAdminNavigation.flatMap((section) => section.items.map((item) => item.label)), ['Dashboard', 'Department Progress', 'Team Tasks', 'Team Management', 'Assign Task', 'Client & Event Assignments', 'All Clients', 'All Events', 'Event Media', 'Studio Requests', 'Published Packages', 'Photo Update Requests', 'Feedback', 'Photographer Tasks', 'Upload Activity', 'Studies & Proposals', 'Announcements', 'Reports', 'Activity Logs', 'Notifications']);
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
  assert.match(english, /Department Progress/);
  assert.match(arabic, /تقدم قسم إدارة الحسابات/);
});

test('Admin frontend uses one summary endpoint and contains no public chat workflow', () => {
  const config = source('departments/account-management/frontend/config.js');
  const api = source('departments/account-management/frontend/services/accountManagerAdminApi.js');
  const pages = source('departments/account-management/frontend/pages/AccountManagerAdminMonitoringPages.jsx');
  assert.match(config, /navigationSummaryEndpoint: 'account-manager-admin\/navigation-summary'/);
  assert.match(api, /navigationSummary: \(options\) => get\('navigation-summary'/);
  assert.doesNotMatch(`${config}\n${api}\n${pages}`, /public chat|chat room|direct message/i);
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
  assert.equal(service.listAccountManagerAdminClients(admin, { pageSize: 100 }).items.some((item) => item.id === 'marketing-client'), false);
  assert.equal(service.listAccountManagerAdminEvents(admin, { pageSize: 100 }).items.some((item) => item.id === 'marketing-event'), false);
  const media = service.listAccountManagerAdminMedia(admin, { pageSize: 100 }).items;
  assert.ok(media.length > 0);
  assert.ok(media.some((item) => item.fileName === 'DEPARTMENT-PUBLISHED.jpg'));
  assert.equal(media.some((item) => item.fileName === 'MARKETING-PRIVATE.jpg'), false);
  assert.equal(media.some((item) => item.fileName === 'DEPARTMENT-UNPUBLISHED.jpg'), false);
  assert.ok(media.every((item) => item.source === 'published_package'));
  assert.ok(media.every((item) => !('previewUrl' in item) && !('downloadUrl' in item) && !('allowDownload' in item)));
});

test('Admin task assignment updates weighted workload, notification, audit, and history', async () => {
  const before = service.calculateAccountManagerWorkload(normal.id);
  const result = await service.createAccountManagerAdminTask(admin, { title: 'Review Valeo package', taskType: 'review_published_package', clientId: 'client-001', assigneeUserId: normal.id, priority: 'urgent', dueDate: '2026-07-20', instructions: 'Review the published package.', estimatedEffort: 8 });
  assert.equal(result.task.assigneeUserId, normal.id);
  assert.ok(result.workload.score > before.score);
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
  assert.ok(report.teamWorkload.every((item) => item.explanation && Number.isFinite(item.score)));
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
    assert.doesNotMatch(scopedMediaJson, /previewUrl|downloadUrl|allowDownload/);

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
