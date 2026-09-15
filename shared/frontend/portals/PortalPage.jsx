import { lazy, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import MagicBento from '../components/MagicBento.jsx';
import { getPortalDashboard, getPortalResource } from '../services/api.js';
import { DataTable } from '../components/shared/DataTable.jsx';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { PermissionGate } from '../components/shared/PermissionGate.jsx';
import { useAuth } from '../auth/AuthProvider.jsx';
import { canAccessPortal, departmentResourceEndpoints, getDashboardPath, getPagePermission } from '@departments/registry.js';
import { isProductionFeatureActive } from '@shared/config/productionNavigation.js';
import { Trans, useTranslation } from 'react-i18next';

const lazyNamed = (loader, exportName) => lazy(() => loader().then((module) => ({ default: module[exportName] })));
const AccountManagerPortalPage = lazyNamed(() => import('@departments/account-management/frontend/AccountManagerPortalPage.jsx'), 'AccountManagerPortalPage');
const AccountManagerAdminPortalPage = lazyNamed(() => import('@departments/account-management/frontend/AccountManagerAdminPortalPage.jsx'), 'AccountManagerAdminPortalPage');
const AdminTaskManagementPage = lazyNamed(() => import('@departments/admin/frontend/pages/AdminTaskManagementPage.jsx'), 'AdminTaskManagementPage');
const EmailTemplatesPage = lazyNamed(() => import('@departments/admin/frontend/pages/AdminSecuritySettingsPage.jsx'), 'EmailTemplatesPage');
const NotificationSettingsPage = lazyNamed(() => import('@departments/admin/frontend/pages/AdminSecuritySettingsPage.jsx'), 'NotificationSettingsPage');
const PasswordPolicyPage = lazyNamed(() => import('@departments/admin/frontend/pages/AdminSecuritySettingsPage.jsx'), 'PasswordPolicyPage');
const TwoFactorSettingsPage = lazyNamed(() => import('@departments/admin/frontend/pages/AdminSecuritySettingsPage.jsx'), 'TwoFactorSettingsPage');
const MicrosoftIntegrationPage = lazyNamed(() => import('@departments/admin/frontend/pages/MicrosoftIntegrationPage.jsx'), 'MicrosoftIntegrationPage');
const RoleManagementPage = lazyNamed(() => import('@departments/admin/frontend/pages/RoleManagementPage.jsx'), 'RoleManagementPage');
const UserManagementPage = lazyNamed(() => import('@departments/admin/frontend/pages/UserManagementPage.jsx'), 'UserManagementPage');
const CalendarPage = lazyNamed(() => import('./CalendarPage.jsx'), 'CalendarPage');
const PermissionManagementPage = lazyNamed(() => import('@departments/admin/frontend/pages/PermissionManagementPage.jsx'), 'PermissionManagementPage');
const StudioAdminPage = lazyNamed(() => import('./StudioAdminPages.jsx'), 'StudioAdminPage');
const OneDriveMediaLibraryPage = lazyNamed(() => import('./StudioAdminPages.jsx'), 'OneDriveMediaLibraryPage');
const StudioEmployeeTasksPage = lazyNamed(() => import('./StudioEmployeePages.jsx'), 'StudioEmployeeTasksPage');
const StudioTicketsPage = lazyNamed(() => import('./StudioCollaborationPages.jsx'), 'StudioTicketsPage');
const StudioPortalPage = lazyNamed(() => import('./StudioPortalPages.jsx'), 'StudioPortalPage');
const NotificationsPage = lazyNamed(() => import('../components/shared/NotificationsPage.jsx'), 'NotificationsPage');
const AnnouncementsPage = lazyNamed(() => import('../components/shared/AnnouncementsPage.jsx'), 'AnnouncementsPage');

function normalizeRows(payload) {
  if (!payload) return [];
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload.assets)) return payload.assets;
  if (Array.isArray(payload.summary)) return payload.summary;
  return Object.entries(payload).map(([key, value]) => ({
    id: key,
    key,
    value: typeof value === 'object' ? JSON.stringify(value) : String(value)
  }));
}

function getColumns(rows, t) {
  const sample = rows[0] || {};
  const keys = Object.keys(sample).filter((key) => !['password', 'passwordHash'].includes(key)).slice(0, 5);
  if (!keys.length) return [{ key: 'value', label: t('fields.value') }];
  return keys.map((key) => ({ key, label: t(`fields.${key}`, { defaultValue: key.replaceAll('_', ' ') }) }));
}

function getPathSlug(path) {
  return path.split('/').filter(Boolean).pop() || '';
}

function Dashboard({ config }) {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const { t } = useTranslation();

  useEffect(() => {
    let cancelled = false;
    getPortalDashboard(config.prefix)
      .then((response) => {
        if (!cancelled) setDashboard(response.data);
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      });
    return () => {
      cancelled = true;
    };
  }, [config.prefix]);

  if (error) return <EmptyState title={t('dashboard.loadError')} message={error} />;
  if (!dashboard) return <LoadingState label={t('dashboard.loading')} />;

  const actionCards = config.nav.filter((entry) => isProductionFeatureActive(config.key, Array.isArray(entry) ? entry[1] : entry.route)).map((entry, index) => {
    const [label, path] = Array.isArray(entry) ? entry : [entry.label, entry.route];
    return ({
    label,
    slug: getPathSlug(path),
    path,
    value: dashboard.cards?.[index]?.value || null,
    });
  });

  const cardsBySlug = Object.fromEntries(actionCards.map((card) => [card.slug, card]));
  const adminDashboardTitles = {
    dashboard: t('dashboard.adminTitles.dashboard'),
    users: t('dashboard.adminTitles.users'),
    tasks: t('dashboard.adminTitles.tasks'),
    roles: t('dashboard.adminTitles.roles'),
    permissions: t('dashboard.adminTitles.permissions'),
    departments: t('dashboard.adminTitles.departments')
  };
  const studioAdminMagicBentoItems = [
    {
      slug: 'progress',
      label: t('dashboard.cardLabels.overview'),
      title: t('dashboard.adminTitles.dashboard'),
      description: t('dashboard.centralizedData'),
      icon: 'dot',
      value: cardsBySlug.progress?.value ?? null,
    },
    {
      slug: 'team-tasks',
      label: t('dashboard.cardLabels.teamwork'),
      title: t('dashboard.studioAdminTitles.teamTasks'),
      description: t('dashboard.assetsPrepared'),
      icon: 'dot',
      value: cardsBySlug['team-tasks']?.value ?? null,
      enableStars: true,
    },
    {
      slug: 'assign-task',
      label: t('dashboard.cardLabels.efficiency'),
      title: t('dashboard.studioAdminTitles.assignTask'),
      description: t('dashboard.assetsNeedingApproval'),
      icon: 'dot',
      value: cardsBySlug['assign-task']?.value ?? null,
    },
    {
      slug: 'reassign',
      label: t('dashboard.cardLabels.connectivity'),
      title: t('dashboard.studioAdminTitles.reassignTasks'),
      description: t('dashboard.activeCrossTeamRequests'),
      icon: 'dot',
      value: cardsBySlug.reassign?.value ?? null,
    },
    {
      slug: 'media',
      label: t('dashboard.cardLabels.protection'),
      title: t('dashboard.studioAdminTitles.mediaLibrary'),
      description: t('dashboard.studioMediaDescription'),
      icon: 'dot',
      value: cardsBySlug.media?.value ?? null,
    },
  ]
    .map((item) => {
      const card = cardsBySlug[item.slug];
      return card
        ? {
            ...item,
            onClick: () => navigate(card.path),
          }
        : null;
    })
    .filter(Boolean);

  const genericItems = actionCards.slice(0, 6).map((card, index) => ({
    label: t(`dashboard.cardLabels.${['insights', 'overview', 'teamwork', 'efficiency', 'connectivity', 'protection'][index] || 'overview'}`),
    title: config.key === 'admin'
      ? (adminDashboardTitles[card.slug] || card.label)
      : card.label.replace(/^Studio\s+/i, '').replace(/^Assign Studio /i, 'Assign '),
    description: dashboard.cards?.[index]?.note || t('dashboard.goToPage', { page: card.label.toLocaleLowerCase() }),
    icon: card.slug === 'dashboard' ? 'grid' : card.slug.includes('logs') ? 'list' : 'dot',
    value: card.value,
    enableStars: index === 2,
    onClick: () => navigate(card.path),
  }));

  return (
    <section className="portal-page portal-page--bento">
      <MagicBento
        items={config.key === 'studioAdmin' ? studioAdminMagicBentoItems : genericItems}
        enableSpotlight
        enableBorderGlow
        enableTilt
        enableMagnetism
        clickEffect
        spotlightRadius={320}
      />
    </section>
  );
}

function ResourcePage({ config, slug, title }) {
  const endpoint = departmentResourceEndpoints[`${config.key}:${slug}`];
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(Boolean(endpoint));
  const [error, setError] = useState('');
  const { t } = useTranslation();

  useEffect(() => {
    let cancelled = false;
    if (!endpoint) return undefined;

    setLoading(true);
    getPortalResource(endpoint)
      .then((response) => {
        if (!cancelled) setRows(normalizeRows(response.data));
      })
      .catch((requestError) => {
        if (!cancelled) setError(requestError.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [endpoint]);

  const permission = getPagePermission(config, slug);
  const content = useMemo(() => {
    if (loading) return <LoadingState label={t('resource.loading', { title })} />;
    if (error) return <EmptyState title={t('resource.dataError')} message={error} />;
    if (endpoint && rows.length) return <DataTable columns={getColumns(rows, t)} rows={rows} />;
    if (endpoint) return <EmptyState title={t('resource.noRecords')} message={t('resource.populateFrom', { title, endpoint })} />;

    return (
      <div className="portal-panel">
        <h2>{title}</h2>
        <p><Trans i18nKey="resource.workspaceDescription" values={{ path: `/${config.prefix}` }} components={{ technical: <code /> }} /></p>
      </div>
    );
  }, [config.prefix, endpoint, error, loading, rows, t, title]);

  return (
    <section className="portal-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{config.titleKey ? t(config.titleKey, { defaultValue: config.title }) : config.title}</p>
        <h2>{title}</h2>
      </div>
      {permission ? (
        <PermissionGate permission={permission} fallback={<EmptyState title={t('access.permissionRequired')} message={t('access.permissionMessage', { permission })} />}>
          {content}
        </PermissionGate>
      ) : content}
    </section>
  );
}

export function PortalPage({ config }) {
  const params = useParams();
  const slug = params['*'] || 'dashboard';
  const { t } = useTranslation();
  const pageKey = slug.replace(/[-/]/g, '_');
  const title = t(`portals.${config.key}.pages.${pageKey}`, { defaultValue: config.pages[slug] || config.pages.dashboard });
  const { user } = useAuth();

  if (config.key === 'admin' && slug === 'system-logs') return <Navigate to="/super-admin/system/logs" replace />;

  if (!canAccessPortal(user, config)) {
    return <Navigate to={getDashboardPath(user)} replace />;
  }

  if (config.key === 'studioAdmin' && ['events', 'reviews', 'publications'].includes(slug)) {
    return <Navigate to="/studio-admin/dashboard" replace />;
  }

  if (!isProductionFeatureActive(config.key, `/${config.prefix}/${slug}`)) {
    return <EmptyState title={t('resource.featureUnavailable')} message={t('resource.featureUnavailableMessage')} />;
  }

  if (slug === 'announcements' || slug.startsWith('announcements/')) {
    return <AnnouncementsPage />;
  }

  if (config.key === 'accountManager') {
    return <AccountManagerPortalPage />;
  }

  if (config.key === 'accountManagerAdmin') {
    return <AccountManagerAdminPortalPage />;
  }

  if (
    slug === 'media'
    && ['studio', 'studioAdmin', 'manager', 'admin'].includes(config.key)
  ) {
    return <OneDriveMediaLibraryPage />;
  }

  if (config.key === 'admin' && slug === 'roles') {
    return <RoleManagementPage />;
  }

  if (config.key === 'admin' && slug === 'users') {
    return <UserManagementPage />;
  }

  if (config.key === 'admin' && slug === 'tasks') {
    return <AdminTaskManagementPage />;
  }

  if (config.key === 'admin' && slug === 'permissions') {
    return <PermissionManagementPage />;
  }

  if (config.key === 'admin' && slug === 'microsoft') {
    return <MicrosoftIntegrationPage />;
  }

  if (config.key === 'admin' && slug === '2fa') {
    return <TwoFactorSettingsPage />;
  }

  if (config.key === 'admin' && slug === 'password-policy') {
    return <PasswordPolicyPage />;
  }

  if (config.key === 'admin' && slug === 'notifications') {
    return <NotificationSettingsPage />;
  }

  if (config.key === 'admin' && slug === 'email-templates') {
    return <EmailTemplatesPage />;
  }

  if (['studio', 'studioAdmin', 'manager'].includes(config.key) && slug === 'notifications') {
    return <NotificationsPage />;
  }

  if (slug === 'calendar') {
    return <CalendarPage config={config} title={title} />;
  }

  if (config.key === 'studioAdmin') {
    return <StudioAdminPage slug={slug} title={title} config={config} />;
  }

  if (config.key === 'studio' && ['metadata', 'upload', 'pr', 'reviews', 'tickets', 'notes', 'chat'].includes(slug)) {
    return <Navigate to={slug === 'metadata' ? '/studio/media' : '/studio/tasks'} replace />;
  }

  if (config.key === 'studio' && slug === 'requests') {
    return <StudioTicketsPage scope="studio" mode="requests" />;
  }

  if (config.key === 'studio' && (slug === 'tasks' || slug.startsWith('tasks/'))) {
    return <StudioEmployeeTasksPage title={config.pages.tasks} config={config} />;
  }

  if (
    config.key === 'studio'
    && ['dashboard', 'media', 'upload-data', 'publish', 'uploads', 'archive'].includes(slug)
  ) {
    return <StudioPortalPage slug={slug} title={title} config={config} />;
  }


  if (slug === 'dashboard') {
    return <Dashboard config={config} />;
  }

  return <ResourcePage config={config} slug={slug} title={title} />;
}
