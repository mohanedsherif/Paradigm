import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { getPortalResource } from '../../services/api.js';
import { LoadingState } from '../../components/shared/LoadingState.jsx';
import { ErrorState } from '../../components/shared/ErrorState.jsx';
import { EmptyState } from '../../components/shared/EmptyState.jsx';
import { KpiCard } from '../../components/shared/KpiCard.jsx';
import { PriorityBadge } from '../../components/shared/PriorityBadge.jsx';

// studio_requests uses its own status vocabulary (see accountManagerWorkflow.service.js's
// 'studio_request' workflow) which is intentionally distinct from the Studio task-status
// vocabulary TaskStatusBadge renders - reusing that badge here would mislabel request rows.
const REQUEST_STATUS_CLASS = {
  draft: 'studio-chip--pending',
  submitted: 'studio-chip--pending',
  received_by_studio: 'studio-chip--assigned',
  assigned: 'studio-chip--assigned',
  in_progress: 'studio-chip--in-progress',
  waiting_for_account_manager: 'studio-chip--ready-for-review',
  waiting_for_review: 'studio-chip--ready-for-review',
  changes_requested: 'studio-chip--changes-requested',
  completed: 'studio-chip--completed',
  cancelled: 'studio-chip--cancelled',
  archived: 'studio-chip--cancelled'
};

function RequestStatusBadge({ status }) {
  const { t } = useTranslation();
  const key = REQUEST_STATUS_CLASS[status] ? status : 'submitted';
  return (
    <span className={`studio-chip ${REQUEST_STATUS_CLASS[key]}`}>
      {t(`studioDashboard.requestStatus.${key}`, key.replaceAll('_', ' '))}
    </span>
  );
}

function formatDate(value, locale) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date);
}

export function StudioAdminRequestsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const locale = i18n.resolvedLanguage?.startsWith('ar') ? 'ar-EG' : 'en';
  const [state, setState] = useState({ loading: true, error: null, data: null });
  const [filters, setFilters] = useState({ search: '', status: '', priority: '' });

  const load = useCallback(() => {
    setState((prev) => ({ ...prev, loading: true, error: null }));
    const query = new URLSearchParams();
    if (filters.search) query.set('search', filters.search);
    if (filters.status) query.set('status', filters.status);
    if (filters.priority) query.set('priority', filters.priority);
    const queryString = query.toString();
    getPortalResource(`studio-admin/requests${queryString ? `?${queryString}` : ''}`, { forceRefresh: true })
      .then((response) => setState({ loading: false, error: null, data: response.data }))
      .catch((error) => setState({ loading: false, error, data: null }));
  }, [filters.search, filters.status, filters.priority]);

  useEffect(() => { load(); }, [load]);

  if (state.loading && !state.data) return <LoadingState label={t('studioDashboard.requests.loading', 'Loading Studio requests...')} />;
  if (state.error) return <ErrorState message={state.error.message} onRetry={load} />;
  if (!state.data) return null;

  const { kpis, requests } = state.data;

  return (
    <section className="sd-page">
      <header className="sd-header">
        <div className="sd-header__greeting">
          <h1>{t('studioDashboard.requests.title', 'Account Manager Requests')}</h1>
          <p className="sd-summary-banner">{t('studioDashboard.requests.subtitle', 'Every request Account Managers have sent to Studio, and where it stands.')}</p>
        </div>
      </header>

      <div className="sd-kpi-grid">
        <KpiCard label={t('studioDashboard.requests.kpi.new', 'New')} value={kpis.new} tone={kpis.new > 0 ? 'warning' : 'default'} onClick={() => setFilters((prev) => ({ ...prev, status: 'submitted' }))} />
        <KpiCard label={t('studioDashboard.requests.kpi.awaitingAssignment', 'Awaiting Assignment')} value={kpis.awaitingAssignment} tone={kpis.awaitingAssignment > 0 ? 'warning' : 'default'} onClick={() => setFilters((prev) => ({ ...prev, status: 'received_by_studio' }))} />
        <KpiCard label={t('studioDashboard.requests.kpi.inProgress', 'In Progress')} value={kpis.inProgress} onClick={() => setFilters((prev) => ({ ...prev, status: 'in_progress' }))} />
        <KpiCard label={t('studioDashboard.requests.kpi.waitingForAccountManager', 'Waiting for Account Manager')} value={kpis.waitingForAccountManager} onClick={() => setFilters((prev) => ({ ...prev, status: 'waiting_for_review' }))} />
        <KpiCard label={t('studioDashboard.requests.kpi.changesRequested', 'Changes Requested')} value={kpis.changesRequested} tone={kpis.changesRequested > 0 ? 'warning' : 'default'} onClick={() => setFilters((prev) => ({ ...prev, status: 'changes_requested' }))} />
        <KpiCard label={t('studioDashboard.requests.kpi.approvedClosed', 'Approved / Closed')} value={kpis.approvedClosed} onClick={() => setFilters((prev) => ({ ...prev, status: 'completed' }))} />
        <KpiCard label={t('studioDashboard.requests.kpi.overdue', 'Overdue')} value={kpis.overdue} tone={kpis.overdue > 0 ? 'danger' : 'default'} />
      </div>

      <section className="sd-panel">
        <div className="sd-panel__header">
          <div className="studio-actions">
            <input
              type="search"
              className="sd-header__search"
              placeholder={t('studioDashboard.requests.searchPlaceholder', 'Search requests, clients, events')}
              value={filters.search}
              onChange={(event) => setFilters((prev) => ({ ...prev, search: event.target.value }))}
            />
            <select className="sd-filter-select" value={filters.status} onChange={(event) => setFilters((prev) => ({ ...prev, status: event.target.value }))}>
              <option value="">{t('studioDashboard.requests.allStatuses', 'All statuses')}</option>
              {Object.keys(REQUEST_STATUS_CLASS).map((status) => <option key={status} value={status}>{status.replaceAll('_', ' ')}</option>)}
            </select>
            <select className="sd-filter-select" value={filters.priority} onChange={(event) => setFilters((prev) => ({ ...prev, priority: event.target.value }))}>
              <option value="">{t('studioDashboard.requests.allPriorities', 'All priorities')}</option>
              {['low', 'normal', 'high', 'urgent'].map((priority) => <option key={priority} value={priority}>{priority}</option>)}
            </select>
            {filters.status || filters.priority || filters.search ? (
              <button type="button" className="secondary-button" onClick={() => setFilters({ search: '', status: '', priority: '' })}>
                {t('studioDashboard.requests.clearFilters', 'Clear filters')}
              </button>
            ) : null}
          </div>
        </div>

        {requests.length ? (
          <div className="portal-table-wrap">
            <table className="portal-table">
              <thead>
                <tr>
                  <th>{t('studioDashboard.requests.columns.id', 'Request')}</th>
                  <th>{t('studioDashboard.requests.columns.title', 'Title')}</th>
                  <th>{t('studioDashboard.requests.columns.type', 'Type')}</th>
                  <th>{t('studioDashboard.requests.columns.client', 'Client')}</th>
                  <th>{t('studioDashboard.requests.columns.event', 'Event')}</th>
                  <th>{t('studioDashboard.requests.columns.accountManager', 'Account Manager')}</th>
                  <th>{t('studioDashboard.requests.columns.priority', 'Priority')}</th>
                  <th>{t('studioDashboard.requests.columns.deadline', 'Required Delivery')}</th>
                  <th>{t('studioDashboard.requests.columns.progress', 'Studio Progress')}</th>
                  <th>{t('studioDashboard.requests.columns.version', 'Version')}</th>
                  <th>{t('studioDashboard.requests.columns.status', 'Status')}</th>
                  <th>{t('studioDashboard.requests.columns.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr key={request.id} className={request.overdue ? 'is-overdue' : ''}>
                    <td>{request.requestNumber}</td>
                    <td>{request.title}</td>
                    <td>{request.requestType}</td>
                    <td>{request.clientName || '—'}</td>
                    <td>{request.eventName || '—'}</td>
                    <td>{request.accountManagerName || '—'}</td>
                    <td><PriorityBadge priority={request.priority} /></td>
                    <td>{formatDate(request.deadline, locale)}{request.overdue ? ` · ${t('studioDashboard.requests.overdueTag', 'Overdue')}` : ''}</td>
                    <td>{request.taskProgress.total ? `${request.taskProgress.completed}/${request.taskProgress.total} ${t('studioDashboard.requests.tasksComplete', 'tasks')}` : t('studioDashboard.requests.noTasksYet', 'No tasks yet')}</td>
                    <td>{request.currentVersion ? `V${request.currentVersion.versionNumber}` : '—'}</td>
                    <td><RequestStatusBadge status={request.status} /></td>
                    <td><button type="button" className="secondary-button" onClick={() => navigate(`/studio-admin/requests/${encodeURIComponent(request.id)}`)}>{t('studioDashboard.requests.open', 'Open')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={t('studioDashboard.requests.emptyTitle', 'No requests match these filters')} message={t('studioDashboard.requests.emptyMessage', 'Account Manager requests will appear here as soon as they are submitted.')} />
        )}
      </section>
    </section>
  );
}
