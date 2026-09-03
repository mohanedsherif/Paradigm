import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { resolveApiAssetUrl } from '@shared/services/api.js';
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

function RefreshButton({ onRefresh, loading, label = 'Refresh' }) {
  return (
    <button type="button" className="icon-button" onClick={onRefresh} disabled={loading} aria-label={label} title={label}>
      <RefreshCw size={18} strokeWidth={1.75} className={loading ? 'is-spinning' : ''} />
    </button>
  );
}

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
      <AccountManagerPage
        title={t('accountManager.pages.dashboard')}
        description={t('accountManager.dashboard.description')}
        actions={<RefreshButton onRefresh={resource.retry} loading={resource.loading} label="Refresh dashboard" />}
      >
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
  active: ['not_started', 'open', 'in_progress', 'waiting_for_studio', 'waiting_for_photographer', 'waiting_for_client', 'waiting_for_review', 'changes_requested', 'blocked', 'overdue', 'assigned'],
  completed: ['completed', 'approved', 'delivered'],
  cancelled: ['cancelled'],
  archived: ['archived'],
};

const taskStatusOptions = [...new Set(Object.values(taskGroups).flat())];
const taskBoardLanes = [
  { key: 'assigned', statuses: ['not_started', 'open', 'assigned'] },
  { key: 'in_progress', statuses: ['in_progress', 'waiting_for_studio', 'waiting_for_photographer', 'waiting_for_client'] },
  { key: 'ready_for_review', statuses: ['waiting_for_review'] },
  { key: 'changes_requested', statuses: ['changes_requested', 'blocked', 'overdue'] },
  { key: 'completed', statuses: ['completed', 'approved', 'delivered'] },
];

function normalizeTaskStatus(value) {
  return String(value || 'open').toLowerCase().replaceAll('-', '_').replaceAll(' ', '_');
}

function taskStatusLabelKey(value) {
  return normalizeTaskStatus(value).toUpperCase();
}

function formatTaskMeta(task) {
  return [task.clientName, task.eventName].filter(Boolean).join(' / ') || task.department || 'Account task';
}

function taskLaneKey(task) {
  const status = normalizeTaskStatus(task.status);
  return taskBoardLanes.find((lane) => lane.statuses.includes(status))?.key || 'assigned';
}

function taskProgress(task) {
  const explicit = Number(task.progressPercentage ?? task.progress);
  if (Number.isFinite(explicit)) return Math.max(0, Math.min(100, explicit));
  const status = normalizeTaskStatus(task.status);
  if (taskGroups.completed.includes(status)) return 100;
  if (status === 'in_progress') return 45;
  if (status.startsWith('waiting_for')) return 65;
  if (['changes_requested', 'blocked', 'overdue'].includes(status)) return 30;
  return 12;
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function formatAttachmentSize(bytes) {
  const size = Number(bytes) || 0;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function isTaskOverdue(task) {
  const value = task.dueDate || task.deadline;
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);
  return date < today && !taskGroups.completed.includes(normalizeTaskStatus(task.status)) && !taskGroups.cancelled.includes(normalizeTaskStatus(task.status));
}

export function AccountManagerTasksPage() {
  const { t } = useTranslation();
  const [view, setView] = useState('kanban');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [taskUpdate, setTaskUpdate] = useState({ status: 'in_progress', progress: '', notes: '' });
  const [taskAttachments, setTaskAttachments] = useState([]);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');
  const action = useAccountManagerAction();
  const resource = useAccountManagerResource(() => accountManagerApi.listTasks(), 'tasks');
  const tasks = asAccountManagerList(resource.data);
  const rows = useMemo(() => tasks.filter((task) => {
    const taskStatus = normalizeTaskStatus(task.status);
    const matchesStatus = !status || taskStatus === status;
    const needle = query.trim().toLowerCase();
    const matchesQuery = !needle || [task.title, task.clientName, task.eventName, task.description, task.instructions, task.taskNumber, task.type]
      .some((value) => String(value || '').toLowerCase().includes(needle));
    return matchesStatus && matchesQuery;
  }), [query, status, tasks]);
  const selectedTask = useMemo(() => tasks.find((task) => String(task.id) === String(selectedTaskId)) || null, [selectedTaskId, tasks]);
  const currentTask = useMemo(() => tasks.find((task) => normalizeTaskStatus(task.status) === 'in_progress') || rows.find((task) => !taskGroups.completed.includes(normalizeTaskStatus(task.status))) || rows[0] || null, [rows, tasks]);
  const columns = [
    { key: 'taskNumber', label: t('accountManager.labels.taskNumber'), render: (task) => task.taskNumber || task.id },
    { key: 'title', label: t('accountManager.labels.title') },
    { key: 'clientName', label: t('accountManager.labels.client') },
    { key: 'eventName', label: t('accountManager.labels.event') },
    { key: 'status', label: t('accountManager.labels.status'), render: (task) => <AccountManagerStatus value={task.status} /> },
    { key: 'dueDate', label: t('accountManager.labels.deadline'), render: (task) => formatAccountManagerDate(task.dueDate || task.deadline) },
    { key: 'actions', label: t('accountManager.labels.actions'), render: (task) => <AccountManagerLink to={`/account-manager/tasks/${encodeURIComponent(task.id)}`}>{t('accountManager.actions.open')}</AccountManagerLink> },
  ];

  function openTask(taskId) {
    setSelectedTaskId(taskId);
    const task = tasks.find((item) => String(item.id) === String(taskId));
    setTaskUpdate({
      status: normalizeTaskStatus(task?.status || 'in_progress'),
      progress: task?.progressPercentage ?? task?.progress ?? '',
      notes: task?.notes || '',
    });
    action.clear();
    setAttachmentError('');
    setTaskAttachments([]);
    accountManagerApi.listTaskAttachments(taskId).then((items) => setTaskAttachments(asAccountManagerList(items))).catch(() => {});
  }

  async function uploadTaskAttachments(fileList) {
    if (!selectedTask || !fileList?.length) return;
    setAttachmentError('');
    setAttachmentUploading(true);
    try {
      for (const file of Array.from(fileList)) {
        const contentBase64 = await readFileAsBase64(file);
        const attachment = await accountManagerApi.uploadTaskAttachment(selectedTask.id, {
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64,
        });
        setTaskAttachments((current) => [...current, attachment]);
      }
    } catch (error) {
      setAttachmentError(error?.message || t('accountManager.tasks.attachmentUploadFailed', { defaultValue: 'Unable to upload the file.' }));
    } finally {
      setAttachmentUploading(false);
    }
  }

  async function removeTaskAttachment(attachmentId) {
    if (!selectedTask) return;
    setAttachmentError('');
    try {
      await accountManagerApi.deleteTaskAttachment(selectedTask.id, attachmentId);
      setTaskAttachments((current) => current.filter((item) => String(item.id) !== String(attachmentId)));
    } catch (error) {
      setAttachmentError(error?.message || t('accountManager.tasks.attachmentUploadFailed', { defaultValue: 'Unable to remove the file.' }));
    }
  }

  function syncUpdatedTask(updated) {
    const nextTasks = tasks.map((task) => String(task.id) === String(updated.id) ? updated : task);
    resource.setData(Array.isArray(resource.data) ? nextTasks : { ...(resource.data || {}), items: nextTasks });
    setSelectedTaskId(updated.id);
    setTaskUpdate((current) => ({ ...current, status: normalizeTaskStatus(updated.status), progress: updated.progressPercentage ?? updated.progress ?? current.progress }));
  }

  async function updateSelectedTask(nextStatus, progressValue) {
    if (!selectedTask) return;
    const normalizedNextStatus = normalizeTaskStatus(nextStatus);
    const updater = normalizedNextStatus === 'completed'
      ? () => accountManagerApi.completeTask(selectedTask.id)
      : normalizedNextStatus === 'open'
        ? () => accountManagerApi.reopenTask(selectedTask.id)
        : () => accountManagerApi.updateTask(selectedTask.id, {
          status: normalizedNextStatus,
          notes: taskUpdate.notes,
          ...(progressValue !== '' && progressValue !== undefined ? { progressPercentage: Number(progressValue) } : {})
        });
    const updated = await action.run(updater, t('accountManager.messages.taskUpdated'));
    if (!updated) return;
    if (normalizedNextStatus === 'completed') {
      const nextTasks = tasks.map((task) => String(task.id) === String(updated.id) ? updated : task);
      resource.setData(Array.isArray(resource.data) ? nextTasks : { ...(resource.data || {}), items: nextTasks });
      setSelectedTaskId(null);
      return;
    }
    syncUpdatedTask(updated);
  }

  async function submitTaskUpdate(event) {
    event.preventDefault();
    if (!selectedTask) return;
    await updateSelectedTask(taskUpdate.status, taskUpdate.progress);
  }

  const orderedRows = [...rows].sort((left, right) => {
    if (view !== 'deadline') return 0;
    return String(left.dueDate || left.deadline || '9999').localeCompare(String(right.dueDate || right.deadline || '9999'));
  });

  return (
    <AccountManagerPermissionBoundary permission="account_manager.tasks.view">
      <AccountManagerPage
        eyebrow={t('accountManager.tasks.portalEyebrow')}
        title={t('accountManager.tasks.myTasks')}
        actions={currentTask ? <button className="primary-button" type="button" onClick={() => openTask(currentTask.id)}>{t('accountManager.tasks.openCurrentTask')}</button> : null}
      >
        <div className="studio-toolbar">
          <label>
            <span>{t('accountManager.labels.search')}</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('accountManager.tasks.searchPlaceholder')} />
          </label>
          <label>
            <span>{t('accountManager.labels.status')}</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">{t('accountManager.tasks.allStatuses')}</option>
              {taskStatusOptions.map((code) => <option key={code} value={code}>{t(`accountManager.status.${taskStatusLabelKey(code)}`, { defaultValue: code })}</option>)}
            </select>
          </label>
          <div className="studio-view-toggle">
            <button className={view === 'kanban' ? 'primary-button' : ''} type="button" onClick={() => setView('kanban')}>{t('accountManager.tasks.kanban')}</button>
            <button className={view === 'table' ? 'primary-button' : ''} type="button" onClick={() => setView('table')}>{t('accountManager.tasks.table')}</button>
            <button className={view === 'deadline' ? 'primary-button' : ''} type="button" onClick={() => setView('deadline')}>{t('accountManager.tasks.deadlines')}</button>
          </div>
        </div>

        <AccountManagerResourceState loading={resource.loading} error={resource.error} retry={resource.retry}>
          {view === 'kanban' ? (
            <div className="studio-kanban">
              {taskBoardLanes.map((lane) => {
                const columnRows = rows.filter((task) => taskLaneKey(task) === lane.key);
                return (
                  <section key={lane.key} className="studio-kanban__column">
                    <div className="studio-kanban__column-header">
                      <strong>{t(`accountManager.tasks.lanes.${lane.key}`, { defaultValue: lane.key.replaceAll('_', ' ') })}</strong>
                      <span>{columnRows.length}</span>
                    </div>
                    <div className="studio-kanban__cards">
                      {columnRows.map((task) => (
                        <article key={task.id} className="studio-kanban-card studio-kanban-card--clickable" role="button" tabIndex={0} onClick={() => openTask(task.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openTask(task.id); } }}>
                          <div className="studio-kanban-card__header">
                            <strong>{task.title}</strong>
                            <span className={`studio-chip studio-chip--${String(task.priority || 'normal').toLowerCase().replaceAll('_', '-')}`}>{t(`accountManager.priority.${taskStatusLabelKey(task.priority)}`, { defaultValue: task.priority || 'Normal' })}</span>
                          </div>
                          <p>{task.description || task.instructions || t('accountManager.tasks.noDescription')}</p>
                          <div className="studio-progress-bar"><span style={{ width: `${taskProgress(task)}%` }} /></div>
                          <div className="studio-task-card__meta">
                            <span>{formatTaskMeta(task)}</span>
                            <span>{formatAccountManagerDate(task.dueDate || task.deadline)}</span>
                          </div>
                          {isTaskOverdue(task) ? <span className="studio-chip studio-chip--changes-requested">{t('accountManager.labels.overdueTasks')}</span> : null}
                        </article>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <section className="portal-panel"><AccountManagerTable columns={columns} rows={orderedRows} /></section>
          )}

          {selectedTask ? (
            <section className="portal-panel studio-task-viewer">
              <div className="studio-drawer__header">
                <div>
                  <p className="eyebrow">{t('accountManager.tasks.details')}</p>
                  <h3>{selectedTask.title}</h3>
                  <p className="studio-muted">{formatTaskMeta(selectedTask)}</p>
                </div>
                <button type="button" className="text-button" onClick={() => setSelectedTaskId(null)}>{t('accountManager.actions.cancel')}</button>
              </div>
              <div className="studio-task-detail-grid">
                <div className="portal-card"><span>{t('accountManager.labels.status')}</span><strong><AccountManagerStatus value={selectedTask.status} /></strong></div>
                <div className="portal-card"><span>{t('accountManager.labels.deadline')}</span><strong>{formatAccountManagerDate(selectedTask.dueDate || selectedTask.deadline)}</strong></div>
                <div className="portal-card"><span>{t('accountManager.labels.priority')}</span><strong>{selectedTask.priority || '—'}</strong></div>
                <div className="portal-card"><span>{t('accountManager.dashboard.progress')}</span><strong>{taskProgress(selectedTask)}%</strong></div>
              </div>
              <div className="studio-task-detail-copy">
                <div><strong>{t('accountManager.labels.description')}</strong><p>{selectedTask.description || selectedTask.instructions || t('accountManager.tasks.noDescription')}</p></div>
                <div><strong>{t('accountManager.labels.instructions')}</strong><p>{selectedTask.notes || '—'}</p></div>
                <div><strong>{t('accountManager.labels.taskNumber')}</strong><p>{selectedTask.taskNumber || selectedTask.id}</p></div>
                <div><strong>{t('accountManager.labels.activity')}</strong><p>{selectedTask.latestActivity || selectedTask.updatedAt || selectedTask.createdAt || '—'}</p></div>
              </div>
              <form className="studio-form studio-form--compact portal-panel" onSubmit={submitTaskUpdate}>
                <div className="section-intro">
                  <p className="eyebrow">{t('accountManager.tasks.submitEyebrow')}</p>
                  <h3>{t('accountManager.tasks.submitTitle')}</h3>
                  <p>{t('accountManager.tasks.submitDescription')}</p>
                </div>
                <label>
                  <span>{t('accountManager.labels.status')}</span>
                  <select value={taskUpdate.status} onChange={(event) => setTaskUpdate((current) => ({ ...current, status: event.target.value }))}>
                    {taskStatusOptions.filter((code) => !['archived', 'cancelled'].includes(code)).map((code) => <option key={code} value={code}>{t(`accountManager.status.${taskStatusLabelKey(code)}`, { defaultValue: code })}</option>)}
                  </select>
                </label>
                <label>
                  <span>{t('accountManager.labels.message')}</span>
                  <textarea value={taskUpdate.notes} onChange={(event) => setTaskUpdate((current) => ({ ...current, notes: event.target.value }))} placeholder={t('accountManager.tasks.submitNotesPlaceholder')} />
                </label>
                <div className="task-attachments">
                  <label>
                    <span>{t('accountManager.tasks.attachments')}</span>
                    <input
                      type="file"
                      multiple
                      accept=".jpg,.jpeg,.png,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip"
                      disabled={attachmentUploading}
                      onChange={(event) => { uploadTaskAttachments(event.target.files); event.target.value = ''; }}
                    />
                  </label>
                  <p className="studio-muted">{t('accountManager.tasks.attachmentsHint')}</p>
                  {attachmentUploading ? <p className="studio-muted">{t('accountManager.tasks.uploadingAttachment')}</p> : null}
                  {attachmentError ? <p className="message--warning" role="status">{attachmentError}</p> : null}
                  {taskAttachments.length ? (
                    <ul className="task-attachments__list">
                      {taskAttachments.map((attachment) => (
                        <li key={attachment.id}>
                          <a href={resolveApiAssetUrl(attachment.downloadUrl)} target="_blank" rel="noreferrer">{attachment.fileName}</a>
                          <span className="studio-muted">{formatAttachmentSize(attachment.sizeBytes)}</span>
                          <button type="button" className="text-button" onClick={() => removeTaskAttachment(attachment.id)}>{t('accountManager.tasks.removeAttachment')}</button>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="studio-muted">{t('accountManager.tasks.noAttachments')}</p>}
                </div>
                <div className="studio-actions">
                  <button className="secondary-button" type="button" disabled={action.pending} onClick={() => updateSelectedTask('in_progress')}>{t('accountManager.actions.continue')}</button>
                  <button className="primary-button" type="submit" disabled={action.pending}>{t('accountManager.tasks.submitUpdate')}</button>
                  <button className="text-button" type="button" disabled={action.pending} onClick={() => updateSelectedTask('completed')}>{t('accountManager.actions.complete')}</button>
                  <button className="text-button" type="button" disabled={action.pending} onClick={() => updateSelectedTask('open')}>{t('accountManager.actions.reopen')}</button>
                </div>
                <AccountManagerActionMessage error={action.error} success={action.success} />
              </form>
            </section>
          ) : null}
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
