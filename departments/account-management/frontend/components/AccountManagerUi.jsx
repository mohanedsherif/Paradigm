import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { DataTable } from '@shared/components/shared/DataTable.jsx';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

const legacyPermissionAliases = {
  'account_manager.tasks.view': 'tasks.view_assigned',
  'account_manager.tasks.update': 'tasks.view_assigned',
  'account_manager.tasks.complete': 'tasks.view_assigned',
  'account_manager.clients.view_assigned': 'clients.view_assigned',
  'account_manager.clients.manage_assigned': 'clients.view_assigned',
  'account_manager.events.view_assigned': 'events.view_assigned',
  'account_manager.events.create': 'events.view_assigned',
  'account_manager.events.update': 'events.view_assigned',
  'account_manager.media.view_published': 'media.view_assigned',
  'account_manager.packages.view': 'media.view_assigned',
  'account_manager.packages.approve': 'media.view_assigned',
  'account_manager.packages.request_changes': 'requests.create_studio',
  'account_manager.feedback.create': 'studies.comment',
  'account_manager.feedback.update': 'studies.comment',
  'account_manager.studio_requests.create': 'requests.create_studio',
  'account_manager.studio_requests.view_own': 'requests.create_studio',
  'account_manager.studio_requests.message': 'requests.create_studio',
  'account_manager.photo_updates.create': 'photo_updates.request',
  'account_manager.photo_updates.view_own': 'photo_updates.request',
  'account_manager.photographer_tasks.create': 'tasks.assign_photographer',
  'account_manager.photographer_tasks.manage': 'tasks.assign_photographer',
  'account_manager.photographer_uploads.create': 'media.upload_photographer',
  'account_manager.proposals.create': 'studies.view',
  'account_manager.proposals.manage': 'studies.view',
  'account_manager.team.view': 'tasks.view_account_team',
  'account_manager.team.manage': 'tasks.view_account_team',
};

export function userHasAccountManagerPermission(user, required) {
  if (!required) return true;
  const permissions = new Set(user?.permissions || []);
  if (permissions.has('*')) return true;
  const requirements = Array.isArray(required) ? required : [required];
  return requirements.some((permission) => permissions.has(permission) || permissions.has(legacyPermissionAliases[permission]));
}

export function AccountManagerPermissionBoundary({ permission, children }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  if (userHasAccountManagerPermission(user, permission)) return children;
  return (
    <section className="portal-page">
      <EmptyState title={t('accountManager.states.accessDenied')} message={t('accountManager.states.accessDeniedMessage')} />
    </section>
  );
}

export function useAccountManagerResource(loader, resourceKey = 'resource') {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const [state, setState] = useState({ data: null, loading: true, error: '', errorCode: '', errorStatus: 0 });
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '', errorCode: '', errorStatus: 0 }));
    Promise.resolve(loaderRef.current())
      .then((data) => active && setState({ data, loading: false, error: '', errorCode: '', errorStatus: 0 }))
      .catch((error) => active && setState({ data: null, loading: false, error: error?.message || String(error), errorCode: error?.code || '', errorStatus: Number(error?.status) || 0 }));
    return () => { active = false; };
  }, [resourceKey, revision]);

  return { ...state, retry, setData: (data) => setState({ data, loading: false, error: '', errorCode: '', errorStatus: 0 }) };
}

export function useAccountManagerAction() {
  const [state, setState] = useState({ pending: false, error: '', success: '' });
  const run = useCallback(async (action, successMessage = '') => {
    setState({ pending: true, error: '', success: '' });
    try {
      const result = await action();
      setState({ pending: false, error: '', success: successMessage });
      return result;
    } catch (error) {
      setState({ pending: false, error: error?.message || String(error), success: '' });
      return null;
    }
  }, []);
  const clear = useCallback(() => setState({ pending: false, error: '', success: '' }), []);
  return { ...state, run, clear };
}

export function AccountManagerPage({ eyebrow, title, description, actions, children }) {
  const { t } = useTranslation();
  return (
    <section className="portal-page account-manager-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <p className="eyebrow">{eyebrow || t('accountManager.portalTitle')}</p>
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
        {actions ? <div className="studio-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function AccountManagerResourceState({ loading, error, empty, emptyTitle, emptyMessage, retry, children }) {
  const { t } = useTranslation();
  if (loading) return <LoadingState label={t('common.loading')} />;
  if (error) {
    return (
      <div className="portal-panel">
        <EmptyState title={t('accountManager.states.error')} message={error} />
        {retry ? <button className="secondary-button" type="button" onClick={retry}>{t('accountManager.actions.retry')}</button> : null}
      </div>
    );
  }
  if (empty) return <EmptyState title={emptyTitle || t('accountManager.states.empty')} message={emptyMessage || t('accountManager.states.emptyMessage')} />;
  return children;
}

export function AccountManagerTable({ columns, rows, emptyTitle, emptyMessage }) {
  if (!rows.length) return <EmptyState title={emptyTitle} message={emptyMessage} />;
  return <DataTable columns={columns} rows={rows} />;
}

export function AccountManagerStatus({ value }) {
  const { t } = useTranslation();
  const code = String(value || 'UNKNOWN').toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
  return <span className={`status-pill status-pill--${code.toLowerCase().replaceAll('_', '-')}`}>{t(`accountManager.status.${code}`, { defaultValue: humanize(value) })}</span>;
}

export function AccountManagerLink({ to, children, className = 'text-button' }) {
  const navigate = useNavigate();
  return <button className={className} type="button" onClick={() => navigate(to)}>{children}</button>;
}

export function AccountManagerActionMessage({ error, success }) {
  if (!error && !success) return null;
  return <p className={error ? 'message--warning' : 'message--success'} role="status">{error || success}</p>;
}

export function AccountManagerSummary({ items }) {
  return (
    <section className="portal-card-grid account-manager-summary">
      {items.map((item) => (
        <article className="portal-card" key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value ?? 0}</strong>
          {item.note ? <small>{item.note}</small> : null}
        </article>
      ))}
    </section>
  );
}

export function AccountManagerField({ label, children }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export function AccountManagerSection({ title, description, actions, children }) {
  return (
    <section className="portal-panel">
      <div className="section-intro">
        <h3>{title}</h3>
        {description ? <p>{description}</p> : null}
        {actions ? <div className="studio-actions">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function formatAccountManagerDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

export function humanize(value) {
  return String(value || '—').replaceAll('_', ' ').replaceAll('-', ' ').replace(/\b\w/g, (character) => character.toUpperCase());
}

export function accountManagerResourcePath(item) {
  const candidate = item?.resourcePath || item?.path || item?.href;
  if (typeof candidate === 'string' && candidate.startsWith('/account-manager/')) return candidate;
  const id = item?.resourceId || item?.id;
  const type = String(item?.resourceType || item?.type || '').toLowerCase();
  if (!id) return '/account-manager/dashboard';
  if (type.includes('package')) return `/account-manager/packages/${encodeURIComponent(id)}`;
  if (type.includes('photo_update')) return `/account-manager/photo-updates/${encodeURIComponent(id)}`;
  if (type.includes('feedback')) return `/account-manager/feedback/${encodeURIComponent(id)}`;
  if (type.includes('studio_request') || type === 'request') return `/account-manager/studio-requests/${encodeURIComponent(id)}`;
  if (type.includes('photographer_task')) return `/account-manager/photographer-tasks/${encodeURIComponent(id)}`;
  if (type.includes('proposal')) return `/account-manager/proposals/${encodeURIComponent(id)}`;
  if (type.includes('event')) return `/account-manager/events/${encodeURIComponent(id)}`;
  if (type.includes('media')) return `/account-manager/media/${encodeURIComponent(id)}`;
  return `/account-manager/tasks/${encodeURIComponent(id)}`;
}
