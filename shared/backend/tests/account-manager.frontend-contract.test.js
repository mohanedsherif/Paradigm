import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { accountManagerNavigation, accountManagerNavigationItems, findActiveAccountManagerNavigation } from '../../../departments/account-management/frontend/config.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (relativePath) => fs.readFileSync(path.join(repositoryRoot, relativePath), 'utf8');

test('Account Manager navigation is workflow-grouped and team access is permission-gated', () => {
  assert.deepEqual(accountManagerNavigationItems.map((item) => item.label), [
    'Dashboard',
    'My Tasks',
    'Calendar',
    'Clients & Events',
    'Event Media',
    'Published Packages',
    'Studio Requests',
    'Photo Update Requests',
    'Feedback',
    'Upload Images',
    'Photographer Tasks',
    'Studies & Proposals',
    'My Requests',
    'Notifications',
    'Account Manager Team'
  ]);
  assert.deepEqual(accountManagerNavigation.map((section) => section.label), [
    'Overview',
    'Clients & Events',
    'Studio Delivery',
    'Photography',
    'Commercial',
    'Tracking',
    'Management'
  ]);
  const team = accountManagerNavigationItems.find((item) => item.label === 'Account Manager Team');
  assert.equal(team.permission, 'account_manager.team.view');
  assert.ok(!accountManagerNavigationItems.some((item) => /chat/i.test(item.label) || /chat/i.test(item.route)));
  assert.equal(accountManagerNavigation.filter((section) => section.label === 'Clients & Events').length, 1);
  assert.equal(accountManagerNavigationItems.filter((item) => item.label === 'Clients & Events').length, 1);
});

test('Account Manager route matching selects one item for exact and nested routes', () => {
  assert.equal(findActiveAccountManagerNavigation('/account-manager/dashboard')?.id, 'dashboard');
  assert.equal(findActiveAccountManagerNavigation('/account-manager/calendar')?.id, 'calendar');
  assert.equal(findActiveAccountManagerNavigation('/account-manager/packages/123/review')?.id, 'packages');
  assert.equal(findActiveAccountManagerNavigation('/account-manager/studio-requests/new')?.id, 'studioRequests');
  assert.equal(findActiveAccountManagerNavigation('/account-manager/studio-requests/456')?.id, 'studioRequests');
  assert.equal(findActiveAccountManagerNavigation('/account-manager/unknown'), null);
});

test('desktop sidebar and Arabic direction retain their pinned mirrored layout contract', () => {
  const css = read('app/frontend/styles.css');
  assert.match(css, /\.portal-sidebar\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?height:\s*100dvh;[\s\S]*?overflow-y:\s*auto;/);
  assert.match(css, /\.portal-main\s*\{[\s\S]*?margin-inline-start:\s*var\(--sidebar-width\);[\s\S]*?overflow-y:\s*auto;/);
  assert.match(css, /html\[dir="rtl"\] \.portal-sidebar\s*\{[^}]*right:\s*0;/);
  assert.match(css, /html\[dir="rtl"\] \.portal-main\s*\{[^}]*margin-right:\s*var\(--sidebar-width\);/);
  assert.match(css, /\.portal-shell--accountManager \.portal-menu-panel\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?left:\s*0;/);
  assert.match(css, /html\[dir="rtl"\] \.portal-shell--accountManager \.portal-menu-panel\s*\{[^}]*right:\s*0;/);
});

test('sidebar interaction, badges, theme modes, and RTL language wiring remain present', () => {
  const shell = read('shared/frontend/components/shared/AppShell.jsx');
  const preferences = read('app/frontend/providers/PreferencesProvider.jsx');
  const switchers = read('app/frontend/components/PreferenceSwitchers.jsx');

  assert.match(shell, /paradigm\.sidebar\.\$\{user\?\.id/);
  assert.match(shell, /document\.body\.style\.overflow = 'hidden'/);
  assert.match(shell, /event\.key === 'Escape'/);
  assert.match(shell, /event\.key !== 'Tab'/);
  assert.match(shell, /menuButtonRef\.current\?\.focus\(\)/);
  assert.match(shell, /getPortalResource\(endpoint/);
  assert.match(shell, /badge\.value > 99 \? '99\+'/);
  assert.match(shell, /aria-current=\{currentNav\?\.id === item\.id \? 'page'/);
  assert.match(shell, /aria-label=\{accessibleLabel\}/);
  assert.match(shell, /section\.items\.filter/);
  assert.match(shell, /filter\(\(section\) => section\.items\.length\)/);
  assert.match(shell, /portal-account-role/);
  assert.match(shell, /portal-account-email" title=/);
  assert.match(shell, /portal-profile-menu/);
  assert.match(preferences, /theme === 'SYSTEM'/);
  assert.match(preferences, /document\.documentElement\.dir = language === 'ar' \? 'rtl' : 'ltr'/);
  for (const mode of ['LIGHT', 'DARK', 'SYSTEM']) assert.match(switchers, new RegExp(`value="${mode}"`));
});

test('operational dashboard is modular, workflow-driven, accessible, and contains no template placeholder data', () => {
  const page = read('departments/account-management/frontend/pages/DashboardTasksPages.jsx');
  const cards = read('departments/account-management/frontend/components/dashboard/DashboardCards.jsx');
  const charts = read('departments/account-management/frontend/components/dashboard/DashboardCharts.jsx');
  const table = read('departments/account-management/frontend/components/dashboard/ActiveWorkTable.jsx');
  const css = read('app/frontend/styles.css');
  const combined = `${page}\n${cards}\n${charts}\n${table}`;

  for (const component of [
    'AccountManagerProfileCard',
    'DashboardMetricRow',
    'AttentionSummary',
    'OperationalTrendsChart',
    'ResponsiblePeople',
    'ActiveWorkTable',
    'WorkflowDistributionChart',
    'DashboardFilters',
    'DashboardQuickActions',
    'DashboardSkeleton',
    'DashboardErrorState'
  ]) assert.match(combined, new RegExp(component));

  assert.doesNotMatch(combined, /Apples|Oranges|Bananas|browser market|Highcharts/i);
  assert.doesNotMatch(combined, />\s*Message\s*</i);
  assert.match(charts, /role="img"/);
  assert.match(charts, /tabIndex="0"/);
  assert.match(charts, /<table className="sr-only">/);
  assert.match(table, /\['active', 'needs_attention', 'completed'\]/);
  assert.match(table, /category === tab/);
  assert.match(table, /item\.completedSteps/);
  assert.match(cards, /userHasAccountManagerPermission\(user, item\.permission\)/);
  assert.match(page, /sessionStorage\.setItem/);
  assert.match(css, /\.am-dashboard-grid\s*\{[\s\S]*?display:\s*grid;/);
  assert.match(css, /grid-template-areas:[\s\S]*?"profile trends trends"/);
  assert.match(css, /@media \(max-width: 760px\)[\s\S]*?\.am-work-table-wrap\s*\{\s*display:\s*none;/);
  assert.match(css, /html\[dir="rtl"\] \.am-combination-chart/);
  assert.match(css, /:root\[data-theme="light"\] \.portal-shell--accountManager/);
});

test('dashboard quick actions and deep links stay contextual and permission-gated', () => {
  const cards = read('departments/account-management/frontend/components/dashboard/DashboardCards.jsx');
  const table = read('departments/account-management/frontend/components/dashboard/ActiveWorkTable.jsx');
  const shell = read('shared/frontend/components/shared/AppShell.jsx');
  for (const permission of [
    'account_manager.studio_requests.create',
    'account_manager.photographer_uploads.create',
    'account_manager.packages.view'
  ]) assert.match(cards, new RegExp(permission.replaceAll('.', '\\.')));
  assert.doesNotMatch(cards, /account_manager\.events\.create/);
  for (const route of [
    '/account-manager/studio-requests/new',
    '/account-manager/photographer-uploads',
    '/account-manager/packages'
  ]) assert.match(cards, new RegExp(route.replaceAll('/', '\\/')));
  assert.match(table, /item\.action\?\.href/);
  assert.match(shell, /account_manager\.studio_requests\.create/);
  assert.doesNotMatch(`${cards}\n${table}\n${shell}`, /direct[- ]message|public chat/i);
});

test('Account Manager light mode covers shared route surfaces and media failures degrade safely', () => {
  const css = read('app/frontend/styles.css');
  const mediaPage = read('departments/account-management/frontend/pages/MediaDeliveryPages.jsx');
  const english = read('app/frontend/i18n/locales/accountManager.en.js');
  const arabic = read('app/frontend/i18n/locales/accountManager.ar.js');

  const lightScope = ':root\\[data-theme="light"\\] \\.portal-shell--accountManager';
  for (const selector of [
    '\\.portal-panel',
    '\\.empty-state',
    '\\.portal-table th',
    '\\.field input',
    '\\.primary-button',
    '\\.asset-card',
    '\\.detail-preview'
  ]) assert.match(css, new RegExp(`${lightScope} ${selector}`));

  assert.match(css, /\.portal-shell--accountManager \.portal-sidebar,[\s\S]*?overflow-x:\s*hidden;/);
  assert.match(css, /\.portal-shell--accountManager \.portal-main\s*\{[\s\S]*?overflow-x:\s*hidden;/);
  assert.match(mediaPage, /onError=\{\(\) => setFailed\(true\)\}/);
  assert.match(mediaPage, /authorized-media-placeholder/);
  assert.match(english, /previewUnavailable/);
  assert.match(arabic, /previewUnavailable/);
});

test('Account Management media routes stay on scoped portal implementations', () => {
  const portal = read('shared/frontend/portals/PortalPage.jsx');
  const mediaPage = read('departments/account-management/frontend/pages/MediaDeliveryPages.jsx');
  const accountManagerApi = read('departments/account-management/frontend/services/accountManagerApi.js');
  const adminPortal = read('departments/account-management/frontend/AccountManagerAdminPortalPage.jsx');
  const adminPages = read('departments/account-management/frontend/pages/AccountManagerAdminMonitoringPages.jsx');
  const adminApi = read('departments/account-management/frontend/services/accountManagerAdminApi.js');

  const accountManagerDispatch = portal.indexOf("if (config.key === 'accountManager')");
  const sharedMediaDispatch = portal.indexOf("slug === 'media'");
  assert.ok(accountManagerDispatch >= 0 && accountManagerDispatch < sharedMediaDispatch);
  const sharedMediaBlock = portal.slice(sharedMediaDispatch, portal.indexOf("if (config.key === 'admin'", sharedMediaDispatch));
  assert.doesNotMatch(sharedMediaBlock, /accountManager/);
  assert.doesNotMatch(`${mediaPage}\n${accountManagerApi}`, /SemanticMediaSearchPanel|OneDriveImageSearchPanel|semanticMediaSearch|listOneDriveFiles/);
  assert.match(adminPortal, /case 'media': return <AccountManagerAdminMonitoringPage type="media"/);
  assert.match(adminPages, /media:\s*\{ loader: accountManagerAdminApi\.media/);
  assert.match(adminApi, /media:\s*\(params\) => get\('media'/);
});

test('Light mode keeps authentication and session-state screens readable', () => {
  const css = read('app/frontend/styles.css');
  const login = read('app/frontend/pages/LoginPage.jsx');

  for (const selector of [
    'body',
    '\\.auth-hero',
    '\\.auth-panel',
    '\\.auth-panel \\.field input',
    '\\.auth-panel \\.primary-button',
    '\\.portal-center \\.unauthorized-card'
  ]) assert.match(css, new RegExp(`:root\\[data-theme="light"\\] ${selector}`));

  assert.match(css, /:root\[data-theme="light"\] \.auth-hero\s*\{[\s\S]*?align-content:\s*center;/);
  assert.match(css, /:root\[data-theme="light"\] \.app-background-rays\s*\{[\s\S]*?opacity:\s*0\.13/);
  assert.match(login, /className="auth-shell"/);
  assert.match(login, /className="auth-panel"/);
});

test('Super Admin light mode covers management pages, overlays, tables, and dashboard cards', () => {
  const css = read('app/frontend/styles.css');
  const adminTasks = read('departments/admin/frontend/pages/AdminTaskManagementPage.jsx');
  const permissions = read('departments/admin/frontend/pages/PermissionManagementPage.jsx');

  const adminScope = ':root\\[data-theme="light"\\] \\.portal-shell--admin';
  for (const selector of [
    '\\.portal-main',
    '\\.portal-panel',
    '\\.role-stat-card',
    '\\.role-toolbar input',
    '\\.role-form-grid input',
    '\\.role-table th',
    '\\.permission-selection-banner',
    '\\.magic-bento-card'
  ]) assert.match(css, new RegExp(`${adminScope} ${selector}`));

  assert.match(css, /:root\[data-theme="light"\] \.role-drawer,/);
  assert.match(css, /\.portal-shell--admin \.portal-main\s*\{[\s\S]*?overflow-x:\s*hidden;/);
  assert.match(css, /\.portal-shell--admin \.role-table-shell\s*\{[\s\S]*?overflow:\s*auto;/);
  assert.match(adminTasks, /className="portal-panel admin-task-form"/);
  assert.match(permissions, /className="role-table permission-table"/);
});

test('Studio light mode covers admin and employee workflows without changing dark mode', () => {
  const css = read('app/frontend/styles.css');
  const studioAdmin = read('shared/frontend/portals/StudioAdminPages.jsx');
  const studioEmployee = read('shared/frontend/portals/StudioEmployeePages.jsx');
  const studioPortal = read('shared/frontend/portals/StudioPortalPages.jsx');
  const portalPage = read('shared/frontend/portals/PortalPage.jsx');

  const adminScope = ':root\\[data-theme="light"\\] \\.portal-shell--studioAdmin';
  const employeeScope = ':root\\[data-theme="light"\\] \\.portal-shell--studio';
  for (const selector of [
    '\\.portal-main',
    '\\.portal-panel',
    '\\.portal-table th',
    '\\.studio-form input',
    '\\.studio-review-list textarea',
    '\\.connection-card',
    '\\.magic-bento-card',
    '\\.studio-ticket-panel'
  ]) assert.match(css, new RegExp(`${adminScope} ${selector}`));

  for (const selector of [
    '\\.portal-main',
    '\\.portal-panel',
    '\\.studio-form input',
    '\\.studio-media-card',
    '\\.studio-ticket-panel'
  ]) assert.match(css, new RegExp(`${employeeScope} ${selector}`));

  assert.match(css, /\.portal-shell--studioAdmin \.portal-main,[\s\S]*?overflow-x:\s*hidden;/);
  assert.match(studioAdmin, /className="studio-review-list"/);
  assert.match(studioEmployee, /className="studio-drawer portal-panel"/);
  assert.match(studioPortal, /className="studio-media-grid/);
  assert.doesNotMatch(portalPage, /StudioAdminOneDrivePanel/);
});
