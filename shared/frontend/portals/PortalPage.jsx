import { lazy, useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import MagicBento from '../components/MagicBento.jsx';
import { getPortalDashboard, getPortalResource } from '../services/api.js';
import { DataTable } from '../components/shared/DataTable.jsx';
import { EmptyState } from '../components/shared/EmptyState.jsx';
import { LoadingState } from '../components/shared/LoadingState.jsx';
import { PermissionGate } from '../components/shared/PermissionGate.jsx';
import { departmentResourceEndpoints, getPagePermission } from '@departments/registry.js';
import { AdminTaskManagementPage } from '@departments/admin/frontend/pages/AdminTaskManagementPage.jsx';
import {
  EmailTemplatesPage,
  NotificationSettingsPage,
  PasswordPolicyPage,
  TwoFactorSettingsPage
} from '@departments/admin/frontend/pages/AdminSecuritySettingsPage.jsx';
import { MicrosoftIntegrationPage } from '@departments/admin/frontend/pages/MicrosoftIntegrationPage.jsx';
import { RoleManagementPage } from '@departments/admin/frontend/pages/RoleManagementPage.jsx';
import { UserManagementPage } from '@departments/admin/frontend/pages/UserManagementPage.jsx';
import { AssignedTasksPage } from './AssignedTasksPage.jsx';
import { CalendarPage } from './CalendarPage.jsx';
import { PermissionManagementPage } from '@departments/admin/frontend/pages/PermissionManagementPage.jsx';
import { StudioAdminPage } from './StudioAdminPages.jsx';
import { StudioEmployeeTasksPage } from './StudioEmployeePages.jsx';
import { StudioPortalPage } from './StudioPortalPages.jsx';
import { isProductionFeatureActive } from '@shared/config/productionNavigation.js';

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

  if (!isProductionFeatureActive(config.key, `/${config.prefix}/${slug}`)) {
    return <EmptyState title="Feature unavailable" message="This workflow is not enabled in the current production scope." />;
  }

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

  if (slug === 'calendar') {
    return <CalendarPage config={config} title={title} />;
  }

  if (config.key === 'studioAdmin') {
    return <StudioAdminPage slug={slug} title={title} config={config} />;
  }

  if (config.key === 'studio' && ['metadata', 'upload', 'pr', 'reviews', 'tickets', 'notes', 'chat'].includes(slug)) {
    return <Navigate to={slug === 'metadata' ? '/studio/media' : '/studio/tasks'} replace />;
  }

  if (config.key === 'studio' && (slug === 'tasks' || slug.startsWith('tasks/'))) {
    return <StudioEmployeeTasksPage title={config.pages.tasks} config={config} />;
  }

  if (
    config.key === 'studio'
    && ['dashboard', 'media', 'publish', 'uploads', 'notifications', 'archive', 'trash'].includes(slug)
  ) {
    return <StudioPortalPage slug={slug} title={title} config={config} />;
  }


  if (slug === 'dashboard') {
    return <Dashboard config={config} />;
  }

  return <ResourcePage config={config} slug={slug} title={title} />;
}
