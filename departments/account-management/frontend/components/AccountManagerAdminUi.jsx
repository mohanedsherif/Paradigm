import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

export function useAdminResource(loader, key = 'resource') {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const retry = useCallback(() => setRevision((value) => value + 1), []);
  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    Promise.resolve(loaderRef.current()).then((data) => active && setState({ data, loading: false, error: '' })).catch((error) => active && setState({ data: null, loading: false, error: error?.message || String(error) }));
    return () => { active = false; };
  }, [key, revision]);
  return { ...state, retry, setData: (data) => setState({ data, loading: false, error: '' }) };
}

export function useAdminAction() {
  const [state, setState] = useState({ pending: false, error: '', success: '' });
  const run = useCallback(async (action, success = '') => {
    setState({ pending: true, error: '', success: '' });
    try { const result = await action(); setState({ pending: false, error: '', success }); return result; }
    catch (error) { setState({ pending: false, error: error?.message || String(error), success: '' }); return null; }
  }, []);
  return { ...state, run };
}

export function AdminPermissionBoundary({ permission, children }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const permissions = new Set(user?.permissions || []);
  if (permissions.has('*') || permissions.has(permission)) return children;
  return <AdminPage title={t('accountManagerAdmin.states.accessDenied')}><EmptyState title={t('accountManagerAdmin.states.accessDenied')} message={permission} /></AdminPage>;
}

export function AdminPage({ title, description, actions, children, className = '' }) {
  const { t } = useTranslation();
  return <section className={`portal-page account-manager-admin-page ${className}`.trim()}><div className="portal-page__intro portal-page__intro--glass"><p className="eyebrow">{t('accountManagerAdmin.portalTitle')}</p><h2>{title}</h2>{description ? <p>{description}</p> : null}{actions ? <div className="studio-actions">{actions}</div> : null}</div>{children}</section>;
}

export function AdminResourceState({ resource, emptyMessage, children }) {
  const { t } = useTranslation();
  if (resource.loading) return <LoadingState label={t('accountManagerAdmin.states.loading')} />;
  if (resource.error) return <section className="portal-panel"><EmptyState title={t('accountManagerAdmin.states.error')} message={resource.error} /><button className="secondary-button" type="button" onClick={resource.retry}>{t('accountManagerAdmin.actions.retry')}</button></section>;
  const items = Array.isArray(resource.data) ? resource.data : resource.data?.items;
  if (Array.isArray(items) && !items.length) return <EmptyState title={emptyMessage || t('accountManagerAdmin.states.empty')} message={emptyMessage || t('accountManagerAdmin.states.empty')} />;
  return children;
}

export function AdminSummaryCards({ items }) {
  const { t } = useTranslation();
  return <section className="portal-card-grid account-manager-admin-summary" aria-label={t('accountManagerAdmin.portalTitle')}>{items.map((item) => { const content = <><span>{item.label}</span><strong>{item.value ?? 0}</strong>{item.note ? <small>{item.note}</small> : null}</>; return item.onClick ? <button className={`portal-card ${item.urgent ? 'admin-summary-card--urgent' : ''}`} type="button" onClick={item.onClick} key={item.label}>{content}</button> : <article className={`portal-card ${item.urgent ? 'admin-summary-card--urgent' : ''}`} key={item.label}>{content}</article>; })}</section>;
}

export function AdminStatus({ value }) {
  const { t } = useTranslation();
  const normalized = String(value || 'unknown').toLowerCase().replaceAll('_', '-');
  const key = String(value || 'UNKNOWN').toUpperCase().replaceAll('-', '_').replaceAll(' ', '_');
  return <span className={`status-pill status-pill--${normalized}`}>{t(`accountManager.status.${key}`, { defaultValue: humanize(value) })}</span>;
}

export function AdminTable({ rows, columns, onOpen, caption = 'Records' }) {
  const { t } = useTranslation();
  if (!rows?.length) return null;
  return <div className="portal-table-wrap"><table className="portal-table"><caption className="sr-only">{caption}</caption><thead><tr>{columns.map((column) => <th scope="col" key={column.key}>{column.label}</th>)}{onOpen ? <th scope="col"><span className="sr-only">{t('accountManagerAdmin.actions.view')}</span></th> : null}</tr></thead><tbody>{rows.map((row, index) => <tr key={row.id ?? index}>{columns.map((column) => <td key={column.key}>{column.render ? column.render(row[column.key], row) : display(row[column.key])}</td>)}{onOpen ? <td><button className="text-button" type="button" onClick={() => onOpen(row)}>{t('accountManagerAdmin.actions.view')}</button></td> : null}</tr>)}</tbody></table></div>;
}

export function AdminFilters({ search, setSearch, children, onSubmit }) {
  const { t } = useTranslation();
  return <form className="portal-panel admin-filter-bar" onSubmit={(event) => { event.preventDefault(); onSubmit?.(); }}><label className="field"><span>{t('accountManagerAdmin.labels.search')}</span><input value={search} onChange={(event) => setSearch(event.target.value)} type="search" /></label>{children}<button className="secondary-button" type="submit">{t('accountManagerAdmin.actions.applyFilters')}</button></form>;
}

export function AdminSection({ title, description, actions, children }) {
  return <section className="portal-panel"><div className="section-intro"><h3>{title}</h3>{description ? <p>{description}</p> : null}{actions ? <div className="studio-actions">{actions}</div> : null}</div>{children}</section>;
}

export function AdminActionMessage({ action }) {
  if (!action.error && !action.success) return null;
  return <p className={action.error ? 'message--warning' : 'message--success'} role="status">{action.error || action.success}</p>;
}

export function humanize(value) { return String(value ?? '—').replaceAll('_', ' ').replaceAll('-', ' ').replace(/\b\w/g, (character) => character.toUpperCase()); }
export function display(value) { if (value === null || value === undefined || value === '') return '—'; if (typeof value === 'boolean') return value ? 'Yes' : 'No'; if (Array.isArray(value)) return value.join(', '); if (typeof value === 'object') return JSON.stringify(value); return String(value); }
