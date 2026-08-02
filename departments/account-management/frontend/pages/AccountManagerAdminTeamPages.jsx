import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { accountManagerAdminApi, adminItems } from '../services/accountManagerAdminApi.js';
import { AdminActionMessage, AdminPage, AdminResourceState, AdminSection, AdminStatus, AdminTable, useAdminAction, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

function formatRole(value) {
  return String(value || 'account_manager').replaceAll('_', ' ');
}

function getInitials(name) {
  return String(name || 'AM')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'AM';
}

function formatDateTime(value) {
  if (!value) return 'No activity yet';
  return new Date(value).toLocaleString();
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, Number(value || 0)));
}

function buildTeamStats(members) {
  return [
    ['Visible team', members.length, 'Account managers'],
    ['Active tasks', members.reduce((sum, member) => sum + Number(member.activeTasks || 0), 0), 'Open workload'],
    ['Overdue tasks', members.reduce((sum, member) => sum + Number(member.overdueTasks || 0), 0), 'Needs attention'],
    ['Active events', members.reduce((sum, member) => sum + Number(member.activeEvents || 0), 0), 'Owned events']
  ];
}

function TeamStateBadge({ value }) {
  const normalized = String(value || 'available').replaceAll('_', '-');
  return <span className={`studio-chip studio-chip--${normalized}`}>{String(value || 'available').replaceAll('_', ' ')}</span>;
}

function AccountManagerAdminTeamStudioView({ members, onOpenMember, onAssignTask }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ search: '', state: '', focus: '' });
  const [selectedMemberId, setSelectedMemberId] = useState(members[0]?.id || null);
  const rows = useMemo(() => members.filter((member) => {
    const search = filters.search.trim().toLowerCase();
    if (search && ![member.name, member.email, member.role, member.state, member.availability, member.explanation].some((value) => String(value || '').toLowerCase().includes(search))) return false;
    if (filters.state && String(member.state || '').toLowerCase() !== filters.state) return false;
    if (filters.focus === 'overloaded') return Boolean(member.overloaded) || Number(member.percent || 0) >= 100;
    if (filters.focus === 'overdue') return Number(member.overdueTasks || 0) > 0;
    if (filters.focus === 'available') return ['available', 'normal'].includes(String(member.state || member.availability || '').toLowerCase()) && Number(member.percent || 0) < 75;
    if (filters.focus === 'events') return Number(member.activeEvents || 0) > 0;
    return true;
  }), [members, filters]);
  const selectedMember = rows.find((member) => String(member.id) === String(selectedMemberId)) || rows[0] || null;
  const overloadedMembers = members.filter((member) => Boolean(member.overloaded) || Number(member.percent || 0) >= 100);
  const overdueMembers = members.filter((member) => Number(member.overdueTasks || 0) > 0);
  const availableMembers = members.filter((member) => ['available', 'normal'].includes(String(member.state || member.availability || '').toLowerCase()) && Number(member.percent || 0) < 75);
  const eventOwners = members.filter((member) => Number(member.activeEvents || 0) > 0);
  const capacityRows = [...members].sort((left, right) => Number(right.percent || 0) - Number(left.percent || 0)).slice(0, 5);
  const readyMembers = [...availableMembers].sort((left, right) => Number(left.percent || 0) - Number(right.percent || 0)).slice(0, 6);

  useEffect(() => {
    if (!selectedMemberId && rows[0]?.id) setSelectedMemberId(rows[0].id);
    if (selectedMemberId && rows.length && !rows.some((member) => String(member.id) === String(selectedMemberId))) setSelectedMemberId(rows[0].id);
  }, [rows, selectedMemberId]);

  return (
    <div className="studio-workspace studio-workspace--plane account-manager-admin-team-studio" aria-labelledby="account-manager-admin-team-title">
      <section className="studio-command-hero account-manager-admin-team-hero">
        <div>
          <p className="eyebrow">Account Manager Admin</p>
          <h3 id="account-manager-admin-team-title">Team command center</h3>
          <p className="studio-muted">Monitor capacity, overdue load, active ownership, and assignment readiness in the same Studio queue style.</p>
        </div>
        <div className="studio-command-hero__stats">
          {buildTeamStats(members).map(([label, value, helper]) => (
            <article key={label} className="studio-command-stat">
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{label === 'Visible team' ? `${rows.length} filtered` : helper}</small>
            </article>
          ))}
        </div>
      </section>

      <div className="studio-toolbar account-manager-admin-team-toolbar">
        <label><span>{t('accountManagerAdmin.labels.search')}</span><input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} type="search" placeholder="Search member, email, state" /></label>
        <label><span>{t('accountManagerAdmin.labels.status')}</span><select value={filters.state} onChange={(event) => setFilters({ ...filters, state: event.target.value, focus: '' })}><option value="">All states</option>{['available', 'normal', 'high', 'at_capacity'].map((state) => <option value={state} key={state}>{t(`accountManagerAdmin.workload.${state}`, { defaultValue: state.replaceAll('_', ' ') })}</option>)}</select></label>
        <label><span>Focus</span><select value={filters.focus} onChange={(event) => setFilters({ ...filters, focus: event.target.value, state: '' })}><option value="">All focus</option><option value="overloaded">At capacity</option><option value="overdue">Overdue</option><option value="available">Available</option><option value="events">Event owners</option></select></label>
        <label><span>Capacity</span><select value={selectedMemberId || ''} onChange={(event) => setSelectedMemberId(event.target.value)}><option value="">Select member</option>{members.map((member) => <option value={member.id} key={member.id}>{member.name} / {clampPercent(member.percent)}%</option>)}</select></label>
        <label><span>Action</span><button className="primary-button" type="button" onClick={onAssignTask}>{t('accountManagerAdmin.navigation.assignTask')}</button></label>
      </div>

      <div className="studio-plane-layout">
        <aside className="studio-plane-sidebar portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Control room</p>
              <h3>Manager focus</h3>
            </div>
          </div>
          <div className="studio-focus-grid">
            <button type="button" className="studio-focus-card" onClick={() => setFilters((current) => ({ ...current, focus: current.focus === 'overloaded' ? '' : 'overloaded', state: '' }))}><span>At Capacity</span><strong>{overloadedMembers.length}</strong></button>
            <button type="button" className="studio-focus-card" onClick={() => setFilters((current) => ({ ...current, focus: current.focus === 'overdue' ? '' : 'overdue', state: '' }))}><span>Overdue</span><strong>{overdueMembers.length}</strong></button>
            <button type="button" className="studio-focus-card" onClick={() => setFilters((current) => ({ ...current, focus: current.focus === 'available' ? '' : 'available', state: '' }))}><span>Available</span><strong>{availableMembers.length}</strong></button>
            <button type="button" className="studio-focus-card" onClick={() => setFilters((current) => ({ ...current, focus: current.focus === 'events' ? '' : 'events', state: '' }))}><span>Event Owners</span><strong>{eventOwners.length}</strong></button>
          </div>
          <div className="studio-plane-sidebar__groups">
            <div className="studio-plane-group">
              <strong>Views</strong>
              <button type="button" className={`studio-plane-group__item ${!filters.state && !filters.focus ? 'studio-plane-group__item--active' : ''}`} onClick={() => setFilters((current) => ({ ...current, state: '', focus: '' }))}>All team members</button>
              {['available', 'normal', 'high', 'at_capacity'].map((state) => (
                <button key={state} type="button" className={`studio-plane-group__item ${filters.state === state ? 'studio-plane-group__item--active' : ''}`} onClick={() => setFilters((current) => ({ ...current, state, focus: '' }))}>
                  {t(`accountManagerAdmin.workload.${state}`, { defaultValue: state.replaceAll('_', ' ') })}
                </button>
              ))}
            </div>
            <div className="studio-plane-group">
              <strong>Capacity</strong>
              <div className="studio-capacity-list">
                {capacityRows.map((member) => (
                  <button key={member.id} type="button" className={`studio-capacity-item ${String(selectedMember?.id) === String(member.id) ? 'studio-capacity-item--active' : ''}`} onClick={() => setSelectedMemberId(member.id)}>
                    <span className="avatar studio-capacity-item__avatar">{member.initials || getInitials(member.name)}</span>
                    <span><strong>{member.name}</strong><small>{clampPercent(member.percent)}% capacity</small></span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </aside>

        <section className="studio-plane-main portal-panel">
          <div className="studio-drawer__header">
            <div>
              <p className="eyebrow">Team queue</p>
              <h3>{filters.focus ? filters.focus.replaceAll('_', ' ') : filters.state ? t(`accountManagerAdmin.workload.${filters.state}`, { defaultValue: filters.state.replaceAll('_', ' ') }) : 'All Account Managers'}</h3>
            </div>
            <div className="studio-queue-health"><span>{rows.length} visible</span><span>{overdueMembers.length} overdue</span><span>{overloadedMembers.length} at capacity</span></div>
          </div>
          <div className="studio-plane-list account-manager-admin-team-list">
            <div className="studio-plane-list__header"><span>ID</span><span>Member</span><span>State</span><span>Load</span><span>Ownership</span><span /></div>
            {rows.length ? rows.map((member) => {
              const selected = String(member.id) === String(selectedMember?.id);
              return (
                <article
                  key={member.id}
                  className={`studio-plane-row ${selected ? 'studio-plane-row--active' : ''} ${member.overloaded ? 'account-manager-admin-team-row--overloaded' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedMemberId(member.id)}
                  onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setSelectedMemberId(member.id); } }}
                >
                  <span className="studio-plane-row__id">{member.initials || getInitials(member.name)}</span>
                  <div className="studio-plane-row__title">
                    <strong>{member.name}</strong>
                    <small>{member.email || 'No email'} / {formatRole(member.role)}</small>
                    <div className="studio-plane-row__signals">
                      <span className="studio-plane-row__meta-tag">{member.activeTasks || 0} active tasks</span>
                      <span className="studio-plane-row__meta-tag">{member.overdueTasks || 0} overdue</span>
                      {member.overloaded ? <span className="status-pill status-pill--urgent">At capacity</span> : null}
                    </div>
                    <div className="studio-progress-bar studio-progress-bar--row"><span style={{ width: `${clampPercent(member.percent)}%` }} /></div>
                  </div>
                  <TeamStateBadge value={member.state || member.availability || 'available'} />
                  <span>{clampPercent(member.percent)}%</span>
                  <span>{member.activeClients || 0} clients / {member.activeEvents || 0} events</span>
                  <div className="studio-row-actions">
                    <button type="button" onClick={(event) => { event.stopPropagation(); onOpenMember(member); }}>{t('accountManagerAdmin.actions.view')}</button>
                    <button type="button" onClick={(event) => { event.stopPropagation(); onAssignTask(); }}>Assign</button>
                    <button type="button" onClick={(event) => { event.stopPropagation(); setFilters((current) => ({ ...current, focus: 'overdue', state: '' })); }}>Focus</button>
                  </div>
                </article>
              );
            }) : <p className="studio-muted">{t('accountManagerAdmin.states.noTeam', { defaultValue: 'No team members found.' })}</p>}
          </div>
        </section>

        <aside className="studio-plane-detail">
          {selectedMember ? (
            <section className="portal-panel studio-plane-properties">
              <div className="studio-drawer__header"><div><p className="eyebrow">Member properties</p><h3>{selectedMember.name}</h3></div></div>
              <div className="account-manager-admin-team-owner">
                <span className="avatar studio-capacity-item__avatar">{selectedMember.initials || getInitials(selectedMember.name)}</span>
                <div><strong>{selectedMember.email || 'No email'}</strong><small>{selectedMember.availability || 'available'}</small></div>
              </div>
              <div className="studio-plane-properties__grid">
                <div><span>State</span><strong>{t(`accountManagerAdmin.workload.${selectedMember.state}`, { defaultValue: selectedMember.state })}</strong></div>
                <div><span>Capacity</span><strong>{selectedMember.capacity || 100}</strong></div>
                <div><span>Workload</span><strong>{clampPercent(selectedMember.percent)}%</strong></div>
                <div><span>Score</span><strong>{selectedMember.score || 0}</strong></div>
                <div><span>Active Tasks</span><strong>{selectedMember.activeTasks || 0}</strong></div>
                <div><span>Overdue</span><strong>{selectedMember.overdueTasks || 0}</strong></div>
                <div><span>Clients</span><strong>{selectedMember.activeClients || 0}</strong></div>
                <div><span>Events</span><strong>{selectedMember.activeEvents || 0}</strong></div>
                <div><span>Requests</span><strong>{selectedMember.studioRequests || 0}</strong></div>
                <div><span>Reviews</span><strong>{selectedMember.packageReviews || 0}</strong></div>
              </div>
              <div className="studio-progress-bar studio-progress-bar--detail"><span style={{ width: `${clampPercent(selectedMember.percent)}%` }} /></div>
              <div className="studio-plane-properties__copy">
                <p><strong>Capacity formula:</strong> {selectedMember.explanation || 'No workload formula available.'}</p>
                <p><strong>Latest activity:</strong> {formatDateTime(selectedMember.lastActivityAt)}</p>
              </div>
              <div className="studio-actions">
                <button className="secondary-button" type="button" onClick={() => onOpenMember(selectedMember)}>{t('accountManagerAdmin.actions.view')}</button>
                <button className="primary-button" type="button" onClick={onAssignTask}>{t('accountManagerAdmin.navigation.assignTask')}</button>
              </div>
            </section>
          ) : <section className="portal-panel"><p className="eyebrow">Member detail</p><h3>Select a member</h3><p className="studio-muted">Choose a row to inspect workload, capacity, ownership, and activity.</p></section>}
        </aside>
      </div>

      <section className="portal-panel studio-done-tasks account-manager-admin-team-ready">
        <div className="studio-drawer__header">
          <div>
            <p className="eyebrow">Ready capacity</p>
            <h3>Available Account Managers</h3>
            <p className="studio-muted">This mirrors the completed-work band on Studio Admin tasks, but shows people who can receive work now.</p>
          </div>
          <button type="button" className="text-button" onClick={() => setFilters((current) => ({ ...current, focus: 'available', state: '' }))}>{readyMembers.length} ready</button>
        </div>
        <div className="studio-done-tasks__list">
          {readyMembers.length ? readyMembers.map((member) => (
            <button key={member.id} type="button" className="studio-done-task" onClick={() => setSelectedMemberId(member.id)}>
              <span className="studio-done-task__check">{member.initials || getInitials(member.name)}</span>
              <span><strong>{member.name}</strong><small>{clampPercent(member.percent)}% workload / {member.activeTasks || 0} active tasks</small></span>
              <span>{member.activeClients || 0} clients</span>
            </button>
          )) : <p className="studio-muted">No available Account Managers match the current capacity rules.</p>}
        </div>
      </section>
    </div>
  );
}

const taskColumns = (t) => [
  { key: 'taskNumber', label: '#' }, { key: 'title', label: t('accountManagerAdmin.labels.title') }, { key: 'assigneeName', label: t('accountManagerAdmin.labels.assignee') }, { key: 'priority', label: t('accountManagerAdmin.labels.priority'), render: (value) => <AdminStatus value={value} /> }, { key: 'status', label: t('accountManagerAdmin.labels.status'), render: (value) => <AdminStatus value={value} /> }, { key: 'dueDate', label: t('accountManagerAdmin.labels.deadline') }, { key: 'progress', label: t('accountManagerAdmin.labels.progress'), render: (value) => `${value || 0}%` },
];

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

function taskMatchesFilters(task, filters) {
  const search = filters.search.trim().toLowerCase();
  if (search && ![task.title, task.taskNumber, task.assigneeName, task.instructions, task.clientId, task.eventId].some((value) => String(value || '').toLowerCase().includes(search))) return false;
  if (filters.status === 'overdue') return activeTask(task) && isPastDue(task.dueDate);
  if (filters.status === 'high') return ['high', 'urgent'].includes(String(task.priority || '').toLowerCase());
  if (filters.status && filters.status !== 'all' && String(task.status || '').toLowerCase() !== filters.status) return false;
  if (filters.assignee && !(task.assigneeUserIds || [task.assigneeUserId]).some((id) => String(id || '') === String(filters.assignee))) return false;
  if (filters.priority && String(task.priority || '').toLowerCase() !== filters.priority) return false;
  return true;
}

function AccountManagerAdminTaskStudioView({ tasks, team, initialView, onViewChange, onOpenTask, onCreateTask }) {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ search: '', status: initialView || 'active', assignee: '', priority: '' });
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const rows = useMemo(() => tasks.filter((task) => taskMatchesFilters(task, filters)), [tasks, filters]);
  const visibleActive = rows.filter(activeTask);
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

  const summaryCards = [
    ['Visible Work', rows.length, 'Filtered task load'],
    ['Active Open', visibleActive.length, 'Needs movement'],
    ['Overdue', overdue.length, 'Past deadline'],
    ['High Priority', highPriority.length, 'High or urgent']
  ];

  return (
    <div className="studio-workspace studio-workspace--plane account-manager-admin-task-studio">
      <section className="studio-command-hero account-manager-admin-task-hero">
        <div>
          <p className="eyebrow">Account Manager Admin</p>
          <h3>Department task command center</h3>
          <p className="studio-muted">Review workload, priority, ownership, and deadlines from one Studio-style queue.</p>
        </div>
        <div className="studio-command-hero__stats">
          {summaryCards.map(([label, value, helper]) => (
            <article key={label} className="studio-command-stat">
              <span>{label}</span>
              <strong>{value}</strong>
              <small>{helper}</small>
            </article>
          ))}
        </div>
      </section>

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
  const [view, setView] = useState('active');
  const resource = useAdminResource(() => accountManagerAdminApi.tasks({ view, pageSize: 100 }), view);
  const team = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'tasks-team');
  const tasks = adminItems(resource.data);
  const members = adminItems(team.data);
  return <AdminPage title={t('accountManagerAdmin.pages.tasks')} description={t('accountManagerAdmin.descriptions.tasks')} actions={<button className="primary-button" type="button" onClick={() => navigate('/account-manager-admin/tasks/assign')}>{t('accountManagerAdmin.actions.create')}</button>}><AdminResourceState resource={resource} emptyMessage={t('accountManagerAdmin.states.taskEmpty')}><AccountManagerAdminTaskStudioView tasks={tasks} team={members} initialView={view} onViewChange={setView} onOpenTask={(row) => navigate(`/account-manager-admin/tasks/${row.id}`)} onCreateTask={() => navigate('/account-manager-admin/tasks/assign')} /></AdminResourceState></AdminPage>;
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

export function AccountManagerAdminTeamPage({ userId }) {
  const { t } = useTranslation(); const navigate = useNavigate();
  const resource = useAdminResource(() => userId ? accountManagerAdminApi.teamMember(userId) : accountManagerAdminApi.team({ pageSize: 100 }), userId || 'team');
  if (userId) {
    const member = resource.data;
    return <AdminPage title={member?.name || t('accountManagerAdmin.pages.member')} description={t('accountManagerAdmin.descriptions.team')} actions={<button className="secondary-button" type="button" onClick={() => navigate('/account-manager-admin/team')}>{t('accountManagerAdmin.pages.team')}</button>}><AdminResourceState resource={resource}>{member ? <><AccountManagerAdminTeamStudioView members={[member]} onOpenMember={() => {}} onAssignTask={() => navigate('/account-manager-admin/tasks/assign')} /><AdminSection title={t('accountManagerAdmin.pages.tasks')}><AdminTable rows={member.tasks || []} columns={taskColumns(t)} onOpen={(row) => navigate(`/account-manager-admin/tasks/${row.id}`)} /></AdminSection></> : null}</AdminResourceState></AdminPage>;
  }
  const members = adminItems(resource.data);
  return <AdminPage title={t('accountManagerAdmin.pages.team')} description={t('accountManagerAdmin.descriptions.team')}><AdminResourceState resource={resource}><AccountManagerAdminTeamStudioView members={members} onOpenMember={(member) => navigate(`/account-manager-admin/team/${member.id}`)} onAssignTask={() => navigate('/account-manager-admin/tasks/assign')} /></AdminResourceState></AdminPage>;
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
