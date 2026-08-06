import { lazy } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { departmentPortalConfigs } from '@departments/registry.js';
import { OneDriveMediaLibraryPage } from '@shared/portals/StudioAdminPages.jsx';

const lazyNamed = (loader, exportName) => lazy(() => loader().then((module) => ({ default: module[exportName] })));
const dashboardPages = () => import('./pages/AccountManagerAdminDashboardPages.jsx');
const eventPages = () => import('./pages/AccountManagerAdminEventsPage.jsx');
const teamPages = () => import('./pages/AccountManagerAdminTeamPages.jsx');
const monitoringPages = () => import('./pages/AccountManagerAdminMonitoringPages.jsx');
const AccountManagerAdminDashboardPage = lazyNamed(dashboardPages, 'AccountManagerAdminDashboardPage');
const AccountManagerAdminProgressPage = lazyNamed(dashboardPages, 'AccountManagerAdminProgressPage');
const AccountManagerAdminEventDetailPage = lazyNamed(eventPages, 'AccountManagerAdminEventDetailPage');
const AccountManagerAdminEventsPage = lazyNamed(eventPages, 'AccountManagerAdminEventsPage');
const AccountManagerAdminAssignTaskPage = lazyNamed(teamPages, 'AccountManagerAdminAssignTaskPage');
const AccountManagerAdminTaskDetailPage = lazyNamed(teamPages, 'AccountManagerAdminTaskDetailPage');
const AccountManagerAdminTasksPage = lazyNamed(teamPages, 'AccountManagerAdminTasksPage');
const AccountManagerAdminTeamPage = lazyNamed(teamPages, 'AccountManagerAdminTeamPage');
const AccountManagerAdminAssignmentsPage = lazyNamed(() => import('./pages/AccountManagerAdminAssignmentsPage.jsx'), 'AccountManagerAdminAssignmentsPage');
const AccountManagerAdminAnnouncementsPage = lazyNamed(monitoringPages, 'AccountManagerAdminAnnouncementsPage');
const AccountManagerAdminMonitoringPage = lazyNamed(monitoringPages, 'AccountManagerAdminMonitoringPage');
const AccountManagerAdminNotificationsPage = lazyNamed(monitoringPages, 'AccountManagerAdminNotificationsPage');
const AccountManagerAdminReportsPage = lazyNamed(monitoringPages, 'AccountManagerAdminReportsPage');
const CalendarPage = lazyNamed(() => import('@shared/portals/CalendarPage.jsx'), 'CalendarPage');

export function AccountManagerAdminPortalPage() {
  const { t } = useTranslation();
  const segments = (useParams()['*'] || 'dashboard').split('/').filter(Boolean);
  const [section = 'dashboard', resourceId, extra] = segments;
  if (extra || segments.length > 2) return <EmptyState title={t('accountManagerAdmin.states.notFound')} message={t('accountManagerAdmin.states.notFound')} />;
  switch (section) {
    case 'dashboard': return <AccountManagerAdminDashboardPage />;
    case 'progress': return <AccountManagerAdminProgressPage />;
    case 'calendar': return <CalendarPage config={{ ...departmentPortalConfigs.accountManagerAdmin, key: 'accountManagerAdmin' }} title={departmentPortalConfigs.accountManagerAdmin.pages.calendar} />;
    case 'tasks': return resourceId === 'assign' ? <AccountManagerAdminAssignTaskPage /> : resourceId ? <AccountManagerAdminTaskDetailPage taskId={resourceId} /> : <AccountManagerAdminTasksPage />;
    case 'team': return <AccountManagerAdminTeamPage userId={resourceId} />;
    case 'assignments': return <AccountManagerAdminAssignmentsPage />;
    case 'clients': return <AccountManagerAdminMonitoringPage type="clients" resourceId={resourceId} />;
    case 'events': return resourceId ? <AccountManagerAdminEventDetailPage eventId={resourceId} /> : <AccountManagerAdminEventsPage />;
    case 'media': return <OneDriveMediaLibraryPage />;
    case 'studio-requests': return <AccountManagerAdminMonitoringPage type="studioRequests" resourceId={resourceId} />;
    case 'packages': return <AccountManagerAdminMonitoringPage type="packages" resourceId={resourceId} />;
    case 'photo-updates': return <AccountManagerAdminMonitoringPage type="photoUpdates" resourceId={resourceId} />;
    case 'photographer-tasks': return <AccountManagerAdminMonitoringPage type="photographerTasks" resourceId={resourceId} />;
    case 'uploads': return <AccountManagerAdminMonitoringPage type="uploads" />;
    case 'proposals': return <AccountManagerAdminMonitoringPage type="proposals" resourceId={resourceId} />;
    case 'announcements': return <AccountManagerAdminAnnouncementsPage />;
    case 'reports': return <AccountManagerAdminReportsPage />;
    case 'activity': return <AccountManagerAdminMonitoringPage type="activity" />;
    case 'notifications': return <AccountManagerAdminNotificationsPage />;
    default: return <EmptyState title={t('accountManagerAdmin.states.notFound')} message={t('accountManagerAdmin.states.notFound')} />;
  }
}
