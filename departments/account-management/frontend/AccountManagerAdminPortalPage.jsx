import { useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { AccountManagerAdminDashboardPage, AccountManagerAdminProgressPage } from './pages/AccountManagerAdminDashboardPages.jsx';
import { AccountManagerAdminEventDetailPage, AccountManagerAdminEventsPage } from './pages/AccountManagerAdminEventsPage.jsx';
import { AccountManagerAdminAssignTaskPage, AccountManagerAdminTaskDetailPage, AccountManagerAdminTasksPage, AccountManagerAdminTeamPage } from './pages/AccountManagerAdminTeamPages.jsx';
import { AccountManagerAdminAssignmentsPage } from './pages/AccountManagerAdminAssignmentsPage.jsx';
import { AccountManagerAdminAnnouncementsPage, AccountManagerAdminMonitoringPage, AccountManagerAdminNotificationsPage, AccountManagerAdminReportsPage } from './pages/AccountManagerAdminMonitoringPages.jsx';
import { CalendarPage } from '@shared/portals/CalendarPage.jsx';
import { departmentPortalConfigs } from '@departments/registry.js';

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
