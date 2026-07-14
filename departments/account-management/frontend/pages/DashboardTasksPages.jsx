import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { accountManagerApi, asAccountManagerList } from '../services/accountManagerApi.js';
import {
  AccountManagerActionMessage,
  AccountManagerField,
  AccountManagerLink,
  AccountManagerPage,
  AccountManagerPermissionBoundary,
  AccountManagerResourceState,
  AccountManagerSection,
  AccountManagerStatus,
  AccountManagerTable,
  formatAccountManagerDate,
  useAccountManagerAction,
  useAccountManagerResource,
  userHasAccountManagerPermission,
} from '../components/AccountManagerUi.jsx';
import {
  AccountManagerProfileCard,
  AttentionSummary,
  DashboardErrorState,
  DashboardFilters,
  DashboardMetricRow,
  DashboardQuickActions,
  DashboardSkeleton,
  ResponsiblePeople,
} from '../components/dashboard/DashboardCards.jsx';
import { OperationalTrendsChart, WorkflowDistributionChart } from '../components/dashboard/DashboardCharts.jsx';
import { ActiveWorkTable } from '../components/dashboard/ActiveWorkTable.jsx';

const dashboardFilterDefaults = { range: '6m', search: '', clientId: '', eventId: '' };
const dashboardRangeDays = { '7d': 7, '30d': 30, '3m': 90, '6m': 180, year: 365 };

function initialDashboardFilters() {
  try {
    return { ...dashboardFilterDefaults, ...JSON.parse(window.sessionStorage.getItem('paradigm.accountManager.dashboard.filters') || '{}') };
  } catch (_error) {
    return dashboardFilterDefaults;
  }
}

export function AccountManagerDashboardPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const resource = useAccountManagerResource(() => accountManagerApi.getDashboard(), 'dashboard');
  const dashboard = resource.data || {};
  const [filters, setFilters] = useState(initialDashboardFilters);
  const [selectedStatus, setSelectedStatus] = useState('');
  const [workTabRequest, setWorkTabRequest] = useState(null);
  const attention = asAccountManagerList(dashboard.attentionItems || dashboard.attention);
  const activeWork = asAccountManagerList(dashboard.activeWork);
  const metrics = dashboard.metrics || dashboard.summary || {};
  const profile = { ...user, ...(dashboard.profile || {}) };
  const options = dashboard.filterOptions || { clients: [], events: [] };
  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.language, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }), [i18n.language]);
  const filteredWork = useMemo(() => activeWork.filter((item) => {
    const needle = filters.search.trim().toLowerCase();
    const date = Date.parse(item.updatedAt || item.deadline || item.eventDate || '');
    const cutoff = Date.now() - ((dashboardRangeDays[filters.range] || 180) * 24 * 60 * 60 * 1000);
    return (!filters.clientId || String(item.clientId) === String(filters.clientId))
      && (!filters.eventId || String(item.eventId) === String(filters.eventId))
      && (!needle || `${item.clientName || ''} ${item.eventName || ''}`.toLowerCase().includes(needle))
      && (!Number.isFinite(date) || date >= cutoff);
  }), [activeWork, filters.clientId, filters.eventId, filters.range, filters.search]);
  const distribution = useMemo(() => Object.entries(filteredWork.reduce((counts, item) => {
    if (!['cancelled', 'archived'].includes(item.category)) counts[item.stage] = (counts[item.stage] || 0) + 1;
    return counts;
  }, {})).map(([status, count]) => ({ status, count })).sort((left, right) => right.count - left.count), [filteredWork]);

  useEffect(() => {
    window.sessionStorage.setItem('paradigm.accountManager.dashboard.filters', JSON.stringify(filters));
  }, [filters]);

  function patchFilters(patch) {
    setFilters((current) => ({ ...current, ...patch }));
    if (patch.clientId !== undefined || patch.eventId !== undefined) setSelectedStatus('');
  }

  function resetFilters() {
    setFilters(dashboardFilterDefaults);
    setSelectedStatus('');
  }

  return (
    <AccountManagerPermissionBoundary permission="account_manager.dashboard.view">
      <AccountManagerPage title={t('accountManager.pages.dashboard')} description={t('accountManager.dashboard.description')}>
        {resource.loading ? <DashboardSkeleton /> : resource.error ? <DashboardErrorState message={resource.error} retry={resource.retry} /> : <div className="am-dashboard" aria-live="polite">
          <div className="am-dashboard-welcome"><div><span>{t('accountManager.dashboard.welcomeBack', { name: profile.name?.split(' ')[0] || profile.name })}</span><p>{t('accountManager.dashboard.welcomeDescription')}</p></div><time dateTime={new Date().toISOString().slice(0, 10)}>{dateFormatter.format(new Date())}</time></div>
          <DashboardFilters filters={filters} options={options} onChange={patchFilters} onReset={resetFilters} />
          <DashboardMetricRow metrics={metrics} />
          <AttentionSummary items={attention} onViewAll={() => { setSelectedStatus(''); setWorkTabRequest({ tab: 'needs_attention', requestedAt: Date.now() }); document.getElementById('am-active-work-title')?.scrollIntoView({ behavior: 'smooth' }); }} />
          <div className="am-dashboard-grid">
            <AccountManagerProfileCard profile={profile} metrics={metrics} />
            <OperationalTrendsChart activity={asAccountManagerList(dashboard.operationalActivity)} filters={filters} />
            <DashboardQuickActions user={user} />
            <ResponsiblePeople people={asAccountManagerList(dashboard.responsiblePeople)} canViewTeam={userHasAccountManagerPermission(user, 'account_manager.team.view')} />
            <ActiveWorkTable items={activeWork} filters={filters} selectedStatus={selectedStatus} onStatusChange={setSelectedStatus} requestedTab={workTabRequest} />
            <WorkflowDistributionChart data={distribution} selectedStatus={selectedStatus} onSelect={(status) => setSelectedStatus((current) => current === status ? '' : status)} />
          </div>
        </div>}
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

const taskGroups = {
  active: ['NOT_STARTED', 'OPEN', 'IN_PROGRESS', 'WAITING_FOR_STUDIO', 'WAITING_FOR_PHOTOGRAPHER', 'WAITING_FOR_CLIENT', 'WAITING_FOR_REVIEW', 'CHANGES_REQUESTED', 'BLOCKED', 'OVERDUE', 'ASSIGNED'],
  completed: ['COMPLETED', 'APPROVED', 'DELIVERED'],
  cancelled: ['CANCELLED'],
  archived: ['ARCHIVED'],
};

export function AccountManagerTasksPage() {
  const { t } = useTranslation();
  const [group, setGroup] = useState('active');
  const resource = useAccountManagerResource(() => accountManagerApi.listTasks(), 'tasks');
  const tasks = asAccountManagerList(resource.data);
  const rows = useMemo(() => tasks.filter((task) => {
    const status = String(task.status || '').toUpperCase();
    return taskGroups[group].includes(status) || (group === 'active' && !Object.values(taskGroups).flat().includes(status));
  }), [group, tasks]);
  const columns = [
    { key: 'taskNumber', label: t('accountManager.labels.taskNumber'), render: (task) => task.taskNumber || task.id },
    { key: 'title', label: t('accountManager.labels.title') },
    { key: 'clientName', label: t('accountManager.labels.client') },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'status', label: t('accountManager.labels.status'), render: (task) => <AccountManagerStatus value={task.status} /> },
    { key: 'dueDate', label: t('accountManager.labels.deadline'), render: (task) => formatAccountManagerDate(task.dueDate || task.deadline) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (task) => <AccountManagerLink to={`/account-manager/tasks/${encodeURIComponent(task.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];

  return (
    <AccountManagerPermissionBoundary permission="account_manager.tasks.view">
      <AccountManagerPage title={t('accountManager.pages.tasks')} description={t('accountManager.tasks.description')}>
        <div className="chip-row" role="group" aria-label={t('accountManager.tasks.filters')}>
          {Object.keys(taskGroups).map((key) => <button className={`filter-chip ${group === key ? 'active' : ''}`} type="button" key={key} onClick={() => setGroup(key)}>{t(`accountManager.tasks.${key}`)}</button>)}
        </div>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry} empty={!rows.length} emptyTitle={t('accountManager.states.noTasks')} emptyMessage={t('accountManager.states.noTasksMessage')}>
          <section className="portal-panel"><AccountManagerTable columns={columns} rows={rows} /></section>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}

export function AccountManagerTaskDetailPage({ taskId }) {
  const { t } = useTranslation();
  const resource = useAccountManagerResource(() => accountManagerApi.getTask(taskId), `task:${taskId}`);
  const action = useAccountManagerAction();
  const [status, setStatus] = useState('');
  const task = resource.data || {};

  async function saveStatus() {
    const updated = await action.run(() => accountManagerApi.updateTask(taskId, { status }), t('accountManager.messages.taskUpdated'));
    if (updated) resource.setData(updated);
  }

  async function transition(kind) {
    const updated = await action.run(
      () => kind === 'complete' ? accountManagerApi.completeTask(taskId) : accountManagerApi.reopenTask(taskId),
      t(kind === 'complete' ? 'accountManager.messages.taskCompleted' : 'accountManager.messages.taskReopened'),
    );
    if (updated) resource.setData(updated);
  }

  return (
    <AccountManagerPermissionBoundary permission="account_manager.tasks.view">
      <AccountManagerPage title={task.title || t('accountManager.pages.taskDetail')} actions={<AccountManagerLink to="/account-manager/tasks">{t('accountManager.actions.back')}</AccountManagerLink>}>
        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          <AccountManagerSection title={t('accountManager.tasks.details')}>
            <dl className="detail-metadata">
              <div><dt>{t('accountManager.labels.taskNumber')}</dt><dd>{task.taskNumber || task.id}</dd></div>
              <div><dt>{t('accountManager.labels.client')}</dt><dd>{task.clientName || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.event')}</dt><dd>{task.eventName || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.type')}</dt><dd>{task.type || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.priority')}</dt><dd>{task.priority || '—'}</dd></div>
              <div><dt>{t('accountManager.labels.deadline')}</dt><dd>{formatAccountManagerDate(task.dueDate || task.deadline)}</dd></div>
              <div><dt>{t('accountManager.labels.status')}</dt><dd><AccountManagerStatus value={task.status} /></dd></div>
            </dl>
            <p>{task.description || task.instructions || ''}</p>
          </AccountManagerSection>
          <AccountManagerSection title={t('accountManager.tasks.updateStatus')}>
            <div className="field-grid field-grid--double">
              <AccountManagerField label={t('accountManager.labels.status')}>
                <select value={status} onChange={(event) => setStatus(event.target.value)}>
                  <option value="">{t('accountManager.actions.select')}</option>
                  {taskGroups.active.concat(taskGroups.completed, taskGroups.cancelled, taskGroups.archived).map((code) => <option key={code} value={code}>{t(`accountManager.status.${code}`, { defaultValue: code })}</option>)}
                </select>
              </AccountManagerField>
            </div>
            <div className="studio-actions">
              <button className="secondary-button" type="button" disabled={!status || action.pending} onClick={saveStatus}>{t('accountManager.actions.save')}</button>
              <button className="primary-button" type="button" disabled={action.pending} onClick={() => transition('complete')}>{t('accountManager.actions.complete')}</button>
              <button className="text-button" type="button" disabled={action.pending} onClick={() => transition('reopen')}>{t('accountManager.actions.reopen')}</button>
            </div>
            <AccountManagerActionMessage error={action.error} success={action.success} />
          </AccountManagerSection>
        </AccountManagerResourceState>
      </AccountManagerPage>
    </AccountManagerPermissionBoundary>
  );
}
