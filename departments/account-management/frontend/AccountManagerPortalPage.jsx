import { Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { AccountManagerDashboardPage, AccountManagerTaskDetailPage, AccountManagerTasksPage } from './pages/DashboardTasksPages.jsx';
import { AccountManagerClientDetailPage, AccountManagerClientsEventsPage, AccountManagerEventWorkspacePage } from './pages/ClientsEventsPages.jsx';
import { AccountManagerFeedbackPage, AccountManagerMediaPage, AccountManagerPackageDetailPage, AccountManagerPackagesPage, AccountManagerPhotoUpdatesPage } from './pages/MediaDeliveryPages.jsx';
import { AccountManagerPhotographerTasksPage, AccountManagerPhotographerUploadsPage, AccountManagerStudioRequestsPage } from './pages/RequestPhotographyPages.jsx';
import { AccountManagerNotificationsPage, AccountManagerProposalsPage, AccountManagerRequestsPage, AccountManagerTeamPage } from './pages/CommercialTrackingPages.jsx';
import { CalendarPage } from '@shared/portals/CalendarPage.jsx';
import { departmentPortalConfigs } from '@departments/registry.js';
import { AiAssistantPage } from './pages/AiAssistantPages.jsx';

function legacyRedirect(segment) {
  const redirects = {
    'clients-events': '/account-manager/clients',
    'event-media': '/account-manager/media',
    studies: '/account-manager/proposals',
    comments: '/account-manager/feedback',
  };
  return redirects[segment] || null;
}

export function AccountManagerPortalPage() {
  const { t } = useTranslation();
  const wildcard = useParams()['*'] || 'dashboard';
  const segments = wildcard.split('/').filter(Boolean);
  const [section = 'dashboard', resourceId, extra] = segments;
  const redirect = legacyRedirect(section);
  if (redirect) return <Navigate to={redirect} replace />;
  if (section === 'photography') {
    if (resourceId === 'tasks') return extra ? <AccountManagerPhotographerTasksPage taskId={extra} /> : <AccountManagerPhotographerTasksPage />;
    if (resourceId === 'upload-activity') return <AccountManagerPhotographerUploadsPage activity />;
    return <Navigate to="/account-manager/photography/tasks" replace />;
  }
  if (section === 'ai-assistant') {
    if (!resourceId || resourceId === 'meetings') return <AiAssistantPage view="meetings" meetingId={extra} />;
    if (resourceId === 'review') return <AiAssistantPage view="review" meetingId={extra} />;
    if (resourceId === 'client-knowledge' && !extra) return <AiAssistantPage view="knowledge" />;
    if (resourceId === 'connection' && !extra) return <AiAssistantPage view="connection" />;
    return <EmptyState title={t('accountManager.states.notFound')} message={t('accountManager.states.notFoundMessage')} />;
  }
  if (extra || segments.length > 2) return <EmptyState title={t('accountManager.states.notFound')} message={t('accountManager.states.notFoundMessage')} />;

  switch (section) {
    case 'dashboard': return <AccountManagerDashboardPage />;
    case 'calendar': return <CalendarPage config={{ ...departmentPortalConfigs.accountManager, key: 'accountManager' }} title={departmentPortalConfigs.accountManager.pages.calendar} />;
    case 'tasks': return resourceId ? <AccountManagerTaskDetailPage taskId={resourceId} /> : <AccountManagerTasksPage />;
    case 'clients': return resourceId ? <AccountManagerClientDetailPage clientId={resourceId} /> : <AccountManagerClientsEventsPage />;
    case 'events': return resourceId ? <AccountManagerEventWorkspacePage eventId={resourceId} /> : <Navigate to="/account-manager/clients" replace />;
    case 'media': return <AccountManagerMediaPage mediaId={resourceId} />;
    case 'packages': return resourceId ? <AccountManagerPackageDetailPage packageId={resourceId} /> : <AccountManagerPackagesPage />;
    case 'studio-requests': return <AccountManagerStudioRequestsPage requestId={resourceId !== 'new' ? resourceId : undefined} create={resourceId === 'new'} />;
    case 'feedback': return <AccountManagerFeedbackPage feedbackId={resourceId} />;
    case 'photo-updates': return <AccountManagerPhotoUpdatesPage requestId={resourceId !== 'new' ? resourceId : undefined} create={resourceId === 'new'} />;
    case 'photographer-uploads': return <AccountManagerPhotographerUploadsPage batchId={resourceId} />;
    case 'photographer-tasks': return resourceId ? <AccountManagerPhotographerTasksPage taskId={resourceId} /> : <Navigate to="/account-manager/photography/tasks" replace />;
    case 'proposals': return <AccountManagerProposalsPage proposalId={resourceId} />;
    case 'requests': return <AccountManagerRequestsPage />;
    case 'notifications': return <AccountManagerNotificationsPage />;
    case 'team': return <AccountManagerTeamPage userId={resourceId} />;
    default: return <EmptyState title={t('accountManager.states.notFound')} message={t('accountManager.states.notFoundMessage')} />;
  }
}
