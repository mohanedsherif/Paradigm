import { useState } from 'react';
import { X } from 'lucide-react';
import { humanize } from './AccountManagerAdminUi.jsx';

const TABS = ['overview', 'assignments', 'performance', 'activity', 'availability'];
const TAB_LABELS = { overview: 'Overview', assignments: 'Assignments', performance: 'Performance', activity: 'Activity', availability: 'Availability' };

function initials(name = '') {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AM';
}

function formatPercent(value) {
  return value === null || value === undefined ? 'Insufficient data' : `${value}%`;
}

function formatMinutes(value) {
  if (value === null || value === undefined) return 'Insufficient data';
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

function OverviewTab({ member, navigate }) {
  const rows = [
    ['Email', member.email || '—'],
    ['Role', humanize(member.role)],
    ['Department', 'Account Management'],
    ['Availability', humanize(member.availability)],
    ['Capacity', member.capacityConfigured ? `${member.percent}% (${member.committedHours}h / ${member.availableHours}h)` : 'Not configured'],
    ['Performance Score', member.performance?.performanceScore === null || member.performance?.performanceScore === undefined ? 'Insufficient data' : member.performance.performanceScore],
    ['Active Tasks', member.activeTasks ?? 0],
    ['Overdue Tasks', member.overdueTasks ?? 0],
    ['Clients', member.activeClients ?? 0],
    ['Events', member.activeEvents ?? 0],
    ['Studio Requests', member.studioRequests ?? 0],
    ['Pending Reviews', member.packageReviews ?? 0],
    ['Upcoming Deadlines (7d)', member.performance?.dueThisWeekCount ?? 0],
    ['Latest Activity', member.activity?.[0] ? `${member.activity[0].actorName} ${humanize(member.activity[0].action)} — ${formatDateTime(member.activity[0].createdAt)}` : 'No recent activity.'],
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

function AssignmentsTab({ member, navigate }) {
  return (
    <div>
      <AssignmentSection
        title="Active Tasks" items={member.tasks || []} empty="No active tasks." navigate={navigate}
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
        title="Studio Requests" items={member.studioRequestItems || []} empty="No studio requests." navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/studio-requests/${item.id}`)}>{item.title || item.requestNumber || `Request ${item.id}`}</button>
            <span>{humanize(item.status)}</span>
            <span>{formatDate(item.deadline)}</span>
          </li>
        )}
      />
      <AssignmentSection
        title="Clients" items={member.clients || []} empty="No owned clients." navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/clients/${item.id}`)}>{item.name}</button>
            <span>{humanize(item.status)}</span>
            <span>{item.activeEvents} active events</span>
          </li>
        )}
      />
      <AssignmentSection
        title="Events" items={member.events || []} empty="No owned events." navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/events/${item.id}`)}>{item.name}</button>
            <span>{humanize(item.status)}</span>
            <span>{formatDate(item.startDate)}</span>
          </li>
        )}
      />
      <AssignmentSection
        title="Photographer Tasks" items={member.photographerTaskItems || []} empty="No photographer tasks." navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/photographer-tasks/${item.id}`)}>{item.title || item.taskNumber || `Task ${item.id}`}</button>
            <span>{humanize(item.status)}</span>
          </li>
        )}
      />
      <AssignmentSection
        title="Proposals" items={member.proposalItems || []} empty="No proposals or studies." navigate={navigate}
        renderRow={(item) => (
          <li key={item.id} className="team-drawer-list__row">
            <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/proposals/${item.id}`)}>{item.title || item.name || `Proposal ${item.id}`}</button>
            <span>{humanize(item.status)}</span>
          </li>
        )}
      />
    </div>
  );
}

function PerformanceTab({ member }) {
  const performance = member.performance;
  if (!performance) return <p className="admin-panel-empty">No performance data is available yet.</p>;
  const rows = [
    ['Completed', performance.completed],
    ['Completion Rate', formatPercent(performance.completionRate)],
    ['On-Time Completion', formatPercent(performance.onTimeRate)],
    ['First-Pass Approval', formatPercent(performance.firstPassApprovalRate)],
    ['Average Response Time', `${formatMinutes(performance.averageResponseTimeMinutes)}${performance.averageResponseTimeMinutes !== null ? ' (elapsed)' : ''}`],
    ['Overdue', performance.overdue],
  ];
  return (
    <div>
      <div className="team-drawer-grid">
        {rows.map(([label, value]) => <div key={label} className="team-drawer-grid__item"><span>{label}</span><strong>{value}</strong></div>)}
      </div>
      <p className="team-drawer-formula">Performance Score: {performance.performanceScore === null ? 'Insufficient data' : performance.performanceScore} — weighted from Completion (40%), On-Time (30%), First-Pass Approval (20%), Response Time (10%); a component below the minimum sample is excluded and the remaining weights are rebalanced.</p>
    </div>
  );
}

function ActivityTab({ member }) {
  const activity = member.activity || [];
  if (!activity.length) return <p className="admin-panel-empty">No recent activity.</p>;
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

function AvailabilityTab({ member, navigate }) {
  return (
    <div>
      <div className="team-drawer-grid">
        <div className="team-drawer-grid__item"><span>Current Status</span><strong>{humanize(member.availability)}</strong></div>
        <div className="team-drawer-grid__item"><span>Available Capacity</span><strong>{member.capacityConfigured ? `${Math.max(0, 100 - member.percent)}%` : 'Not configured'}</strong></div>
      </div>
      <p className="admin-panel-empty admin-panel-empty--compact">There is no working-schedule, holiday, or leave-calendar system in this application yet — availability reflects the status field above only, not a real leave calendar.</p>
      <button type="button" className="text-button" onClick={() => navigate('/account-manager-admin/calendar')}>View team calendar →</button>
    </div>
  );
}

export function TeamMemberDrawer({ member, loading, error, onClose, onRetry, onAssignTask, onRebalance, navigate }) {
  const [tab, setTab] = useState('overview');
  return (
    <div className="admin-drawer-backdrop" role="presentation" onClick={onClose}>
      <aside className="admin-management-drawer team-member-drawer" role="dialog" aria-modal="true" aria-label={member?.name || 'Employee detail'} onClick={(event) => event.stopPropagation()}>
        <header>
          <div className="team-member-drawer__identity">
            <span className="admin-person-dot">{member?.initials || initials(member?.name)}</span>
            <div><p className="eyebrow">Account Manager</p><h3>{member?.name || 'Loading…'}</h3></div>
          </div>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}><X size={18} strokeWidth={2} aria-hidden="true" /></button>
        </header>
        <div className="team-member-drawer__content">
          {loading ? <p className="studio-muted team-member-drawer__pad">Loading…</p> : null}
          {error ? (
            <div className="team-member-drawer__pad">
              <p className="message--warning" role="status">{error}</p>
              <button type="button" className="secondary-button" onClick={onRetry}>Retry</button>
            </div>
          ) : null}
          {!loading && !error && member ? (
            <>
              <div className="team-member-drawer__actions">
                <button type="button" className="primary-button" onClick={() => onAssignTask(member)}>Assign Task</button>
                <button type="button" className="secondary-button" onClick={() => onRebalance(member)}>Rebalance Workload</button>
              </div>
              <nav className="admin-view-tabs team-member-drawer__tabs" role="tablist">
                {TABS.map((key) => (
                  <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{TAB_LABELS[key]}</button>
                ))}
              </nav>
              <div className="team-member-drawer__body" role="tabpanel">
                {tab === 'overview' ? <OverviewTab member={member} navigate={navigate} /> : null}
                {tab === 'assignments' ? <AssignmentsTab member={member} navigate={navigate} /> : null}
                {tab === 'performance' ? <PerformanceTab member={member} /> : null}
                {tab === 'activity' ? <ActivityTab member={member} /> : null}
                {tab === 'availability' ? <AvailabilityTab member={member} navigate={navigate} /> : null}
              </div>
            </>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
