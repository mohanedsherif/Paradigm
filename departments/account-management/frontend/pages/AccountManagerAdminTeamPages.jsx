import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
import { AdminActionMessage, AdminPage, AdminResourceState, AdminSection, AdminStatus, AdminTable, useAdminAction, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

function getInitials(name) {
  return String(name || 'AM')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'AM';
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, Number(value || 0)));
}

function isPastDue(value) {
  if (!value) return false;
  const due = new Date(`${String(value).slice(0, 10)}T23:59:59`);
  return Number.isFinite(due.getTime()) && due.getTime() < Date.now();
}

function formatTaskDate(value) {
  if (!value) return 'No deadline';
  return new Date(value).toLocaleDateString();
}

function taskStatusLabel(value) {
  return String(value || 'draft').replaceAll('_', ' ');
}

function activeTask(task) {
  return !['completed', 'approved', 'delivered', 'cancelled', 'archived'].includes(String(task.status || '').toLowerCase());
}

// 'active'/'completed'/'cancelled'/'archived' are coarse view buckets already
// scoped server-side (e.g. 'active' covers 'draft', 'assigned', 'in_progress',
// etc.) — no task's status literally equals the bucket name, so matching it
// again here would hide every row. Only re-match a literal, specific status
// (e.g. 'ready_for_review' from the focus cards).
const TASK_VIEW_BUCKETS = new Set(['all', 'active', 'completed', 'cancelled', 'archived']);

function taskMatchesFilters(task, filters) {
  const search = filters.search.trim().toLowerCase();
  if (search && ![task.title, task.taskNumber, task.assigneeName, task.instructions, task.clientId, task.eventId].some((value) => String(value || '').toLowerCase().includes(search))) return false;
  if (filters.status === 'overdue') return activeTask(task) && isPastDue(task.dueDate);
  if (filters.status === 'high') return ['high', 'urgent'].includes(String(task.priority || '').toLowerCase());
  if (filters.status && !TASK_VIEW_BUCKETS.has(filters.status) && String(task.status || '').toLowerCase() !== filters.status) return false;
  if (filters.assignee && !(task.assigneeUserIds || [task.assigneeUserId]).some((id) => String(id || '') === String(filters.assignee))) return false;
  if (filters.priority && String(task.priority || '').toLowerCase() !== filters.priority) return false;
  return true;
}

function AccountManagerAdminTaskStudioView({ tasks, team, initialView, onViewChange, onOpenTask, onCreateTask }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ search: '', status: initialView || 'active', assignee: '', priority: '' });
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const rows = useMemo(() => tasks.filter((task) => taskMatchesFilters(task, filters)), [tasks, filters]);
  const overdue = tasks.filter((task) => activeTask(task) && isPastDue(task.dueDate));
  const review = tasks.filter((task) => ['ready_for_review', 'in_review', 'waiting_for_review'].includes(String(task.status || '').toLowerCase()));
  const highPriority = tasks.filter((task) => ['high', 'urgent'].includes(String(task.priority || '').toLowerCase()));
  const selectedTask = rows.find((task) => String(task.id) === String(selectedTaskId)) || rows[0] || null;
  const capacityRows = team.map((member) => ({
    ...member,
    activeCount: tasks.filter((task) => activeTask(task) && (task.assigneeUserIds || [task.assigneeUserId]).some((id) => String(id || '') === String(member.id))).length
  })).sort((left, right) => right.activeCount - left.activeCount).slice(0, 5);

  useEffect(() => {
    if (!selectedTaskId && rows[0]?.id) setSelectedTaskId(rows[0].id);
    if (selectedTaskId && rows.length && !rows.some((task) => String(task.id) === String(selectedTaskId))) setSelectedTaskId(rows[0].id);
  }, [rows, selectedTaskId]);

  function setStatus(status, nextView = status) {
    setFilters((current) => ({ ...current, status }));
    if (['active', 'completed', 'cancelled', 'archived'].includes(nextView)) onViewChange(nextView);
  }

  return (
    <div className="studio-workspace studio-workspace--plane account-manager-admin-task-studio">
      <form className="portal-panel admin-task-studio-filters" onSubmit={(event) => event.preventDefault()}>
        <label className="field"><span>{t('accountManagerAdmin.labels.search')}</span><input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} type="search" /></label>
        <label className="field"><span>{t('accountManagerAdmin.labels.assignee')}</span><select value={filters.assignee} onChange={(event) => setFilters({ ...filters, assignee: event.target.value })}><option value="">All</option>{team.map((member) => <option value={member.id} key={member.id}>{member.name}</option>)}</select></label>
        <label className="field"><span>{t('accountManagerAdmin.labels.priority')}</span><select value={filters.priority} onChange={(event) => setFilters({ ...filters, priority: event.target.value })}><option value="">All</option>{['low', 'normal', 'high', 'urgent'].map((priority) => <option value={priority} key={priority}>{priority}</option>)}</select></label>
        <button className="primary-button" type="button" onClick={onCreateTask}>{t('accountManagerAdmin.navigation.assignTask')}</button>
      </form>

      <div className="studio-plane-layout">
        <aside className="studio-plane-sidebar portal-panel">
          <div className="studio-drawer__header"><div><p className="eyebrow">Control room</p><h3>Manager focus</h3></div></div>
          <div className="studio-focus-grid">
            <button type="button" className="studio-focus-card" onClick={() => setStatus('overdue')}><span>Overdue</span><strong>{overdue.length}</strong></button>
            <button type="button" className="studio-focus-card" onClick={() => setStatus('high')}><span>High Priority</span><strong>{highPriority.length}</strong></button>
            <button type="button" className="studio-focus-card" onClick={() => setStatus('ready_for_review')}><span>Review</span><strong>{review.length}</strong></button>
            <button type="button" className="studio-focus-card" disabled><span>Visible</span><strong>{rows.length}</strong></button>
          </div>
          <div className="studio-plane-sidebar__groups">
            <div className="studio-plane-group">
              <strong>Views</strong>
              {['active', 'completed', 'cancelled', 'archived'].map((view) => (
                <button key={view} type="button" className={`studio-plane-group__item ${filters.status === view ? 'studio-plane-group__item--active' : ''}`} onClick={() => setStatus(view)}>
                  {t(`accountManagerAdmin.views.${view}`)}
                </button>
              ))}
            </div>
            <div className="studio-plane-group">
              <strong>Capacity</strong>
              <div className="studio-capacity-list">
                {capacityRows.map((member) => (
                  <button key={member.id} type="button" className={`studio-capacity-item ${String(filters.assignee) === String(member.id) ? 'studio-capacity-item--active' : ''}`} onClick={() => setFilters((current) => ({ ...current, assignee: String(current.assignee) === String(member.id) ? '' : member.id }))}>
                    <span className="avatar studio-capacity-item__avatar">{member.initials || getInitials(member.name)}</span>
                    <span><strong>{member.name}</strong><small>{member.activeCount} active items</small></span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>

        <section className="studio-plane-main portal-panel">
          <div className="studio-drawer__header">
            <div><p className="eyebrow">Production queue</p><h3>{filters.status === 'overdue' ? 'Overdue work' : filters.status === 'high' ? 'High priority work' : t(`accountManagerAdmin.views.${filters.status}`, { defaultValue: 'All work items' })}</h3></div>
            <div className="studio-queue-health"><span>{rows.length} visible</span><span>{review.length} review</span><span>{overdue.length} overdue</span></div>
          </div>
          <div className="studio-plane-list">
            <div className="studio-plane-list__header"><span>#</span><span>Title</span><span>Status</span><span>Priority</span><span>Assignee</span><span /></div>
            {rows.length ? rows.map((task) => (
              <article key={task.id} className={`studio-plane-row ${String(task.id) === String(selectedTask?.id) ? 'studio-plane-row--active' : ''}`} role="button" tabIndex={0} onClick={() => setSelectedTaskId(task.id)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedTaskId(task.id); } }}>
                <span className="studio-plane-row__id">{task.taskNumber || task.id}</span>
                <div className="studio-plane-row__title">
                  <strong>{task.title}</strong>
                  <small>{task.clientId || 'Internal'} / {task.eventId || 'No event'}</small>
                  <div className="studio-plane-row__signals">
                    <span className="studio-plane-row__meta-tag">{task.taskType || 'task'}</span>
                    <span className="studio-plane-row__meta-tag">Due {formatTaskDate(task.dueDate)}</span>
                    {activeTask(task) && isPastDue(task.dueDate) ? <span className="status-pill status-pill--urgent">Overdue</span> : null}
                  </div>
                  <div className="studio-progress-bar studio-progress-bar--row"><span style={{ width: `${clampPercent(task.progress)}%` }} /></div>
                </div>
                <AdminStatus value={task.status} />
                <AdminStatus value={task.priority || 'normal'} />
                <span>{task.assigneeName || 'Unassigned'}</span>
                <div className="studio-row-actions">
                  <button type="button" onClick={(event) => { event.stopPropagation(); onOpenTask(task); }}>{t('accountManagerAdmin.actions.view')}</button>
                </div>
              </article>
            )) : <p className="studio-muted">{t('accountManagerAdmin.states.taskEmpty')}</p>}
          </div>
        </section>

        <aside className="studio-plane-detail">
          {selectedTask ? (
            <section className="portal-panel studio-plane-properties">
              <div className="studio-drawer__header"><div><p className="eyebrow">Task properties</p><h3>{selectedTask.title}</h3></div></div>
              <div className="studio-plane-properties__grid">
                <div><span>Status</span><strong>{taskStatusLabel(selectedTask.status)}</strong></div>
                <div><span>Assignee</span><strong>{selectedTask.assigneeName || 'Unassigned'}</strong></div>
                <div><span>Priority</span><strong>{selectedTask.priority || 'normal'}</strong></div>
                <div><span>Deadline</span><strong>{formatTaskDate(selectedTask.dueDate)}</strong></div>
                <div><span>Progress</span><strong>{clampPercent(selectedTask.progress)}%</strong></div>
                <div><span>Effort</span><strong>{selectedTask.estimatedEffort || 0}</strong></div>
              </div>
              <div className="studio-progress-bar studio-progress-bar--detail"><span style={{ width: `${clampPercent(selectedTask.progress)}%` }} /></div>
              <div className="studio-plane-properties__copy">
                <p><strong>Instructions:</strong> {selectedTask.instructions || 'No instructions added.'}</p>
                <p><strong>Task type:</strong> {String(selectedTask.taskType || 'other').replaceAll('_', ' ')}</p>
              </div>
              <div className="studio-actions"><button className="primary-button" type="button" onClick={() => onOpenTask(selectedTask)}>{t('accountManagerAdmin.actions.view')}</button></div>
            </section>
          ) : <section className="portal-panel"><p className="eyebrow">Task detail</p><h3>Select a task</h3><p className="studio-muted">Choose a row to inspect workload, assignee, deadline, and instructions.</p></section>}
        </aside>
      </div>
    </div>
  );
}

export function AccountManagerAdminTasksPage() {
  const { t } = useTranslation(); const navigate = useNavigate();
  const initialStatus = new URLSearchParams(window.location.search).get('status') || 'active';
  const [view, setView] = useState('active');
  const resource = useAdminResource(() => accountManagerAdminApi.tasks({ view, pageSize: 100 }), view);
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'tasks-team');
  const tasks = adminItems(resource.data);
  const members = adminItems(team.data);
  return <section className="portal-page account-manager-admin-page"><AdminResourceState resource={resource} emptyMessage={t('accountManagerAdmin.states.taskEmpty')}><AccountManagerAdminTaskStudioView tasks={tasks} team={members} initialView={initialStatus} onViewChange={setView} onOpenTask={(row) => navigate(`/account-manager-admin/tasks/${row.id}`)} onCreateTask={() => navigate('/account-manager-admin/tasks/assign')} /></AdminResourceState></section>;
}

export function AccountManagerAdminTaskDetailPage({ taskId }) {
  const { t } = useTranslation(); const resource = useAdminResource(() => accountManagerAdminApi.task(taskId), taskId); const action = useAdminAction();
  const execute = async (operation, message) => { const result = await action.run(operation, message); if (result) resource.retry(); };
  return <AdminPage title={resource.data?.title || t('accountManagerAdmin.pages.taskDetail')} description={resource.data?.taskNumber}><AdminResourceState resource={resource}>{resource.data ? <><AdminActionMessage action={action} /><AdminSection title={t('accountManagerAdmin.pages.taskDetail')} actions={<><button className="secondary-button" type="button" disabled={action.pending} onClick={() => execute(() => accountManagerAdminApi.completeTask(taskId), t('accountManagerAdmin.messages.taskUpdated'))}>{t('accountManagerAdmin.actions.complete')}</button>{['completed', 'approved', 'delivered'].includes(resource.data.status) ? <button className="secondary-button" type="button" onClick={() => { const reason = window.prompt(t('accountManagerAdmin.labels.reason')); if (reason) execute(() => accountManagerAdminApi.reopenTask(taskId, reason), t('accountManagerAdmin.messages.taskUpdated')); }}>{t('accountManagerAdmin.actions.reopen')}</button> : null}<button className="text-button" type="button" onClick={() => execute(() => accountManagerAdminApi.archiveTask(taskId), t('accountManagerAdmin.messages.taskUpdated'))}>{t('accountManagerAdmin.actions.archive')}</button></>}><dl className="admin-detail-list">{Object.entries(resource.data).filter(([key, value]) => key !== 'history' && typeof value !== 'object').map(([key, value]) => <div key={key}><dt>{key.replaceAll(/([A-Z])/g, ' $1')}</dt><dd>{String(value ?? '—')}</dd></div>)}</dl></AdminSection><AdminSection title="Status history"><AdminTable rows={resource.data.history || []} columns={[{ key: 'previousStatus', label: 'Previous' }, { key: 'newStatus', label: 'New' }, { key: 'reason', label: t('accountManagerAdmin.labels.reason') }, { key: 'createdAt', label: 'Date' }]} /></AdminSection></> : null}</AdminResourceState></AdminPage>;
}

export function AccountManagerAdminAssignTaskPage() {
  const { t } = useTranslation(); const navigate = useNavigate(); const action = useAdminAction();
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'assign-team');
  const clients = useAdminResource(() => accountManagerAdminApi.clients({ pageSize: 100 }), 'assign-clients');
  const events = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), 'assign-events');
  const [form, setForm] = useState({ title: '', taskType: 'other', clientId: '', eventId: '', assigneeUserIds: [], priority: 'normal', dueDate: '', instructions: '', estimatedEffort: '' });
  const selectedMembers = adminItems(team.data).filter((member) => form.assigneeUserIds.includes(String(member.id)));
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const toggleAssignee = (memberId) => setForm((current) => ({
    ...current,
    assigneeUserIds: current.assigneeUserIds.includes(String(memberId))
      ? current.assigneeUserIds.filter((id) => id !== String(memberId))
      : [...current.assigneeUserIds, String(memberId)]
  }));
  const submit = async (saveDraft = false) => { const result = await action.run(() => accountManagerAdminApi.createTask({ ...form, saveDraft }), t('accountManagerAdmin.messages.taskCreated')); if (result?.task?.id) navigate(`/account-manager-admin/tasks/${result.task.id}`); };
  return <AdminPage title={t('accountManagerAdmin.pages.assignTask')} description={t('accountManagerAdmin.descriptions.assignTask')}><AdminActionMessage action={action} /><div className="admin-assignment-layout"><form className="portal-panel admin-form" onSubmit={(event) => { event.preventDefault(); submit(false); }}><label className="field"><span>{t('accountManagerAdmin.labels.title')}</span><input required value={form.title} onChange={set('title')} /></label><label className="field"><span>{t('accountManagerAdmin.labels.taskType')}</span><select value={form.taskType} onChange={set('taskType')}>{['client_follow_up', 'create_event_brief', 'upload_photographer_images', 'create_studio_request', 'provide_missing_information', 'review_published_package', 'request_media_update', 'prepare_proposal', 'client_delivery', 'photographer_follow_up', 'internal_coordination', 'other'].map((value) => <option value={value} key={value}>{value.replaceAll('_', ' ')}</option>)}</select></label><fieldset className="field admin-assignee-picker"><legend>{t('accountManagerAdmin.labels.assignee')}</legend>{adminItems(team.data).map((member) => <label className="admin-assignee-picker__option" key={member.id}><input type="checkbox" checked={form.assigneeUserIds.includes(String(member.id))} onChange={() => toggleAssignee(member.id)} /><span>{member.name} · {t(`accountManagerAdmin.workload.${member.state}`)}</span></label>)}{!form.assigneeUserIds.length ? <small className="message--warning">{t('accountManagerAdmin.labels.assigneeRequired', { defaultValue: 'Select at least one assignee.' })}</small> : null}</fieldset><div className="field-grid"><label className="field"><span>{t('accountManagerAdmin.labels.client')}</span><select value={form.clientId} onChange={set('clientId')}><option value="">—</option>{adminItems(clients.data).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label className="field"><span>{t('accountManagerAdmin.labels.event')}</span><select value={form.eventId} onChange={set('eventId')}><option value="">—</option>{adminItems(events.data).map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label></div><div className="field-grid"><label className="field"><span>{t('accountManagerAdmin.labels.priority')}</span><select value={form.priority} onChange={set('priority')}>{['low', 'normal', 'high', 'urgent'].map((value) => <option value={value} key={value}>{value}</option>)}</select></label><label className="field"><span>{t('accountManagerAdmin.labels.deadline')}</span><input required type="date" value={form.dueDate} onChange={set('dueDate')} /></label></div><label className="field"><span>{t('accountManagerAdmin.labels.instructions')}</span><textarea required rows="5" value={form.instructions} onChange={set('instructions')} /></label><label className="field"><span>{t('accountManagerAdmin.labels.estimatedEffort')}</span><input min="0" type="number" value={form.estimatedEffort} onChange={set('estimatedEffort')} /></label><div className="studio-actions"><button className="secondary-button" type="button" onClick={() => submit(true)}>{t('accountManagerAdmin.actions.saveDraft')}</button><button className="primary-button" disabled={action.pending || !form.assigneeUserIds.length} type="submit">{t('accountManagerAdmin.actions.assignNow')}</button></div></form><aside className="portal-panel admin-workload-preview" aria-live="polite">{selectedMembers.length ? selectedMembers.map((member) => <div className="admin-workload-preview__member" key={member.id}><h3>{member.name}</h3><strong>{t(`accountManagerAdmin.workload.${member.state}`)}</strong><progress max="100" value={Math.min(100, member.percent || 0)} /><dl><div><dt>{t('accountManagerAdmin.labels.activeTasks')}</dt><dd>{member.activeTasks}</dd></div><div><dt>{t('accountManagerAdmin.labels.overdueTasks')}</dt><dd>{member.overdueTasks}</dd></div><div><dt>{t('accountManagerAdmin.labels.activeEvents')}</dt><dd>{member.activeEvents}</dd></div></dl>{member.overloaded ? <p className="message--warning" role="alert">{t('accountManagerAdmin.workload.warning')}</p> : null}</div>) : <p>{t('accountManagerAdmin.descriptions.assignTask')}</p>}</aside></div></AdminPage>;
}

export function AccountManagerAdminAssignmentsPage() {
  const { t } = useTranslation(); const action = useAdminAction();
  const assignments = useAdminResource(() => accountManagerAdminApi.assignments({ pageSize: 100 }), 'assignments');
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'assignment-team');
  const clients = useAdminResource(() => accountManagerAdminApi.clients({ pageSize: 100 }), 'assignment-clients');
  const events = useAdminResource(() => accountManagerAdminApi.events({ pageSize: 100 }), 'assignment-events');
  const [kind, setKind] = useState('client'); const [resourceId, setResourceId] = useState(''); const [accountManagerId, setAccountManagerId] = useState(''); const [reason, setReason] = useState('');
  const resources = kind === 'client' ? adminItems(clients.data) : adminItems(events.data);
  const current = resources.find((item) => String(item.id) === String(resourceId));
  const submit = async () => { const reassign = Boolean(current?.accountManagerUserId || current?.primaryAccountManagerId); const result = await action.run(() => kind === 'client' ? accountManagerAdminApi.assignClient(resourceId, { accountManagerId, reason }, reassign) : accountManagerAdminApi.assignEvent(resourceId, { accountManagerId, reason }, reassign), t('accountManagerAdmin.messages.assignmentUpdated')); if (result) { assignments.retry(); clients.retry(); events.retry(); } };
  return <AdminPage title={t('accountManagerAdmin.pages.assignments')} description={t('accountManagerAdmin.descriptions.assignments')}><AdminActionMessage action={action} /><form className="portal-panel admin-inline-form" onSubmit={(event) => { event.preventDefault(); submit(); }}><label className="field"><span>{t('accountManagerAdmin.labels.view')}</span><select value={kind} onChange={(event) => { setKind(event.target.value); setResourceId(''); }}><option value="client">{t('accountManagerAdmin.labels.client')}</option><option value="event">{t('accountManagerAdmin.labels.event')}</option></select></label><label className="field"><span>{kind === 'client' ? t('accountManagerAdmin.labels.client') : t('accountManagerAdmin.labels.event')}</span><select required value={resourceId} onChange={(event) => setResourceId(event.target.value)}><option value="">—</option>{resources.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label><label className="field"><span>{t('accountManagerAdmin.labels.assignee')}</span><select required value={accountManagerId} onChange={(event) => setAccountManagerId(event.target.value)}><option value="">—</option>{adminItems(team.data).map((member) => <option value={member.id} key={member.id}>{member.name} · {t(`accountManagerAdmin.workload.${member.state}`)}</option>)}</select></label><label className="field"><span>{t('accountManagerAdmin.labels.reason')}</span><input required={Boolean(current?.accountManagerUserId)} value={reason} onChange={(event) => setReason(event.target.value)} /></label><button className="primary-button" disabled={action.pending} type="submit">{current?.accountManagerUserId ? t('accountManagerAdmin.actions.reassign') : t('accountManagerAdmin.actions.assign')}</button></form><AdminResourceState resource={assignments} emptyMessage={t('accountManagerAdmin.states.assignmentEmpty')}><AdminTable rows={adminItems(assignments.data)} columns={[{ key: 'status', label: t('accountManagerAdmin.labels.status'), render: (value) => <AdminStatus value={value} /> }, { key: 'clientId', label: t('accountManagerAdmin.labels.client') }, { key: 'eventId', label: t('accountManagerAdmin.labels.event') }, { key: 'accountManagerName', label: t('accountManagerAdmin.labels.assignee') }, { key: 'assignedAt', label: 'Assigned' }, { key: 'reason', label: t('accountManagerAdmin.labels.reason') }]} /></AdminResourceState></AdminPage>;
}
