import { useEffect, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider.jsx';
import MagicBento from '../components/MagicBento.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { disconnectOneDrive, getOneDriveAuthorizeUrl, getPortalDashboard, getPortalResource } from '../services/api.js';
import { DataTable } from '../components/shared/DataTable.jsx';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { PermissionGate } from '../components/shared/PermissionGate.jsx';
import { useMediaWorkspace } from '../hooks/useMediaWorkspace.js';
import { departmentResourceEndpoints, getPagePermission } from '@departments/registry.js';
import { AdminTaskManagementPage } from '@departments/admin/frontend/pages/AdminTaskManagementPage.jsx';
import { MicrosoftIntegrationPage } from '@departments/admin/frontend/pages/MicrosoftIntegrationPage.jsx';
import { RoleManagementPage } from '@departments/admin/frontend/pages/RoleManagementPage.jsx';
import { UserManagementPage } from '@departments/admin/frontend/pages/UserManagementPage.jsx';
import { AssignedTasksPage } from './AssignedTasksPage.jsx';
import { PermissionManagementPage } from '@departments/admin/frontend/pages/PermissionManagementPage.jsx';
import { StudioAdminPage } from './StudioAdminPages.jsx';
import { StudioPortalPage } from './StudioPortalPages.jsx';
import {
  translatePortalNavigation,
  translatePortalPage,
  translatePortalTitle
} from '@app/i18n/portal.js';
import { useLocaleFormat } from '@app/i18n/format.js';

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

function getColumns(rows, t, format) {
  const sample = rows[0] || {};
  const keys = Object.keys(sample).filter((key) => !['password', 'passwordHash'].includes(key)).slice(0, 5);
  if (!keys.length) return [{ key: 'value', label: t('fields.value') }];
  return keys.map((key) => ({
    key,
    label: t(`fields.${key}`, { defaultValue: key.replaceAll('_', ' ').replace(/([a-z])([A-Z])/g, '$1 $2') }),
    direction: /(^id$|Id$|email|url|path|key|checksum)/i.test(key) ? 'ltr' : 'auto',
    render: (row) => {
      const value = row[key];
      if (value === null || value === undefined || value === '') return t('common.notAvailable');
      if (typeof value === 'boolean') return t(value ? 'common.yes' : 'common.no');
      if (key === 'key') return t(`fields.${value}`, { defaultValue: String(value).replaceAll('_', ' ') });
      if (['status', 'priority', 'role', 'department'].includes(key)) {
        return t(`${key}.${String(value).toUpperCase()}`, { defaultValue: String(value).replaceAll('_', ' ') });
      }
      if (/(At|Date|deadline)$/i.test(key)) return format.date(value, { dateStyle: 'medium', timeStyle: /At$/i.test(key) ? 'short' : undefined });
      if (typeof value === 'number' && /(count|total|assets|events|clients|tasks)$/i.test(key)) return format.number(value);
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
  }));
}

function getPathSlug(path) {
  return path.split('/').filter(Boolean).pop() || '';
}

function StudioAdminOneDrivePanel() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { workspace, refreshWorkspace, setError: setWorkspaceError } = useMediaWorkspace();
  const [message, setMessage] = useState('');
  const [actionError, setActionError] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const oneDriveConnection = workspace.integrations?.oneDrive || { connected: false, provider: 'OneDrive' };
  const canManage = user?.role === 'super_admin';

  useEffect(() => {
    const url = new URL(window.location.href);
    const oneDriveStatus = url.searchParams.get('onedrive');
    const oneDriveMessage = url.searchParams.get('message');

    if (!oneDriveStatus) {
      return;
    }

    if (oneDriveStatus === 'connected') {
      setMessage(t('oneDrive.connectedSuccess'));
      setActionError('');
      refreshWorkspace().catch(() => {});
    } else {
      setActionError(oneDriveMessage || t('oneDrive.connectionFailed'));
      setWorkspaceError(oneDriveMessage || t('oneDrive.connectionFailed'));
    }

    url.searchParams.delete('onedrive');
    url.searchParams.delete('message');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, [refreshWorkspace, setWorkspaceError, t]);

  async function handleConnectOneDrive() {
    setIsConnecting(true);
    setMessage('');
    setActionError('');

    try {
      const response = await getOneDriveAuthorizeUrl();
      window.location.assign(response.data.authorizeUrl);
    } catch (requestError) {
      setActionError(requestError.message);
      setIsConnecting(false);
    }
  }

  async function handleDisconnectOneDrive() {
    setIsDisconnecting(true);
    setMessage('');
    setActionError('');

    try {
      await disconnectOneDrive();
      await refreshWorkspace();
      setMessage(t('oneDrive.disconnected'));
    } catch (requestError) {
      setActionError(requestError.message);
    } finally {
      setIsDisconnecting(false);
    }
  }

  return (
    <section className="portal-panel portal-panel--glass">
      <div className="section-intro">
        <p className="eyebrow">{t('oneDrive.microsoftGraph')}</p>
        <h2>{t('oneDrive.connection')}</h2>
      </div>

      <div className="connection-card">
        <StatusBadge
          status={oneDriveConnection.connected ? 'online' : 'offline'}
          label={t('oneDrive.label')}
        />
        <div className="connection-card__copy">
          <strong>{oneDriveConnection.connected ? t('oneDrive.readyToSync') : t('oneDrive.notConnected')}</strong>
          <p>
            {oneDriveConnection.connected
              ? t('oneDrive.linkedAccount', {
                  account: oneDriveConnection.account?.displayName || t('oneDrive.microsoftAccount'),
                  drive: oneDriveConnection.drive?.driveType || t('oneDrive.label')
                })
              : t('oneDrive.connectDescription')}
          </p>
        </div>
      </div>

      {oneDriveConnection.connected ? (
        <p>
          {t('oneDrive.account')}: <strong dir="auto">{oneDriveConnection.account?.email || oneDriveConnection.account?.displayName || t('oneDrive.connectedAccount')}</strong>
        </p>
      ) : null}

      {oneDriveConnection.connected && oneDriveConnection.drive?.webUrl ? (
        <p>
          {t('oneDrive.drive')}: <a href={oneDriveConnection.drive.webUrl} target="_blank" rel="noreferrer" dir="ltr">{oneDriveConnection.drive.webUrl}</a>
        </p>
      ) : null}

      {!canManage ? (
        <p>{t('oneDrive.adminOnly')}</p>
      ) : (
        <div className="studio-actions">
          {oneDriveConnection.connected ? (
            <button
              className="secondary-button"
              type="button"
              onClick={handleDisconnectOneDrive}
              disabled={isDisconnecting}
            >
              {isDisconnecting ? t('oneDrive.disconnecting') : t('oneDrive.disconnect')}
            </button>
          ) : (
            <button
              className="primary-button"
              type="button"
              onClick={handleConnectOneDrive}
              disabled={isConnecting}
            >
              {isConnecting ? t('oneDrive.connecting') : t('oneDrive.connect')}
            </button>
          )}
        </div>
      )}

      {message ? <p>{message}</p> : null}
      {actionError ? <p>{actionError}</p> : null}
    </section>
  );
}

function Dashboard({ config }) {
  const { t } = useTranslation();
  const { number } = useLocaleFormat();
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');
  const navigate = useNavigate();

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

  const actionCards = config.nav.map(([label, path], index) => ({
    label,
    slug: getPathSlug(path),
    path,
    value: dashboard.cards?.[index]?.value === null || dashboard.cards?.[index]?.value === undefined || dashboard.cards?.[index]?.value === ''
      ? null
      : number(dashboard.cards[index].value),
  }));

  const cardsBySlug = Object.fromEntries(actionCards.map((card) => [card.slug, card]));
  const adminDashboardTitleKeys = {
    dashboard: 'dashboard.adminTitles.dashboard',
    users: 'dashboard.adminTitles.users',
    tasks: 'dashboard.adminTitles.tasks',
    roles: 'dashboard.adminTitles.roles',
    permissions: 'dashboard.adminTitles.permissions',
    departments: 'dashboard.adminTitles.departments'
  };
  const cardLabelKeys = [
    'dashboard.cardLabels.insights',
    'dashboard.cardLabels.overview',
    'dashboard.cardLabels.teamwork',
    'dashboard.cardLabels.efficiency',
    'dashboard.cardLabels.connectivity',
    'dashboard.cardLabels.protection'
  ];
  const adminDescriptionKeys = [
    'dashboard.adminDescriptions.tasksWaiting',
    'dashboard.adminDescriptions.assetsPrepared',
    'dashboard.adminDescriptions.assetsApproval',
    'dashboard.adminDescriptions.activeRequests',
    'dashboard.adminDescriptions.permissionManagement',
    'dashboard.adminDescriptions.departmentManagement'
  ];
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
      description: t('dashboard.adminDescriptions.assetsPrepared'),
      icon: 'dot',
      value: cardsBySlug['team-tasks']?.value ?? null,
      enableStars: true,
    },
    {
      slug: 'assign-task',
      label: t('dashboard.cardLabels.efficiency'),
      title: t('dashboard.studioAdminTitles.assignTask'),
      description: t('dashboard.adminDescriptions.assetsApproval'),
      icon: 'dot',
      value: cardsBySlug['assign-task']?.value ?? null,
    },
    {
      slug: 'reassign',
      label: t('dashboard.cardLabels.connectivity'),
      title: t('dashboard.studioAdminTitles.reassignTasks'),
      description: t('dashboard.adminDescriptions.activeRequests'),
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

  const genericItems = actionCards.slice(0, 6).map((card, index) => {
    const translatedTitle = config.key === 'admin'
      ? t(adminDashboardTitleKeys[card.slug], { defaultValue: card.label })
      : translatePortalNavigation(t, config, card.label, card.path);
    const descriptionKey = index < 4 || config.key === 'admin'
      ? adminDescriptionKeys[index]
      : 'dashboard.goToPage';
    return {
      label: t(cardLabelKeys[index] || 'dashboard.cardLabels.overview'),
      title: translatedTitle,
      description: t(descriptionKey || 'dashboard.goToPage', {
        page: translatedTitle,
        defaultValue: dashboard.cards?.[index]?.note
      }),
      icon: card.slug === 'dashboard' ? 'grid' : card.slug.includes('logs') ? 'list' : 'dot',
      value: card.value,
      enableStars: index === 2,
      onClick: () => navigate(card.path),
    };
  });

  return (
    <section className="portal-page portal-page--bento">
      {config.key === 'studioAdmin' ? <StudioAdminOneDrivePanel /> : null}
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
  const { t } = useTranslation();
  const format = useLocaleFormat();
  const endpoint = departmentResourceEndpoints[`${config.key}:${slug}`];
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(Boolean(endpoint));
  const [error, setError] = useState('');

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
    if (endpoint && rows.length) return <DataTable columns={getColumns(rows, t, format)} rows={rows} />;
    if (endpoint) return (
      <EmptyState
        title={t('resource.noRecords')}
        message={<Trans i18nKey="resource.populateFrom" values={{ title, endpoint }} components={{ technical: <bdi dir="ltr" /> }} />}
      />
    );

    return (
      <div className="portal-panel">
        <h2>{title}</h2>
        <p><Trans i18nKey="resource.workspaceDescription" values={{ path: `/${config.prefix}` }} components={{ technical: <bdi dir="ltr" /> }} /></p>
      </div>
    );
  }, [config.prefix, endpoint, error, format, loading, rows, t, title]);

  return (
    <section className="portal-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{translatePortalTitle(t, config)}</p>
        <h2>{title}</h2>
      </div>
      {permission ? (
        <PermissionGate
          permission={permission}
          fallback={(
            <EmptyState
              title={t('access.permissionRequired')}
              message={<Trans i18nKey="access.permissionMessage" values={{ permission }} components={{ technical: <bdi dir="ltr" /> }} />}
            />
          )}
        >
          {content}
        </PermissionGate>
      ) : content}
    </section>
  );
}

export function PortalPage({ config }) {
  const { t } = useTranslation();
  const params = useParams();
  const slug = params['*'] || 'dashboard';
  const title = translatePortalPage(t, config, slug);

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

  if (config.key === 'studioAdmin' && slug !== 'dashboard') {
    return <StudioAdminPage slug={slug} title={title} config={config} />;
  }

  if (config.key === 'studio' && ['metadata', 'upload', 'pr', 'reviews', 'tickets', 'notes', 'chat'].includes(slug)) {
    return <Navigate to={slug === 'metadata' ? '/studio/media' : '/studio/tasks'} replace />;
  }

  if (
    config.key === 'studio'
    && ['dashboard', 'tasks', 'media', 'publish', 'uploads', 'notifications', 'archive', 'trash'].includes(slug)
  ) {
    return <StudioPortalPage slug={slug} title={title} config={config} />;
  }

  if (config.key === 'marketing' && slug === 'tasks') {
    return <AssignedTasksPage title={title} endpoint="marketing/tasks" />;
  }

  if (config.key === 'accountManager' && slug === 'tasks') {
    return <AssignedTasksPage title={title} endpoint="account-manager/tasks" />;
  }

  if (slug === 'dashboard') {
    return <Dashboard config={config} />;
  }

  return <ResourcePage config={config} slug={slug} title={title} />;
}
