import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import { humanize } from './AccountManagerAdminUi.jsx';

const TABS = ['overview', 'assignments', 'performance', 'activity', 'availability'];

function initials(name = '') {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AM';
}

function formatPercent(value, t) {
  return value === null || value === undefined ? t('accountManagerAdmin.teamMemberDrawer.insufficientData') : `${value}%`;
}

function formatMinutes(value, t) {
  if (value === null || value === undefined) return t('accountManagerAdmin.teamMemberDrawer.insufficientData');
  if (value < 60) return `${value}m`;
  const hours = Math.floor(value / 60);
  const minutes = value % 60;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function OverviewTab({ member, navigate, t }) {
  const insufficient = t('accountManagerAdmin.teamMemberDrawer.insufficientData');
  const notConfigured = t('accountManagerAdmin.assignTask.notConfigured');
  const rows = [
    [t('accountManagerAdmin.teamMemberDrawer.email'), member.email || '—'],
    [t('accountManagerAdmin.teamMemberDrawer.role'), humanize(member.role)],
    [t('accountManagerAdmin.teamMemberDrawer.department'), t('accountManagerAdmin.teamMemberDrawer.accountManagement')],
    [t('accountManagerAdmin.labels.availability'), humanize(member.availability)],
    [t('accountManagerAdmin.labels.capacity'), member.capacityConfigured ? t('accountManagerAdmin.teamMemberDrawer.capacityValue', { percent: member.percent, committed: member.committedHours, available: member.availableHours }) : notConfigured],
    [t('accountManagerAdmin.teamMemberDrawer.performanceScore'), member.performance?.performanceScore === null || member.performance?.performanceScore === undefined ? insufficient : member.performance.performanceScore],
    [t('accountManagerAdmin.labels.activeTasks'), member.activeTasks ?? 0],
    [t('accountManagerAdmin.labels.overdueTasks'), member.overdueTasks ?? 0],
    [t('accountManagerAdmin.teamMemberDrawer.clients'), member.activeClients ?? 0],
    [t('accountManagerAdmin.teamMemberDrawer.events'), member.activeEvents ?? 0],
    [t('accountManagerAdmin.navigation.studioRequests'), member.studioRequests ?? 0],
    [t('accountManagerAdmin.teamMemberDrawer.pendingReviews'), member.packageReviews ?? 0],
    [t('accountManagerAdmin.teamMemberDrawer.upcomingDeadlines'), member.performance?.dueThisWeekCount ?? 0],
    [t('accountManagerAdmin.teamMemberDrawer.latestActivity'), member.activity?.[0] ? t('accountManagerAdmin.teamMemberDrawer.latestActivityValue', { name: member.activity[0].actorName, action: humanize(member.activity[0].action), time: formatDateTime(member.activity[0].createdAt) }) : t('accountManagerAdmin.teamMemberDrawer.noRecentActivity')],
  ];
  return (
    <div className="team-drawer-grid">
      {rows.map(([label, value]) => (
        <div key={label} className="team-drawer-grid__item"><span>{label}</span><strong>{value}</strong></div>
      ))}
      <p className="team-drawer-formula">{member.explanation}</p>
    </div>
  );
}

function AssignmentSection({ title, items, empty, renderRow, navigate }) {
  return (
    <section className="team-drawer-section">
      <h4>{title} <span className="team-drawer-section__count">{items.length}</span></h4>
      {!items.length ? <p className="admin-panel-empty admin-panel-empty--compact">{empty}</p> : (
        <ul className="team-drawer-list">{items.map((item) => renderRow(item))}</ul>
      )}
    </section>
  );
}

function AssignmentsTab({ member, navigate, t }) {
  return (
    <div>
      <AssignmentSection
        title={t('accountManagerAdmin.teamMemberDrawer.activeTasksTitle')} items={member.tasks || []} empty={t('accountManagerAdmin.teamMemberDrawer.noActiveTasks')} navigate={navigate}
        renderRow={(task) => (
          <li key={task.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/tasks/${task.id}`)}>{task.title}</button>
            <span>{humanize(task.status)}</span>
            <span className={`admin-priority-pill admin-priority-pill--${task.priority}`}>{humanize(task.priority)}</span>
            <span>{task.progress ?? 0}%</span>
            <span>{formatDate(task.dueDate)}</span>
          </li>
        )}
      />
      <AssignmentSection
        title={t('accountManagerAdmin.navigation.studioRequests')} items={member.studioRequestItems || []} empty={t('accountManagerAdmin.teamMemberDrawer.noStudioRequests')} navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/studio-requests/${item.id}`)}>{item.title || item.requestNumber || t('accountManagerAdmin.teamMemberDrawer.requestFallback', { id: item.id })}</button>
            <span>{humanize(item.status)}</span>
            <span>{formatDate(item.deadline)}</span>
          </li>
        )}
      />
      <AssignmentSection
        title={t('accountManagerAdmin.teamMemberDrawer.clients')} items={member.clients || []} empty={t('accountManagerAdmin.teamMemberDrawer.noOwnedClients')} navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/clients/${item.id}`)}>{item.name}</button>
            <span>{humanize(item.status)}</span>
            <span>{t('accountManagerAdmin.teamMemberDrawer.activeEventsCount', { count: item.activeEvents })}</span>
          </li>
        )}
      />
      <AssignmentSection
        title={t('accountManagerAdmin.teamMemberDrawer.events')} items={member.events || []} empty={t('accountManagerAdmin.teamMemberDrawer.noOwnedEvents')} navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/events/${item.id}`)}>{item.name}</button>
            <span>{humanize(item.status)}</span>
            <span>{formatDate(item.startDate)}</span>
          </li>
        )}
      />
      <AssignmentSection
        title={t('accountManagerAdmin.navigation.photographerTasks')} items={member.photographerTaskItems || []} empty={t('accountManagerAdmin.teamMemberDrawer.noPhotographerTasks')} navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/photographer-tasks/${item.id}`)}>{item.title || item.taskNumber || t('accountManagerAdmin.teamMemberDrawer.taskFallback', { id: item.id })}</button>
            <span>{humanize(item.status)}</span>
          </li>
        )}
      />
      <AssignmentSection
        title={t('accountManagerAdmin.navigation.proposals')} items={member.proposalItems || []} empty={t('accountManagerAdmin.teamMemberDrawer.noProposals')} navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/proposals/${item.id}`)}>{item.title || item.name || t('accountManagerAdmin.teamMemberDrawer.proposalFallback', { id: item.id })}</button>
            <span>{humanize(item.status)}</span>
          </li>
        )}
      />
    </div>
  );
}

function PerformanceTab({ member, t }) {
  const performance = member.performance;
  if (!performance) return <p className="admin-panel-empty">{t('accountManagerAdmin.teamMemberDrawer.noPerformanceData')}</p>;
  const rows = [
    [t('accountManagerAdmin.teamMemberDrawer.completed'), performance.completed],
    [t('accountManagerAdmin.teamMemberDrawer.completionRate'), formatPercent(performance.completionRate, t)],
    [t('accountManagerAdmin.teamMemberDrawer.onTimeCompletion'), formatPercent(performance.onTimeRate, t)],
    [t('accountManagerAdmin.teamMemberDrawer.firstPassApproval'), formatPercent(performance.firstPassApprovalRate, t)],
    [t('accountManagerAdmin.teamMemberDrawer.averageResponseTime'), `${formatMinutes(performance.averageResponseTimeMinutes, t)}${performance.averageResponseTimeMinutes !== null ? ` ${t('accountManagerAdmin.teamMemberDrawer.elapsed')}` : ''}`],
    [t('accountManagerAdmin.teamMemberDrawer.overdue'), performance.overdue],
  ];
  return (
    <div>
      <div className="team-drawer-grid">
        {rows.map(([label, value]) => <div key={label} className="team-drawer-grid__item"><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      <p className="team-drawer-formula">{t('accountManagerAdmin.teamMemberDrawer.performanceScoreExplanation', { score: performance.performanceScore === null ? t('accountManagerAdmin.teamMemberDrawer.insufficientData') : performance.performanceScore })}</p>
    </div>
  );
}

function ActivityTab({ member, t }) {
  const activity = member.activity || [];
  if (!activity.length) return <p className="admin-panel-empty">{t('accountManagerAdmin.teamMemberDrawer.noRecentActivity')}</p>;
  return (
    <ul className="team-drawer-activity">
      {activity.map((entry) => (
        <li key={entry.id}>
          <div><strong>{entry.actorName}</strong> {humanize(entry.action)}{entry.detail ? <span> — {entry.detail}</span> : null}</div>
          <time>{formatDateTime(entry.createdAt)}</time>
        </li>
      ))}
    </ul>
  );
}

function AvailabilityTab({ member, navigate, t }) {
  return (
    <div>
      <div className="team-drawer-grid">
        <div className="team-drawer-grid__item"><span>{t('accountManagerAdmin.teamMemberDrawer.currentStatus')}</span><strong>{humanize(member.availability)}</strong></div>
        <div className="team-drawer-grid__item"><span>{t('accountManagerAdmin.teamMemberDrawer.availableCapacity')}</span><strong>{member.capacityConfigured ? `${Math.max(0, 100 - member.percent)}%` : t('accountManagerAdmin.assignTask.notConfigured')}</strong></div>
      </div>
      <p className="admin-panel-empty admin-panel-empty--compact">{t('accountManagerAdmin.teamMemberDrawer.noLeaveCalendarNotice')}</p>
      <button type="button" className="text-button" onClick={() => navigate('/account-manager-admin/calendar')}>{t('accountManagerAdmin.teamMemberDrawer.viewTeamCalendar')}</button>
    </div>
  );
}

export function TeamMemberDrawer({ member, loading, error, onClose, onRetry, onAssignTask, onRebalance, navigate }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState('overview');
  const TAB_LABELS = {
    overview: t('accountManagerAdmin.teamMemberDrawer.tabOverview'),
    assignments: t('accountManagerAdmin.teamMemberDrawer.tabAssignments'),
    performance: t('accountManagerAdmin.teamMemberDrawer.tabPerformance'),
    activity: t('accountManagerAdmin.teamMemberDrawer.tabActivity'),
    availability: t('accountManagerAdmin.teamMemberDrawer.tabAvailability'),
  };
  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="admin-management-drawer team-member-drawer" role="dialog" aria-modal="true" aria-label={member?.name || t('accountManagerAdmin.teamMemberDrawer.employeeDetail')} onClick={(event) => event.stopPropagation()}>
        <header>
          <div className="team-member-drawer__identity">
            <span className="admin-person-dot">{member?.initials || initials(member?.name)}</span>
            <div><p className="eyebrow">{t('accountManagerAdmin.teamMemberDrawer.accountManagerEyebrow')}</p><h3>{member?.name || t('accountManagerAdmin.teamMemberDrawer.loading')}</h3></div>
          </div>
          <button type="button" className="icon-button" aria-label={t('accountManagerAdmin.eventForm.close')} onClick={onClose}><X size={18} strokeWidth={2} aria-hidden="true" /></button>
        </header>
        <div className="team-member-drawer__content">
          {loading ? <p className="studio-muted team-member-drawer__pad">{t('accountManagerAdmin.teamMemberDrawer.loading')}</p> : null}
          {error ? (
            <div className="team-member-drawer__pad">
              <p className="message--warning" role="status">{error}</p>
              <button type="button" className="secondary-button" onClick={onRetry}>{t('accountManagerAdmin.actions.retry')}</button>
            </div>
          ) : null}
          {!loading && !error && member ? (
            <>
              <div className="team-member-drawer__actions">
                <button type="button" className="primary-button" onClick={() => onAssignTask(member)}>{t('accountManagerAdmin.assignTask.title')}</button>
                <button type="button" className="secondary-button" onClick={() => onRebalance(member)}>{t('accountManagerAdmin.rebalanceWorkload.title')}</button>
              </div>
              <nav className="admin-view-tabs team-member-drawer__tabs" role="tablist">
                {TABS.map((key) => (
                  <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{TAB_LABELS[key]}</button>
                ))}
              </nav>
              <div className="team-member-drawer__body" role="tabpanel">
                {tab === 'overview' ? <OverviewTab member={member} navigate={navigate} t={t} /> : null}
                {tab === 'assignments' ? <AssignmentsTab member={member} navigate={navigate} t={t} /> : null}
                {tab === 'performance' ? <PerformanceTab member={member} t={t} /> : null}
                {tab === 'activity' ? <ActivityTab member={member} t={t} /> : null}
                {tab === 'availability' ? <AvailabilityTab member={member} navigate={navigate} t={t} /> : null}
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
