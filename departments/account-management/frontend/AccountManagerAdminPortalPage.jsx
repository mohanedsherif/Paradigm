import { lazy } from 'react';
import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { departmentPortalConfigs } from '@departments/registry.js';

const lazyNamed = (loader, exportName) => lazy(() => loader().then((module) => ({ default: module[exportName] })));
const dashboardPages = () => import('./pages/AccountManagerAdminDashboardPages.jsx');
const eventPages = () => import('./pages/AccountManagerAdminEventsPage.jsx');
const teamPages = () => import('./pages/AccountManagerAdminTeamPages.jsx');
const monitoringPages = () => import('./pages/AccountManagerAdminMonitoringPages.jsx');
const AccountManagerAdminDashboardPage = lazyNamed(dashboardPages, 'AccountManagerAdminDashboardPage');
const AccountManagerAdminEventDetailPage = lazyNamed(eventPages, 'AccountManagerAdminEventDetailPage');
const AccountManagerAdminEventsPage = lazyNamed(eventPages, 'AccountManagerAdminEventsPage');
const AccountManagerAdminAssignTaskPage = lazyNamed(teamPages, 'AccountManagerAdminAssignTaskPage');
const AccountManagerAdminTaskDetailPage = lazyNamed(teamPages, 'AccountManagerAdminTaskDetailPage');
const AccountManagerAdminTeamPerformancePage = lazyNamed(() => import('./pages/AccountManagerAdminTeamPerformancePage.jsx'), 'AccountManagerAdminTeamPerformancePage');
const AccountManagerAdminAssignmentsPage = lazyNamed(() => import('./pages/AccountManagerAdminAssignmentsPage.jsx'), 'AccountManagerAdminAssignmentsPage');
const AccountManagerAdminAnnouncementsPage = lazyNamed(monitoringPages, 'AccountManagerAdminAnnouncementsPage');
const AccountManagerAdminMonitoringPage = lazyNamed(monitoringPages, 'AccountManagerAdminMonitoringPage');
const AccountManagerAdminCreatePhotographerTaskPage = lazyNamed(monitoringPages, 'AccountManagerAdminCreatePhotographerTaskPage');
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
    case 'calendar': return <CalendarPage config={{ ...departmentPortalConfigs.accountManagerAdmin, key: 'accountManagerAdmin' }} title={departmentPortalConfigs.accountManagerAdmin.pages.calendar} />;
    case 'tasks': return resourceId === 'assign' ? <AccountManagerAdminAssignTaskPage /> : resourceId ? <AccountManagerAdminTaskDetailPage taskId={resourceId} /> : <EmptyState title={t('accountManagerAdmin.states.notFound')} message={t('accountManagerAdmin.states.notFound')} />;
    case 'team': return <AccountManagerAdminTeamPerformancePage userId={resourceId} />;
    case 'team-performance': return <AccountManagerAdminTeamPerformancePage />;
    case 'assignments': return <AccountManagerAdminAssignmentsPage />;
    case 'clients': return <AccountManagerAdminMonitoringPage type="clients" resourceId={resourceId} />;
    case 'events': return resourceId ? <AccountManagerAdminEventDetailPage eventId={resourceId} /> : <AccountManagerAdminEventsPage />;
    case 'media': return <AccountManagerAdminMonitoringPage type="media" resourceId={resourceId} />;
    case 'studio-requests': return <AccountManagerAdminMonitoringPage type="studioRequests" resourceId={resourceId} />;
    case 'packages': return <AccountManagerAdminMonitoringPage type="packages" resourceId={resourceId} />;
    case 'photo-updates': return <AccountManagerAdminMonitoringPage type="photoUpdates" resourceId={resourceId} />;
    case 'photographer-tasks': return resourceId === 'new' ? <AccountManagerAdminCreatePhotographerTaskPage /> : <AccountManagerAdminMonitoringPage type="photographerTasks" resourceId={resourceId} />;
    case 'uploads': return <AccountManagerAdminMonitoringPage type="uploads" />;
    case 'proposals': return <AccountManagerAdminMonitoringPage type="proposals" resourceId={resourceId} />;
    case 'announcements': return <AccountManagerAdminAnnouncementsPage />;
    case 'reports': return <AccountManagerAdminReportsPage />;
    case 'activity': return <AccountManagerAdminMonitoringPage type="activity" />;
    case 'notifications': return <AccountManagerAdminNotificationsPage />;
    default: return <EmptyState title={t('accountManagerAdmin.states.notFound')} message={t('accountManagerAdmin.states.notFound')} />;
  }
}
