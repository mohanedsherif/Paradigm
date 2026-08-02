import { lazy } from 'react';
import { Navigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { departmentPortalConfigs } from '@departments/registry.js';

const lazyNamed = (loader, exportName) => lazy(() => loader().then((module) => ({ default: module[exportName] })));
const dashboardPages = () => import('./pages/DashboardTasksPages.jsx');
const clientEventPages = () => import('./pages/ClientsEventsPages.jsx');
const mediaDeliveryPages = () => import('./pages/MediaDeliveryPages.jsx');
const photographyPages = () => import('./pages/RequestPhotographyPages.jsx');
const commercialPages = () => import('./pages/CommercialTrackingPages.jsx');
const AccountManagerDashboardPage = lazyNamed(dashboardPages, 'AccountManagerDashboardPage');
const AccountManagerTaskDetailPage = lazyNamed(dashboardPages, 'AccountManagerTaskDetailPage');
const AccountManagerTasksPage = lazyNamed(dashboardPages, 'AccountManagerTasksPage');
const AccountManagerClientDetailPage = lazyNamed(clientEventPages, 'AccountManagerClientDetailPage');
const AccountManagerClientsEventsPage = lazyNamed(clientEventPages, 'AccountManagerClientsEventsPage');
const AccountManagerEventWorkspacePage = lazyNamed(clientEventPages, 'AccountManagerEventWorkspacePage');
const AccountManagerFeedbackPage = lazyNamed(mediaDeliveryPages, 'AccountManagerFeedbackPage');
const AccountManagerMediaPage = lazyNamed(mediaDeliveryPages, 'AccountManagerMediaPage');
const AccountManagerPackageDetailPage = lazyNamed(mediaDeliveryPages, 'AccountManagerPackageDetailPage');
const AccountManagerPackagesPage = lazyNamed(mediaDeliveryPages, 'AccountManagerPackagesPage');
const AccountManagerPhotoUpdatesPage = lazyNamed(mediaDeliveryPages, 'AccountManagerPhotoUpdatesPage');
const AccountManagerPhotographerTasksPage = lazyNamed(photographyPages, 'AccountManagerPhotographerTasksPage');
const AccountManagerPhotographerUploadsPage = lazyNamed(photographyPages, 'AccountManagerPhotographerUploadsPage');
const AccountManagerStudioRequestsPage = lazyNamed(photographyPages, 'AccountManagerStudioRequestsPage');
const AccountManagerNotificationsPage = lazyNamed(commercialPages, 'AccountManagerNotificationsPage');
const AccountManagerProposalsPage = lazyNamed(commercialPages, 'AccountManagerProposalsPage');
const AccountManagerRequestsPage = lazyNamed(commercialPages, 'AccountManagerRequestsPage');
const AccountManagerTeamPage = lazyNamed(commercialPages, 'AccountManagerTeamPage');
const CalendarPage = lazyNamed(() => import('@shared/portals/CalendarPage.jsx'), 'CalendarPage');
const AiAssistantPage = lazyNamed(() => import('./pages/AiAssistantPages.jsx'), 'AiAssistantPage');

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
