import { lazy, useEffect, useMemo, useState } from 'react';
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

const AccountManagerPortalPage = lazy(() => import('@departments/account-management/frontend/AccountManagerPortalPage.jsx').then((module) => ({ default: module.AccountManagerPortalPage })));
const AccountManagerAdminPortalPage = lazy(() => import('@departments/account-management/frontend/AccountManagerAdminPortalPage.jsx').then((module) => ({ default: module.AccountManagerAdminPortalPage })));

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

function getColumns(rows) {
  const sample = rows[0] || {};
  const keys = Object.keys(sample).filter((key) => !['password', 'passwordHash'].includes(key)).slice(0, 5);
  if (!keys.length) return [{ key: 'value', label: 'Value' }];
  return keys.map((key) => ({ key, label: key.replaceAll('_', ' ') }));
}

function getPathSlug(path) {
  return path.split('/').filter(Boolean).pop() || '';
}

function StudioAdminOneDrivePanel() {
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
      setMessage('OneDrive connected successfully.');
      setActionError('');
      refreshWorkspace().catch(() => {});
    } else {
      setActionError(oneDriveMessage || 'OneDrive connection failed. Please try again.');
      setWorkspaceError(oneDriveMessage || 'OneDrive connection failed. Please try again.');
    }

    url.searchParams.delete('onedrive');
    url.searchParams.delete('message');
    window.history.replaceState({}, '', url.pathname + url.search + url.hash);
  }, [refreshWorkspace, setWorkspaceError]);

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
      setMessage('OneDrive disconnected.');
    } catch (requestError) {
      setActionError(requestError.message);
    } finally {
      setIsDisconnecting(false);
    }
  }

  return (
    <section className="portal-panel portal-panel--glass">
      <div className="section-intro">
        <p className="eyebrow">Microsoft Graph</p>
        <h2>OneDrive Connection</h2>
      </div>

      <div className="connection-card">
        <StatusBadge
          status={oneDriveConnection.connected ? 'online' : 'offline'}
          label="OneDrive"
        />
        <div className="connection-card__copy">
          <strong>{oneDriveConnection.connected ? 'Connected and ready to sync' : 'Not connected yet'}</strong>
          <p>
            {oneDriveConnection.connected
              ? `${oneDriveConnection.account?.displayName || 'Microsoft account'} is linked to ${oneDriveConnection.drive?.driveType || 'OneDrive'}.`
              : 'Connect OneDrive from this dashboard so the backend can store refresh tokens and start file sync.'}
          </p>
        </div>
      </div>

      {oneDriveConnection.connected ? (
        <p>
          Account: <strong>{oneDriveConnection.account?.email || oneDriveConnection.account?.displayName || 'Connected account'}</strong>
        </p>
      ) : null}

      {oneDriveConnection.connected && oneDriveConnection.drive?.webUrl ? (
        <p>
          Drive: <a href={oneDriveConnection.drive.webUrl} target="_blank" rel="noreferrer">{oneDriveConnection.drive.webUrl}</a>
        </p>
      ) : null}

      {!canManage ? (
        <p>Only the `super_admin` account can connect or disconnect OneDrive from this app.</p>
      ) : (
        <div className="studio-actions">
          {oneDriveConnection.connected ? (
            <button
              className="secondary-button"
              type="button"
              onClick={handleDisconnectOneDrive}
              disabled={isDisconnecting}
            >
              {isDisconnecting ? 'Disconnecting...' : 'Disconnect OneDrive'}
            </button>
          ) : (
            <button
              className="primary-button"
              type="button"
              onClick={handleConnectOneDrive}
              disabled={isConnecting}
            >
              {isConnecting ? 'Connecting...' : 'Connect OneDrive'}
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

  if (error) return <EmptyState title="Unable to load dashboard" message={error} />;
  if (!dashboard) return <LoadingState label="Loading dashboard" />;

  const actionCards = config.nav.map(([label, path], index) => ({
    label,
    slug: getPathSlug(path),
    path,
    value: dashboard.cards?.[index]?.value || null,
  }));

  const cardsBySlug = Object.fromEntries(actionCards.map((card) => [card.slug, card]));
  const adminDashboardTitles = {
    dashboard: 'Dashboard',
    users: 'Users',
    tasks: 'Tasks',
    roles: 'Roles',
    permissions: 'Permissions',
    departments: 'Departments'
  };
  const studioAdminMagicBentoItems = [
    {
      slug: 'progress',
      label: 'Overview',
      title: 'Dashboard',
      description: 'Centralized data view',
      icon: 'dot',
      value: cardsBySlug.progress?.value ?? null,
    },
    {
      slug: 'team-tasks',
      label: 'Teamwork',
      title: 'Team Tasks',
      description: 'Assets prepared for publishing',
      icon: 'dot',
      value: cardsBySlug['team-tasks']?.value ?? null,
      enableStars: true,
    },
    {
      slug: 'assign-task',
      label: 'Efficiency',
      title: 'Assign Task',
      description: 'Assets needing approval or metadata',
      icon: 'dot',
      value: cardsBySlug['assign-task']?.value ?? null,
    },
    {
      slug: 'reassign',
      label: 'Connectivity',
      title: 'Reassign Tasks',
      description: 'Active cross-team requests',
      icon: 'dot',
      value: cardsBySlug.reassign?.value ?? null,
    },
    {
      slug: 'media',
      label: 'Protection',
      title: 'Media Library',
      description: 'Go straight to studio media library and continue work.',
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
    label: ['Insights', 'Overview', 'Teamwork', 'Efficiency', 'Connectivity', 'Protection'][index] || 'Overview',
    title: config.key === 'admin'
      ? (adminDashboardTitles[card.slug] || card.label)
      : card.label.replace(/^Studio\s+/i, '').replace(/^Assign Studio /i, 'Assign '),
    description: dashboard.cards?.[index]?.note || `Go straight to ${card.label.toLowerCase()} and continue work.`,
    icon: card.slug === 'dashboard' ? 'grid' : card.slug.includes('logs') ? 'list' : 'dot',
    value: card.value,
    enableStars: index === 2,
    onClick: () => navigate(card.path),
  }));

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
    if (loading) return <LoadingState label={`Loading ${title}`} />;
    if (error) return <EmptyState title="Access or data error" message={error} />;
    if (endpoint && rows.length) return <DataTable columns={getColumns(rows)} rows={rows} />;
    if (endpoint) return <EmptyState title="No records yet" message={`${title} will populate from ${endpoint}.`} />;

    return (
      <div className="portal-panel">
        <h2>{title}</h2>
        <p>
          This role-specific workspace is isolated under <code>/{config.prefix}</code>. Its action API is already
          protected server-side and ready for the next workflow form.
        </p>
      </div>
    );
  }, [config.prefix, endpoint, error, loading, rows, title]);

  return (
    <section className="portal-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{config.title}</p>
        <h2>{title}</h2>
      </div>
      {permission ? (
        <PermissionGate permission={permission} fallback={<EmptyState title="Permission required" message={`This page requires ${permission}.`} />}>
          {content}
        </PermissionGate>
      ) : content}
    </section>
  );
}

export function PortalPage({ config }) {
  const params = useParams();
  const slug = params['*'] || 'dashboard';
  const title = config.pages[slug] || config.pages.dashboard;

  if (config.key === 'accountManager') {
    return <AccountManagerPortalPage />;
  }

  if (config.key === 'accountManagerAdmin') {
    return <AccountManagerAdminPortalPage />;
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

  if (slug === 'dashboard') {
    return <Dashboard config={config} />;
  }

  return <ResourcePage config={config} slug={slug} title={title} />;
}
