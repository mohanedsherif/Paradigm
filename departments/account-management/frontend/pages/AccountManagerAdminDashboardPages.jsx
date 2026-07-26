import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { AdminPage, AdminResourceState, AdminSection, AdminStatus, AdminSummaryCards, humanize, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

const summaryItems = (t, summary = {}) => [
  ['activeAccountManagers', summary.accountManagers],
  ['activeClients', summary.activeClients],
  ['activeEvents', summary.activeEvents],
  ['activeTasks', summary.activeTasks],
  ['overdueTasks', summary.overdueTasks, true],
  ['openStudioRequests', summary.openStudioRequests],
  ['packagesWaitingReview', summary.packagesWaitingReview],
  ['openPhotoUpdates', summary.openPhotoUpdates],
  ['failedUploads', summary.failedUploads, true],
  ['proposalsInProgress', summary.proposalsInProgress],
  ['unresolvedFeedback', summary.unresolvedFeedback],
  ['completedTasks', summary.completedTasks],
].map(([key, value, urgent]) => ({ label: t(`accountManagerAdmin.labels.${key}`), value, urgent }));

const fallbackLabels = {
  commandCenter: 'Command center',
  brandsWorking: 'Brands working now',
  brandsAtRisk: 'Brands at risk',
  loadedManagers: 'Loaded managers',
  deliveryBlockers: 'Delivery blockers',
  needsDecision: 'Needs a decision',
  capacityWatch: 'Capacity watch',
  overdueUploadsFeedback: 'Overdue, uploads, feedback',
  brandOperations: 'Brand Operations',
  brandOperationsDescription: 'See which brands are active, what each one is working on, current owners, blockers, and next deadlines.',
  noBrandOperations: 'No active brand work was found.',
  viewAllBrands: 'View all brands',
  brand: 'Brand',
  nextDeadline: 'Next deadline',
  unassigned: 'Unassigned',
  owner: 'Owner',
  openWork: 'Open work',
  blockers: 'Blockers',
  workTypes: 'Work types',
  recentActivity: 'Recent Activity',
  recentActivityDescription: 'Audit trail for the last 14 days',
  action: 'Action',
  details: 'Details',
  accountManager: 'Account Manager',
};

const fallbackWorkTypes = {
  activeTasks: 'Tasks',
  studioRequests: 'Studio',
  packagesWaitingReview: 'Packages',
  photoUpdates: 'Photo updates',
  photographerTasks: 'Photography',
  proposals: 'Proposals',
  task: 'Task',
  studioRequest: 'Studio request',
  package: 'Package review',
  photoUpdate: 'Photo update',
  feedback: 'Feedback',
  photographerTask: 'Photographer task',
  upload: 'Upload',
  proposal: 'Proposal',
};

const accountManagerProgressColumns = [
  { key: 'open', title: 'Open', status: 'open', statuses: ['draft', 'open'] },
  { key: 'assigned', title: 'Assigned', status: 'assigned', statuses: ['assigned'] },
  { key: 'in_progress', title: 'In Progress', status: 'in_progress', statuses: ['in_progress', 'waiting_for_client', 'waiting_for_photographer', 'waiting_for_studio'] },
  { key: 'review', title: 'Review', status: 'waiting_for_review', statuses: ['waiting_for_review', 'changes_requested'] },
  { key: 'blocked', title: 'Blocked', status: 'blocked', statuses: ['blocked', 'overdue'] },
  { key: 'done', title: 'Done', status: 'completed', statuses: ['completed', 'approved', 'delivered'] },
];

const adminLabel = (t, key) => t(`accountManagerAdmin.labels.${key}`, { defaultValue: fallbackLabels[key] || key });
const workTypeLabel = (t, key) => t(`accountManagerAdmin.workTypes.${key}`, { defaultValue: fallbackWorkTypes[key] || key });

function initials(name = '') {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AM';
}

function attentionLabel(type) {
  return humanize(String(type || 'attention').replace(/^overdue_/, 'overdue '));
}

function attentionAction(type) {
  const value = String(type || '');
  if (value.includes('upload')) return 'Retry upload';
  if (value.includes('manager')) return 'Reassign tasks';
  return 'Review now';
}

function formatAdminDate(value, language) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

function formatAdminNumber(value, language) {
  return new Intl.NumberFormat(language).format(Number(value || 0));
}

function progressLabel(key) {
  return humanize(String(key || '').replace(/([a-z])([A-Z])/g, '$1 $2'));
}

function progressSignal(key, value) {
  const score = Number(value || 0);
  const lowerIsBetter = String(key || '').toLowerCase().includes('overdue');
  if (lowerIsBetter) {
    if (score <= 10) return 'healthy';
    if (score <= 25) return 'watch';
    return 'risk';
  }
  if (score >= 80) return 'healthy';
  if (score >= 50) return 'watch';
  return 'risk';
}

function workloadTone(item = {}) {
  const state = String(item.state || '').toLowerCase();
  if (item.overloaded || state.includes('capacity') || Number(item.percent || 0) >= 90) return 'at_capacity';
  if (state.includes('high') || Number(item.percent || 0) >= 70) return 'high';
  if (state.includes('normal') || Number(item.percent || 0) >= 35) return 'normal';
  return 'available';
}

function taskLane(task = {}) {
  const status = String(task.status || 'open');
  return accountManagerProgressColumns.find((column) => column.statuses.includes(status))?.key || 'open';
}

function boardFromTasks(tasks = []) {
  const board = Object.fromEntries(accountManagerProgressColumns.map((column) => [column.key, []]));
  tasks.forEach((task) => {
    board[taskLane(task)].push(task);
  });
  return board;
}

function CommandStat({ label, value, detail, tone = 'default' }) {
  return <article className={`admin-command-stat admin-command-stat--${tone}`}><i aria-hidden="true" /><span>{label}</span><strong>{value ?? 0}</strong>{detail ? <small>{detail}</small> : null}</article>;
}

function BrandOperationsBoard({ brands = [] }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  if (!brands.length) {
    return <section className="admin-brand-section"><header><div><h3>{adminLabel(t, 'brandOperations')}</h3><p>{adminLabel(t, 'noBrandOperations')}</p></div></header></section>;
  }
  return (
    <section className="admin-brand-section">
      <header>
        <div><h3>{adminLabel(t, 'brandOperations')}</h3><p>{adminLabel(t, 'brandOperationsDescription')}</p></div>
        <button type="button" className="secondary-button" onClick={() => navigate('/account-manager-admin/clients')}>{adminLabel(t, 'viewAllBrands')}</button>
      </header>
      <div className="admin-brand-grid">
        {brands.slice(0, 8).map((brand) => (
          <article className={`admin-brand-card admin-brand-card--${brand.riskLevel}`} key={brand.id}>
            <header>
              <div>
                <span className="eyebrow">{adminLabel(t, 'brand')}</span>
                <h3>{brand.name}</h3>
              </div>
              <button type="button" className="text-button" onClick={() => navigate(brand.href)}>{t('accountManagerAdmin.actions.view')}</button>
            </header>
            <div className="admin-brand-card__status">
              <AdminStatus value={brand.riskLevel} />
              <span>{adminLabel(t, 'nextDeadline')}: {formatAdminDate(brand.nextDeadline, i18n.language)}</span>
            </div>
            <div className="admin-brand-card__owner">
              <span>{brand.owner?.initials || 'AM'}</span>
              <div><strong>{brand.owner?.name || adminLabel(t, 'unassigned')}</strong><small>{adminLabel(t, 'owner')}</small></div>
            </div>
            <dl className="admin-brand-card__metrics">
              <div><dt>{t('accountManagerAdmin.labels.activeEvents')}</dt><dd>{brand.activeEvents}</dd></div>
              <div><dt>{adminLabel(t, 'openWork')}</dt><dd>{brand.openWorkCount}</dd></div>
              <div><dt>{adminLabel(t, 'blockers')}</dt><dd>{(brand.counts?.overdueTasks || 0) + (brand.counts?.failedUploads || 0) + (brand.counts?.unresolvedFeedback || 0)}</dd></div>
            </dl>
            <div className="admin-brand-card__chips" aria-label={adminLabel(t, 'workTypes')}>
              {['activeTasks', 'studioRequests', 'packagesWaitingReview', 'photoUpdates', 'photographerTasks', 'proposals'].map((key) => brand.counts?.[key] ? <span key={key}>{workTypeLabel(t, key)} <strong>{brand.counts[key]}</strong></span> : null)}
            </div>
            <ul className="admin-brand-card__work">
              {(brand.currentWork || []).slice(0, 3).map((item) => (
                <li key={`${item.type}-${item.id}`}>
                  <button type="button" onClick={() => navigate(item.href)}>
                    <strong>{item.title}</strong>
                    <span>{workTypeLabel(t, item.type)} · {formatAdminDate(item.deadline, i18n.language)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </section>
  );
}

function AttentionBoard({ items = [] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <section className="admin-dashboard-panel admin-attention-panel">
      <header><div><h3>{t('accountManagerAdmin.labels.attention')}</h3><p>Blockers, overdue items, and capacity issues</p></div></header>
      {!items.length ? <p className="admin-panel-empty">{t('accountManagerAdmin.labels.noAttention')}</p> : (
        <div className="admin-attention-table">
          <div className="admin-attention-row admin-attention-row--head"><span>{t('accountManagerAdmin.labels.priority')}</span><span>{t('accountManagerAdmin.labels.title')}</span><span>{adminLabel(t, 'action')}</span></div>
          {items.slice(0, 5).map((item, index) => (
            <button className="admin-attention-row" type="button" key={`${item.type}-${item.title}-${index}`} onClick={() => navigate(item.href)}>
              <span><em className={`admin-risk-token admin-risk-token--${String(item.type).includes('upload') ? 'danger' : String(item.type).includes('manager') ? 'warn' : 'danger'}`}>{attentionLabel(item.type)}</em></span>
              <strong>{item.title}</strong>
              <span>{attentionAction(item.type)} {'->'}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function TeamWorkloadBoard({ team = [] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <section className="admin-dashboard-panel admin-team-load-panel">
      <header><div><h3>{t('accountManagerAdmin.labels.teamWorkload')}</h3><p>Current capacity and task distribution</p></div></header>
      <div className="admin-team-load-list">
        {team.slice(0, 4).map((member) => (
          <button className={`admin-team-load-row admin-team-load-row--${member.state}`} type="button" key={member.id} onClick={() => navigate(`/account-manager-admin/team/${member.id}`)}>
            <div className="admin-team-load-row__top">
              <span className="admin-person-dot">{member.initials || initials(member.name)}</span>
              <div><strong>{member.name}</strong><small>{adminLabel(t, 'accountManager')}</small></div>
              <em>{t(`accountManagerAdmin.workload.${member.state}`)}</em>
            </div>
            <div className="admin-load-bar"><i style={{ width: `${Math.min(100, member.percent || 0)}%` }} /></div>
            <div className="admin-team-load-row__meta"><span><strong>{member.activeTasks}</strong> active</span><span><strong>{member.overdueTasks}</strong> overdue</span><span>{member.percent || 0}%</span></div>
          </button>
        ))}
      </div>
    </section>
  );
}

function RecentActivityBoard({ rows = [] }) {
  const { t, i18n } = useTranslation();
  return (
    <section className="admin-dashboard-panel admin-recent-panel">
        <header><div><h3>{adminLabel(t, 'recentActivity')}</h3><p>{adminLabel(t, 'recentActivityDescription')}</p></div><a href="/account-manager-admin/activity">View all logs {'->'}</a></header>
      <div className="admin-recent-table">
        <div className="admin-recent-row admin-recent-row--head"><span>{adminLabel(t, 'accountManager')}</span><span>{adminLabel(t, 'action')}</span><span>{adminLabel(t, 'details')}</span><span>Date</span></div>
        {rows.slice(0, 6).map((item, index) => (
          <div className="admin-recent-row" key={item.id || index}>
            <span><i className="admin-person-dot">{initials(item.actorName)}</i><strong>{item.actorName || 'System'}</strong></span>
            <span><em>{humanize(item.action)}</em></span>
            <span>{item.detail || item.resource || '-'}</span>
            <span>{formatAdminDate(item.createdAt, i18n.language)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function AccountManagerAdminDashboardPage() {
  const { t } = useTranslation();
  const resource = useAdminResource(() => accountManagerAdminApi.dashboard({ forceRefresh: true }), 'admin-dashboard');
  const cockpit = useMemo(() => {
    const brands = resource.data?.brandOperations || [];
    const atRiskBrands = brands.filter((brand) => ['critical', 'watch'].includes(brand.riskLevel)).length;
    const openBrandWork = brands.reduce((sum, brand) => sum + Number(brand.openWorkCount || 0), 0);
    const loadedTeam = (resource.data?.teamWorkload || []).filter((member) => ['high', 'at_capacity'].includes(member.state)).length;
    return { brands, atRiskBrands, openBrandWork, loadedTeam };
  }, [resource.data]);

  return (
    <AdminPage title={t('accountManagerAdmin.pages.dashboard')} description={t('accountManagerAdmin.descriptions.dashboard')}>
      <AdminResourceState resource={resource}>
        {resource.data ? <>
          <section className="admin-command-grid" aria-label={adminLabel(t, 'commandCenter')}>
            <CommandStat label={adminLabel(t, 'brandsWorking')} value={cockpit.brands.length} detail={t('accountManagerAdmin.labels.openWorkDetail', { count: cockpit.openBrandWork, defaultValue: `${cockpit.openBrandWork} open work items` })} tone="brand" />
            <CommandStat label={adminLabel(t, 'brandsAtRisk')} value={cockpit.atRiskBrands} detail={adminLabel(t, 'needsDecision')} tone={cockpit.atRiskBrands ? 'risk' : 'good'} />
            <CommandStat label={adminLabel(t, 'loadedManagers')} value={cockpit.loadedTeam} detail={adminLabel(t, 'capacityWatch')} tone={cockpit.loadedTeam ? 'watch' : 'good'} />
            <CommandStat label={adminLabel(t, 'deliveryBlockers')} value={(resource.data.summary.overdueTasks || 0) + (resource.data.summary.failedUploads || 0) + (resource.data.summary.unresolvedFeedback || 0)} detail={adminLabel(t, 'overdueUploadsFeedback')} tone="risk" />
          </section>
          <AdminSummaryCards items={summaryItems(t, resource.data.summary)} />
          <BrandOperationsBoard brands={cockpit.brands} />
          <div className="admin-dashboard-grid">
            <AttentionBoard items={resource.data.attention || []} />
            <TeamWorkloadBoard team={resource.data.teamWorkload || []} />
          </div>
          <RecentActivityBoard rows={resource.data.recentActivity || []} />
        </> : null}
      </AdminResourceState>
    </AdminPage>
  );
}

export function AccountManagerAdminProgressPage() {
  const { t, i18n } = useTranslation();
  const [operationsView, setOperationsView] = useState('board');
  const [draggingTaskId, setDraggingTaskId] = useState(null);
  const [moveError, setMoveError] = useState('');
  const resource = useAdminResource(() => accountManagerAdminApi.progress({}), 'admin-progress');
  const taskResource = useAdminResource(() => accountManagerAdminApi.tasks({ view: 'all', pageSize: 100 }), 'admin-progress-tasks');
  const data = resource.data || {};
  const summary = data.summary || {};
  const performance = data.performance || {};
  const teamWorkload = Array.isArray(data.teamWorkload) ? data.teamWorkload : [];
  const tasks = Array.isArray(taskResource.data?.items) ? taskResource.data.items : [];
  const taskBoard = useMemo(() => boardFromTasks(tasks), [tasks]);
  const totalTasks = Number(summary.activeTasks || 0) + Number(summary.completedTasks || 0);
  const busiestManager = [...teamWorkload].sort((a, b) => Number(b.activeTasks || 0) - Number(a.activeTasks || 0))[0];
  const needsAttention = [...teamWorkload].sort((a, b) => Number(b.overdueTasks || 0) - Number(a.overdueTasks || 0))[0];

  async function moveTaskToColumn(taskId, column) {
    const task = tasks.find((item) => String(item.id) === String(taskId));
    if (!task || task.status === column.status) return;
    setMoveError('');
    const result = await accountManagerAdminApi.updateTask(task.id, {
      status: column.status,
      progress: column.status === 'completed' ? 100 : task.progress,
      reason: `Moved to ${column.title} from progress board.`,
    }).catch((error) => {
      setMoveError(error?.message || String(error));
      return null;
    });
    if (result) {
      resource.retry();
      taskResource.retry();
    }
  }

  return (
    <AdminPage title={t('accountManagerAdmin.pages.progress')} description={t('accountManagerAdmin.descriptions.progress')}>
      <AdminResourceState resource={resource}>
        {resource.data ? (
          <div className="studio-workspace account-manager-admin-progress-studio">
            <section className="portal-panel studio-progress-hero">
              <div>
                <p className="eyebrow">Department Progress</p>
                <h3>{t('accountManagerAdmin.pages.progress')}</h3>
                <p className="studio-muted">{t('accountManagerAdmin.descriptions.progress')}</p>
              </div>
              <div className="studio-progress-hero__stats">
                <article className="portal-card">
                  <span>Most Active</span>
                  <strong>{busiestManager?.name || 'No activity yet'}</strong>
                  <p>{busiestManager ? `${formatAdminNumber(busiestManager.activeTasks, i18n.language)} active tasks / ${busiestManager.percent}% capacity` : 'No active manager workload.'}</p>
                </article>
                <article className="portal-card">
                  <span>Completion Rate</span>
                  <strong>{performance.taskCompletionRate ?? 0}%</strong>
                  <p>{formatAdminNumber(summary.completedTasks, i18n.language)} completed of {formatAdminNumber(totalTasks, i18n.language)} tracked tasks.</p>
                </article>
                <article className="portal-card">
                  <span>Needs Attention</span>
                  <strong>{Number(summary.overdueTasks || 0) ? needsAttention?.name || 'Delivery risk' : 'No blockers'}</strong>
                  <p>{formatAdminNumber(summary.overdueTasks, i18n.language)} overdue tasks and {formatAdminNumber(summary.failedUploads, i18n.language)} failed uploads.</p>
                </article>
              </div>
            </section>

            <AdminSummaryCards items={summaryItems(t, summary)} />

            <div className="portal-card-grid studio-progress-split">
              <article className="portal-panel">
                <div className="studio-drawer__header">
                  <div>
                    <p className="eyebrow">Team</p>
                    <h3>{t('accountManagerAdmin.labels.teamWorkload')}</h3>
                  </div>
                </div>
                <div className="admin-team-load-list">
                  {teamWorkload.map((member) => {
                    const tone = workloadTone(member);
                    return (
                      <article className={`admin-team-load-row admin-team-load-row--${tone}`} key={member.id || member.name}>
                        <div className="admin-team-load-row__top">
                          <span className="admin-person-dot">{initials(member.name)}</span>
                          <div><strong>{member.name}</strong><small>{humanize(member.state)}</small></div>
                          <em>{member.percent ?? 0}%</em>
                        </div>
                        <div className="admin-load-bar"><i style={{ width: `${Math.max(0, Math.min(100, Number(member.percent || 0)))}%` }} /></div>
                        <div className="admin-team-load-row__meta">
                          <span><strong>{formatAdminNumber(member.activeTasks, i18n.language)}</strong> active</span>
                          <span><strong>{formatAdminNumber(member.overdueTasks, i18n.language)}</strong> overdue</span>
                          <span>{formatAdminNumber(member.activeClients, i18n.language)} clients</span>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </article>

              <article className="portal-panel">
                <div className="studio-drawer__header">
                  <div>
                    <p className="eyebrow">Delivery Tracking</p>
                    <h3>Performance Health</h3>
                  </div>
                </div>
                <div className="portal-card-grid studio-progress-cards">
                  {Object.entries(performance).map(([key, value]) => (
                    <article className="portal-card" key={key}>
                      <span>{progressLabel(key)}</span>
                      <strong>{value}%</strong>
                    </article>
                  ))}
                  <article className="portal-card">
                    <span>Open studio requests</span>
                    <strong>{formatAdminNumber(summary.openStudioRequests, i18n.language)}</strong>
                  </article>
                </div>
                <div className="studio-progress-deadline-list">
                  {[
                    ['Overdue tasks', summary.overdueTasks, 'overdue'],
                    ['Packages waiting review', summary.packagesWaitingReview, 'waiting_for_review'],
                    ['Photo-update requests', summary.openPhotoUpdates, 'open'],
                    ['Upload failures', summary.failedUploads, 'failed'],
                  ].map(([label, value, state]) => (
                    <div className="studio-progress-deadline-list__item" key={label}>
                      <div>
                        <strong>{label}</strong>
                        <span>{formatAdminNumber(value, i18n.language)} current items</span>
                      </div>
                      <AdminStatus value={state} />
                    </div>
                  ))}
                </div>
              </article>
            </div>

            <section className="portal-panel">
              <div className="studio-drawer__header">
                <div>
                  <p className="eyebrow">Operations Board</p>
                  <h3>Task Workflow</h3>
                  <span className="studio-muted">Drag account-manager tasks between lanes to update status.</span>
                </div>
                <div className="studio-view-toggle" role="tablist" aria-label="Progress view">
                  <button type="button" className={operationsView === 'board' ? 'primary-button' : ''} onClick={() => setOperationsView('board')}>Board</button>
                  <button type="button" className={operationsView === 'table' ? 'primary-button' : ''} onClick={() => setOperationsView('table')}>Table</button>
                </div>
              </div>
              {moveError ? <p className="message--warning" role="status">{moveError}</p> : null}
              {taskResource.loading ? <p className="studio-muted">Loading tasks...</p> : null}
              {taskResource.error ? <p className="message--warning" role="status">{taskResource.error}</p> : null}

              {operationsView === 'board' ? (
                <div className="studio-kanban account-manager-admin-progress-board">
                  {accountManagerProgressColumns.map((column) => (
                    <section
                      className="studio-kanban__column"
                      key={column.key}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={async (event) => {
                        event.preventDefault();
                        const taskId = event.dataTransfer.getData('text/plain') || draggingTaskId;
                        setDraggingTaskId(null);
                        if (taskId) await moveTaskToColumn(taskId, column);
                      }}
                    >
                      <header className="studio-kanban__column-header">
                        <div><span>{column.title}</span><strong>{taskBoard[column.key]?.length || 0}</strong></div>
                      </header>
                      <div className="studio-kanban__cards">
                        {(taskBoard[column.key] || []).map((task) => (
                          <article
                            className="studio-kanban-card"
                            draggable
                            key={task.id}
                            onDragStart={(event) => {
                              setDraggingTaskId(String(task.id));
                              event.dataTransfer.setData('text/plain', String(task.id));
                            }}
                            onDragEnd={() => setDraggingTaskId(null)}
                          >
                            <div className="studio-kanban-card__header">
                              <strong>{task.title}</strong>
                              <AdminStatus value={task.status} />
                            </div>
                            <div className="studio-kanban-card__meta">
                              <span>{task.assigneeName || 'Unassigned'}</span>
                              <span>{formatAdminDate(task.dueDate, i18n.language)}</span>
                            </div>
                            <div className="studio-kanban-card__footer">
                              <AdminStatus value={task.priority || 'normal'} />
                              <span>{task.taskNumber}</span>
                            </div>
                            <div className="studio-progress-bar">
                              <span style={{ width: `${Math.max(0, Math.min(100, Number(task.progress || 0)))}%` }} />
                            </div>
                          </article>
                        ))}
                        {!(taskBoard[column.key] || []).length ? <p className="studio-muted">No tasks in this lane.</p> : null}
                      </div>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="portal-table-wrap">
                  <table className="portal-table studio-table">
                    <thead><tr><th>Task</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due Date</th><th>Progress</th></tr></thead>
                    <tbody>
                      {tasks.map((task) => (
                        <tr key={task.id}>
                          <td><strong>{task.title}</strong></td>
                          <td>{task.assigneeName || 'Unassigned'}</td>
                          <td><AdminStatus value={task.status} /></td>
                          <td><AdminStatus value={task.priority || 'normal'} /></td>
                          <td>{formatAdminDate(task.dueDate, i18n.language)}</td>
                          <td>{task.progress ?? 0}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div className="portal-card-grid studio-progress-split">
              <AdminSection title="Manager Capacity">
                <div className="portal-table-wrap">
                  <table className="portal-table studio-table">
                    <thead><tr><th>{t('accountManagerAdmin.labels.assignee')}</th><th>{t('accountManagerAdmin.labels.workload')}</th><th>%</th><th>{t('accountManagerAdmin.labels.activeTasks')}</th><th>{t('accountManagerAdmin.labels.overdueTasks')}</th></tr></thead>
                    <tbody>
                      {teamWorkload.map((member) => (
                        <tr key={member.id || member.name}>
                          <td><strong>{member.name}</strong></td>
                          <td><AdminStatus value={member.state} /></td>
                          <td>{member.percent ?? 0}%</td>
                          <td>{formatAdminNumber(member.activeTasks, i18n.language)}</td>
                          <td>{formatAdminNumber(member.overdueTasks, i18n.language)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AdminSection>

              <AdminSection title="Progress Signals">
                <div className="portal-table-wrap">
                  <table className="portal-table studio-table">
                    <thead><tr><th>Metric</th><th>Value</th><th>Signal</th></tr></thead>
                    <tbody>
                      {Object.entries(performance).map(([key, value]) => (
                        <tr key={key}>
                          <td><strong>{progressLabel(key)}</strong></td>
                          <td>{value}%</td>
                          <td><AdminStatus value={progressSignal(key, value)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </AdminSection>
            </div>
          </div>
        ) : null}
      </AdminResourceState>
    </AdminPage>
  );
}
