import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import {
  Award, CheckCircle2, Clock, Download, Info, LifeBuoy, ListChecks, RefreshCw, Star, Timer, UserPlus, Users, X,
} from 'lucide-react';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { AdminResourceState, AdminStatus, humanize, useAdminResource } from '../components/AccountManagerAdminUi.jsx';
import { TeamMemberDrawer } from '../components/TeamMemberDrawer.jsx';
import { AssignTaskModal } from '../components/AssignTaskModal.jsx';
import { RebalanceWorkloadModal } from '../components/RebalanceWorkloadModal.jsx';

const OPERATIONS_BOARD_COLUMNS = [
  { key: 'open', title: 'Open', status: 'open', statuses: ['draft', 'open'] },
  { key: 'assigned', title: 'Assigned', status: 'assigned', statuses: ['assigned'] },
  { key: 'in_progress', title: 'In Progress', status: 'in_progress', statuses: ['in_progress', 'waiting_for_client', 'waiting_for_photographer', 'waiting_for_studio'] },
  { key: 'review', title: 'Review', status: 'waiting_for_review', statuses: ['waiting_for_review', 'changes_requested'] },
  { key: 'blocked', title: 'Blocked', status: 'blocked', statuses: ['blocked', 'overdue'] },
  { key: 'done', title: 'Done', status: 'completed', statuses: ['completed', 'approved', 'delivered'] },
];

function taskLane(task = {}) {
  const status = String(task.status || 'open');
  return OPERATIONS_BOARD_COLUMNS.find((column) => column.statuses.includes(status))?.key || 'open';
}

function boardFromTasks(tasks = []) {
  const board = Object.fromEntries(OPERATIONS_BOARD_COLUMNS.map((column) => [column.key, []]));
  tasks.forEach((task) => {
    board[taskLane(task)].push(task);
  });
  return board;
}

function formatShortDate(value, language) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', year: 'numeric' }).format(date);
}

const RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
];

const SORT_OPTIONS = [
  { value: 'performanceScore', label: 'Performance Score' },
  { value: 'completionRate', label: 'Completion Rate' },
  { value: 'onTimeRate', label: 'On-Time Rate' },
  { value: 'firstPassApprovalRate', label: 'First-Pass Approval' },
  { value: 'averageResponseTimeMinutes', label: 'Avg. Response Time' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'activeWorkload', label: 'Active Workload' },
  { value: 'name', label: 'Employee Name' },
];

const WORKLOAD_STATUS_LABEL = {
  available: 'Available',
  balanced: 'Balanced',
  high_load: 'High Load',
  over_capacity: 'Over Capacity',
  on_leave: 'On Leave',
  capacity_not_configured: 'Capacity not configured',
};

const WORKLOAD_STATUS_TONE = {
  available: 'available',
  balanced: 'normal',
  high_load: 'high',
  over_capacity: 'at_capacity',
  on_leave: 'on_leave',
  capacity_not_configured: 'unranked',
};

const AVAILABILITY_LABEL = {
  available: 'Available',
  normal: 'Normal workload',
  busy: 'Busy',
  high: 'High workload',
  limited: 'Limited availability',
  at_capacity: 'At capacity',
  unavailable: 'Unavailable',
  away: 'Away',
  on_leave: 'On leave',
};

const RECOGNITION_LABEL = {
  top_on_time: 'Top On-Time Delivery',
  highest_first_pass_approval: 'Highest First-Pass Approval',
  most_improved: 'Most Improved',
};

const TREND_SERIES = [
  { key: 'completionRate', numerator: 'completionNumerator', denominator: 'completionDenominator', label: 'Completion Rate', tone: 'blue' },
  { key: 'onTimeRate', numerator: 'onTimeNumerator', denominator: 'onTimeDenominator', label: 'On-Time Rate', tone: 'green' },
  { key: 'approvalRate', numerator: 'approvalNumerator', denominator: 'approvalDenominator', label: 'Approval Quality', tone: 'orange' },
];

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

function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

// Callers only ever pass 0 or 2+ points (missing history is omitted, never
// padded to fake a line) — a single point can't draw a polyline.
function Sparkline({ data = [], tone = 'default' }) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = Math.max(1, max - min);
  const points = data.map((value, index) => {
    const x = (index / (data.length - 1)) * 100;
    const y = 26 - ((value - min) / range) * 22;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  return (
    <svg className={`admin-sparkline admin-sparkline--${tone}`} viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" />
    </svg>
  );
}

function TrendChip({ trend }) {
  if (!trend || trend.status === 'insufficient') return <span className="performance-trend performance-trend--muted">Insufficient history</span>;
  if (trend.status === 'no_change') return <span className="performance-trend performance-trend--muted">No change</span>;
  if (trend.status === 'new') return <span className="performance-trend performance-trend--up">New</span>;
  const up = trend.status === 'up';
  const suffix = trend.unit === 'percentage_point' ? ' pp' : '%';
  return <span className={`performance-trend performance-trend--${up ? 'up' : 'down'}`}>{up ? '↑' : '↓'} {Math.abs(trend.value)}{suffix} vs. last period</span>;
}

function RowTrend({ status, percent }) {
  if (status === 'collecting') return <span className="performance-trend performance-trend--muted">Collecting data</span>;
  if (status === 'new') return <span className="performance-trend performance-trend--up">New</span>;
  if (status === 'no_change') return <span className="performance-trend performance-trend--muted">No change</span>;
  if (status === 'ok') {
    const up = Number(percent || 0) >= 0;
    return <span className={`performance-trend performance-trend--${up ? 'up' : 'down'}`}>{up ? '↑' : '↓'} {Math.abs(Number(percent || 0))}%</span>;
  }
  return <span className="performance-trend performance-trend--muted">—</span>;
}

const KPI_DEFS = [
  { key: 'activeTeamMembers', label: 'Active Team Members', icon: Users, tone: 'team', format: (value) => value ?? 0, tooltip: 'Enabled users in the Account Manager department with an Account Manager role, excluding disabled or archived accounts.' },
  { key: 'activeTasks', label: 'Active Tasks', icon: ListChecks, tone: 'completed', format: (value) => value ?? 0, tooltip: 'Tasks currently in an active status (To Do, Assigned, In Progress, Review, Changes Requested, Blocked) — completed, cancelled, and archived tasks are excluded.' },
  { key: 'overdueTasks', label: 'Overdue Tasks', icon: Clock, tone: 'response', format: (value) => value ?? 0, tooltip: 'Active tasks whose due date has passed, evaluated on the Africa/Cairo calendar day. Completed and cancelled tasks are never counted as overdue.' },
  { key: 'activeEvents', label: 'Active Events', icon: Star, tone: 'approval', format: (value) => value ?? 0, tooltip: 'Non-cancelled, non-archived, non-completed events owned or managed by Account Manager employees.' },
  { key: 'averageCapacityPercent', label: 'Average Team Capacity', icon: Timer, tone: 'ontime', format: formatPercent, tooltip: 'Average of committed-hours ÷ available-hours across employees with a configured capacity. Employees without a configured capacity are excluded, never estimated.' },
];

function KpiCard({ def, summary, trends, onClick }) {
  const Icon = def.icon;
  const Tag = onClick ? 'button' : 'article';
  return (
    <Tag type={onClick ? 'button' : undefined} className={`admin-stat-card admin-stat-card--${def.tone}`} title={def.tooltip} onClick={onClick}>
      <div className="admin-stat-card__head">
        <span className="admin-stat-card__icon"><Icon size={18} strokeWidth={1.9} aria-hidden="true" /></span>
        <span className="admin-stat-card__label">{def.label}</span>
      </div>
      <strong className="admin-stat-card__value">{def.format(summary?.[def.key])}</strong>
      <div className="admin-stat-card__foot">
        <TrendChip trend={trends?.[def.key]} />
        <Sparkline data={trends?.sparklines?.[def.key] || []} tone={def.tone} />
      </div>
    </Tag>
  );
}

function WorkloadBanner({ alerts = [], dismissed, onDismiss, navigate, onRebalance }) {
  const visible = alerts.filter((alert) => !dismissed.has(alert.employeeId));
  if (!visible.length) return null;
  const alert = visible[0];
  return (
    <div className="performance-banner" role="status">
      <Info size={16} strokeWidth={2} aria-hidden="true" />
      <div className="performance-banner__body">
        <p>{alert.reason}</p>
        <span className="performance-banner__meta">
          {alert.capacityConfigured ? `${alert.capacityPercent}% capacity` : 'Capacity not configured'} · {alert.overdueCount} overdue · {alert.upcomingDeadlines} due this week
        </span>
        {visible.length > 1 ? <span className="performance-banner__more">+{visible.length - 1} more team member{visible.length - 1 === 1 ? '' : 's'} need attention</span> : null}
      </div>
      <div className="performance-banner__actions">
        <button type="button" className="secondary-button" onClick={() => navigate(`/account-manager-admin/team/${alert.employeeId}`)}>Review Workload</button>
        <button type="button" className="secondary-button" onClick={() => onRebalance(alert.employeeId)}>Rebalance</button>
        <button type="button" className="icon-button" aria-label="Dismiss warning" onClick={() => onDismiss(alert.employeeId)}><X size={16} strokeWidth={2} aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function TrendChart({ trend }) {
  const buckets = trend?.buckets || [];
  const hasEnough = trend?.historyStatus === 'ready' && buckets.length >= 2;
  return (
    <section className="admin-dashboard-panel performance-trend-panel">
      <header>
        <div><h3>Team Performance Trend</h3></div>
        <div className="performance-trend-panel__legend">
          {TREND_SERIES.map((series) => <span key={series.key} className={`performance-legend-chip performance-legend-chip--${series.tone}`}>{series.label}</span>)}
        </div>
      </header>
      {!hasEnough ? (
        <p className="admin-panel-empty performance-trend-panel__empty">Historical performance data is being collected.</p>
      ) : (
        <div className="performance-trend-chart">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[0, 25, 50, 75, 100].map((tick) => <line key={tick} className="performance-trend-chart__grid" x1="0" x2="100" y1={100 - tick} y2={100 - tick} />)}
            {TREND_SERIES.map((series) => {
              const segments = [];
              let current = [];
              buckets.forEach((bucket, index) => {
                const value = bucket[series.key];
                const x = buckets.length > 1 ? (index / (buckets.length - 1)) * 100 : 50;
                if (value === null || value === undefined) { if (current.length) { segments.push(current); current = []; } return; }
                current.push(`${x.toFixed(1)},${(100 - value).toFixed(1)}`);
              });
              if (current.length) segments.push(current);
              return segments.map((segment, index) => (
                <polyline key={`${series.key}-${index}`} className={`performance-trend-chart__line performance-trend-chart__line--${series.tone}`} points={segment.join(' ')} fill="none" />
              ));
            })}
          </svg>
          <div className="performance-trend-chart__dots">
            {TREND_SERIES.flatMap((series) => buckets.map((bucket, index) => {
              const value = bucket[series.key];
              if (value === null || value === undefined) return null;
              const x = buckets.length > 1 ? (index / (buckets.length - 1)) * 100 : 50;
              return (
                <span
                  key={`${series.key}-${index}`}
                  className={`performance-trend-chart__dot performance-trend-chart__dot--${series.tone}`}
                  style={{ left: `${x}%`, top: `${100 - value}%` }}
                  title={`${series.label} — ${bucket.period}: ${value}% (${bucket[series.numerator]}/${bucket[series.denominator]})`}
                />
              );
            }))}
          </div>
          <div className="performance-trend-chart__labels">{buckets.map((bucket) => <span key={bucket.period}>{bucket.period}</span>)}</div>
          <table className="sr-only">
            <caption>Team Performance Trend by period</caption>
            <thead><tr><th scope="col">Period</th>{TREND_SERIES.map((series) => <th scope="col" key={series.key}>{series.label}</th>)}</tr></thead>
            <tbody>
              {buckets.map((bucket) => (
                <tr key={bucket.period}>
                  <th scope="row">{bucket.period}</th>
                  {TREND_SERIES.map((series) => <td key={series.key}>{bucket[series.key] === null ? 'Missing' : `${bucket[series.key]}% (${bucket[series.numerator]}/${bucket[series.denominator]})`}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function WorkloadBalancePanel({ rows = [], navigate, onAssignTask, onRebalance }) {
  const sorted = useMemo(() => [...rows].sort((left, right) => (right.capacityConfigured ? right.capacityPercent : -1) - (left.capacityConfigured ? left.capacityPercent : -1)), [rows]);
  return (
    <section className="admin-dashboard-panel performance-workload-panel">
      <header><div><h3>Workload Balance</h3></div></header>
      {!sorted.length ? <p className="admin-panel-empty">No eligible team members found.</p> : (
        <div className="admin-team-load-list">
          {sorted.map((row) => (
            <div key={row.id} className={`admin-team-load-row admin-team-load-row--${WORKLOAD_STATUS_TONE[row.status] || 'available'}`}>
              <button type="button" className="admin-team-load-row__top" onClick={() => navigate(`/account-manager-admin/team/${row.id}`)}>
                <span className="admin-person-dot">{row.initials || initials(row.name)}</span>
                <div><strong>{row.name}</strong><small>{WORKLOAD_STATUS_LABEL[row.status] || humanize(row.status)}</small></div>
                <em>{row.capacityConfigured ? `${row.capacityPercent}%` : 'Not configured'}</em>
              </button>
              {row.capacityConfigured ? <div className="admin-load-bar"><i style={{ width: `${Math.max(0, Math.min(100, row.capacityPercent))}%` }} /></div> : null}
              <div className="admin-team-load-row__meta">
                <span><strong>{row.activeRequests}</strong> active requests</span>
                <span><strong>{row.openTasks}</strong> open tasks</span>
                <span><strong>{row.upcomingDeadlines}</strong> due this week</span>
                {row.overdueItems ? <span className="performance-overdue-flag"><strong>{row.overdueItems}</strong> overdue</span> : null}
              </div>
              <div className="admin-team-load-row__actions">
                <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/team/${row.id}`)}>View Details</button>
                <button type="button" className="text-button" onClick={() => onAssignTask(row.id)}>Assign Task</button>
                <button type="button" className="text-button" onClick={() => onRebalance(row.id)}>Rebalance</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function QualityRevisionsCard({ quality }) {
  const total = quality?.reviewedCount || 0;
  return (
    <section className="admin-dashboard-panel performance-quality-panel">
      <header><div><h3>Quality &amp; Revisions</h3></div></header>
      {!total ? <p className="admin-panel-empty">No revision data available.</p> : (
        <>
          <div
            className="performance-donut"
            style={{ background: `conic-gradient(var(--admin-green) 0% ${quality.approvedFirstPassRate}%, var(--admin-amber) ${quality.approvedFirstPassRate}% ${quality.approvedFirstPassRate + quality.approvedAfterOneRevisionRate}%, var(--admin-red) ${quality.approvedFirstPassRate + quality.approvedAfterOneRevisionRate}% 100%)` }}
          >
            <span><strong>{quality.approvedFirstPassRate}%</strong><small>Approved First Pass</small></span>
          </div>
          <ul className="performance-quality-list">
            <li><span className="performance-dot performance-dot--green" />Approved First Pass<strong>{quality.approvedFirstPassRate}%</strong></li>
            <li><span className="performance-dot performance-dot--amber" />Approved After One Revision<strong>{quality.approvedAfterOneRevisionRate}%</strong></li>
            <li><span className="performance-dot performance-dot--red" />Multiple Revisions<strong>{quality.multipleRevisionsRate}%</strong></li>
          </ul>
          <div className="performance-change-reasons">
            <h4>Top Change Reasons</h4>
            <p className="admin-panel-empty admin-panel-empty--compact">Structured change reasons are not yet captured when changes are requested, so this can't be reported without guessing from free text.</p>
          </div>
        </>
      )}
    </section>
  );
}

function weeklyBarTone(rate) {
  if (rate === null || rate === undefined) return '';
  if (rate >= 80) return '';
  if (rate >= 50) return 'performance-weekly-bar__fill--amber';
  return 'performance-weekly-bar__fill--red';
}

function DeliveryDeadlinesCard({ delivery, navigate }) {
  const stats = [
    { key: 'completedOnTime', label: 'Completed On Time', tone: 'green', view: 'completed' },
    { key: 'completedLate', label: 'Completed Late', tone: 'amber', view: 'completed' },
    { key: 'currentlyOverdue', label: 'Currently Overdue', tone: 'red', view: 'active' },
  ];
  const weekly = delivery?.weeklyOnTimeRate || [];
  const hasWeekly = weekly.some((week) => week.onTimeRate !== null);
  return (
    <section className="admin-dashboard-panel performance-delivery-panel">
      <header><div><h3>Delivery &amp; Deadlines</h3></div></header>
      <div className="performance-delivery-stats">
        {stats.map((stat) => (
          <button key={stat.key} type="button" className={`performance-delivery-stat performance-delivery-stat--${stat.tone}`} onClick={() => navigate(`/account-manager-admin/team-performance?view=${stat.view}`)}>
            <strong>{delivery?.[stat.key] ?? 0}</strong>
            <span>{stat.label}</span>
          </button>
        ))}
      </div>
      <h4>Weekly On-Time Rate</h4>
      {!hasWeekly ? <p className="admin-panel-empty admin-panel-empty--compact">No completed tasks with due dates in this period.</p> : (
        <div className="performance-weekly-bars">
          {weekly.map((week) => (
            <div key={week.period} className="performance-weekly-bar" title={week.onTimeRate === null ? `${week.period}: No data` : `${week.period}: ${week.onTimeRate}% (${week.onTimeNumerator}/${week.onTimeDenominator})`}>
              <div className="performance-weekly-bar__track"><i className={weeklyBarTone(week.onTimeRate)} style={{ height: `${week.onTimeRate ?? 0}%` }} /></div>
              <span>{week.onTimeRate === null ? '—' : `${week.onTimeRate}%`}</span>
              <small>{week.period}{week.onTimeRate !== null ? ` (${week.onTimeNumerator}/${week.onTimeDenominator})` : ''}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ActivityAvailabilityCard({ activity, navigate }) {
  const counts = activity?.counts || {};
  const upcomingLeave = activity?.upcomingLeave || [];
  return (
    <section className="admin-dashboard-panel performance-activity-panel">
      <header><div><h3>Activity &amp; Availability</h3></div></header>
      <div className="performance-availability-grid">
        {Object.entries(counts).map(([key, value]) => (
          <div key={key} className={`performance-availability-chip performance-availability-chip--${key}`}><strong>{value}</strong><span>{AVAILABILITY_LABEL[key] || humanize(key)}</span></div>
        ))}
      </div>
      <h4>Upcoming Leave</h4>
      {!upcomingLeave.length ? <p className="admin-panel-empty admin-panel-empty--compact">No team members currently marked on leave.</p> : (
        <ul className="performance-leave-list">{upcomingLeave.map((person) => <li key={person.id}>{person.name}</li>)}</ul>
      )}
      <button type="button" className="text-button" onClick={() => navigate(activity?.calendarHref || '/account-manager-admin/calendar')}>View full team calendar →</button>
    </section>
  );
}

function RecognitionCoachingCard({ data, navigate }) {
  const recognitions = data?.recognitions || [];
  const coaching = data?.coachingSignals || [];
  return (
    <section className="admin-dashboard-panel performance-recognition-panel">
      <header><div><h3>Recognition &amp; Coaching</h3></div></header>
      {!recognitions.length && !coaching.length ? <p className="admin-panel-empty">Not enough data yet to surface recognition or coaching signals.</p> : (
        <div className="performance-recognition-list">
          {recognitions.map((item, index) => (
            <div key={`r-${index}`} className="performance-recognition-item performance-recognition-item--positive">
              <Award size={18} strokeWidth={2} aria-hidden="true" />
              <div><strong>{RECOGNITION_LABEL[item.type] || humanize(item.type)}</strong><p>{item.employeeName}</p><small>{item.detail}</small></div>
              <button type="button" className="secondary-button" onClick={() => navigate(`/account-manager-admin/team/${item.employeeId}`)}>View Details</button>
            </div>
          ))}
          {coaching.map((item, index) => (
            <div key={`c-${index}`} className="performance-recognition-item performance-recognition-item--support">
              <LifeBuoy size={18} strokeWidth={2} aria-hidden="true" />
              <div><strong>{item.label}</strong><p>{item.employeeName}</p><small>{item.detail}</small></div>
              <button type="button" className="secondary-button" onClick={() => navigate(`/account-manager-admin/team/${item.employeeId}`)}>Review Workload</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const BOARD_COLUMN_CARD_LIMIT = 5;

function OperationsBoard({ language }) {
  const navigate = useNavigate();
  const [operationsView, setOperationsView] = useState('board');
  const [draggingTaskId, setDraggingTaskId] = useState(null);
  const [moveError, setMoveError] = useState('');
  const [taskSearch, setTaskSearch] = useState('');
  const [expandedColumns, setExpandedColumns] = useState(() => new Set());
  const taskResource = useAdminResource(() => accountManagerAdminApi.tasks({ view: 'all', pageSize: 100 }), 'team-performance-operations-tasks');
  const tasks = Array.isArray(taskResource.data?.items) ? taskResource.data.items : [];
  const filteredTasks = useMemo(() => {
    const needle = taskSearch.trim().toLowerCase();
    if (!needle) return tasks;
    return tasks.filter((task) => `${task.title || ''} ${task.assigneeName || ''} ${task.taskNumber || ''}`.toLowerCase().includes(needle));
  }, [tasks, taskSearch]);
  const taskBoard = useMemo(() => boardFromTasks(filteredTasks), [filteredTasks]);

  async function moveTaskToColumn(taskId, column) {
    const task = tasks.find((item) => String(item.id) === String(taskId));
    if (!task || task.status === column.status) return;
    setMoveError('');
    const result = await accountManagerAdminApi.updateTask(task.id, {
      status: column.status,
      progress: column.status === 'completed' ? 100 : task.progress,
      reason: `Moved to ${column.title} from team performance board.`,
    }).catch((error) => {
      setMoveError(error?.message || String(error));
      return null;
    });
    if (result) taskResource.retry();
  }

  function toggleColumnExpanded(columnKey) {
    setExpandedColumns((current) => {
      const next = new Set(current);
      if (next.has(columnKey)) next.delete(columnKey);
      else next.add(columnKey);
      return next;
    });
  }

  return (
    <section className="portal-panel">
      <div className="studio-drawer__header">
        <div>
          <p className="eyebrow">Operations Board</p>
          <h3>Task Workflow</h3>
          <span className="studio-muted">Drag account-manager tasks between lanes to update status.</span>
        </div>
        <div className="admin-progress-header-controls">
          <label className="field admin-task-search">
            <span className="sr-only">Search tasks</span>
            <input type="search" placeholder="Search tasks or assignee..." value={taskSearch} onChange={(event) => setTaskSearch(event.target.value)} />
          </label>
          <div className="studio-view-toggle" role="tablist" aria-label="Operations board view">
            <button type="button" className={operationsView === 'board' ? 'primary-button' : ''} onClick={() => setOperationsView('board')}>Board</button>
            <button type="button" className={operationsView === 'table' ? 'primary-button' : ''} onClick={() => setOperationsView('table')}>Table</button>
          </div>
        </div>
      </div>
      {moveError ? <p className="message--warning" role="status">{moveError}</p> : null}
      {taskResource.loading ? <p className="studio-muted">Loading tasks...</p> : null}
      {taskResource.error ? <p className="message--warning" role="status">{taskResource.error}</p> : null}

      {operationsView === 'board' ? (
        <div className="studio-kanban account-manager-admin-progress-board">
          {OPERATIONS_BOARD_COLUMNS.map((column) => (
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
                {(() => {
                  const columnTasks = taskBoard[column.key] || [];
                  const expanded = expandedColumns.has(column.key);
                  const visibleTasks = expanded ? columnTasks : columnTasks.slice(0, BOARD_COLUMN_CARD_LIMIT);
                  const remaining = columnTasks.length - visibleTasks.length;
                  return (
                    <>
                      {visibleTasks.map((task) => (
                        <article
                          className="studio-kanban-card studio-kanban-card--clickable"
                          role="button"
                          tabIndex={0}
                          draggable
                          key={task.id}
                          onClick={() => navigate(`/account-manager-admin/tasks/${task.id}`)}
                          onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate(`/account-manager-admin/tasks/${task.id}`); } }}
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
                            <span>{formatShortDate(task.dueDate, language)}</span>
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
                      {!columnTasks.length ? <p className="studio-muted">No tasks in this lane.</p> : null}
                      {remaining > 0 ? (
                        <button type="button" className="text-button studio-kanban__show-more" onClick={() => toggleColumnExpanded(column.key)}>Show {remaining} more</button>
                      ) : null}
                      {expanded && columnTasks.length > BOARD_COLUMN_CARD_LIMIT ? (
                        <button type="button" className="text-button studio-kanban__show-more" onClick={() => toggleColumnExpanded(column.key)}>Show less</button>
                      ) : null}
                    </>
                  );
                })()}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="portal-table-wrap">
          <table className="portal-table studio-table">
            <thead><tr><th>Task</th><th>Assignee</th><th>Status</th><th>Priority</th><th>Due Date</th><th>Progress</th></tr></thead>
            <tbody>
              {filteredTasks.map((task) => (
                <tr key={task.id}>
                  <td><strong>{task.title}</strong></td>
                  <td>{task.assigneeName || 'Unassigned'}</td>
                  <td><AdminStatus value={task.status} /></td>
                  <td><AdminStatus value={task.priority || 'normal'} /></td>
                  <td>{formatShortDate(task.dueDate, language)}</td>
                  <td>{task.progress ?? 0}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

async function downloadTeamPerformanceExport(params) {
  const result = await accountManagerAdminApi.exportTeamPerformance(params);
  const blob = new Blob([result.content], { type: result.contentType || 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = result.filename || 'team-performance.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function AccountManagerAdminTeamPerformancePage({ userId } = {}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [range, setRange] = useState('this_month');
  const [search, setSearch] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [workloadStatus, setWorkloadStatus] = useState('');
  const [hasOverdue, setHasOverdue] = useState('');
  const [sort, setSort] = useState('performanceScore');
  const [order, setOrder] = useState('desc');
  const [page, setPage] = useState(1);
  const [showFormula, setShowFormula] = useState(false);
  const [dismissedAlerts, setDismissedAlerts] = useState(new Set());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [assignTask, setAssignTask] = useState(null);
  const [rebalanceMemberId, setRebalanceMemberId] = useState(null);
  const [pendingRebalance, setPendingRebalance] = useState(false);

  const queryParams = useMemo(() => ({ range, search, employeeId, workloadStatus, hasOverdue, sort, order, page, pageSize: 25 }), [range, search, employeeId, workloadStatus, hasOverdue, sort, order, page]);
  const resource = useAdminResource(() => accountManagerAdminApi.teamPerformance(queryParams), `team-performance-${JSON.stringify(queryParams)}`);
  const rosterResource = useAdminResource(() => accountManagerAdminApi.team({ pageSize: 100 }), 'team-performance-roster');
  const data = resource.data;
  const roster = rosterResource.data?.items || [];

  // The Employee Detail drawer is driven entirely by the /team/:userId route
  // (userId prop) so it stays linkable/shareable — closing it navigates back
  // to /team rather than toggling local-only state.
  const drawerResource = useAdminResource(() => (userId ? accountManagerAdminApi.teamMember(userId) : Promise.resolve(null)), `team-member-drawer-${userId || 'none'}`);

  useEffect(() => {
    if (pendingRebalance && userId && drawerResource.data && String(drawerResource.data.id) === String(userId)) {
      setRebalanceMemberId(userId);
      setPendingRebalance(false);
    }
  }, [pendingRebalance, drawerResource.data, userId]);

  function toggleSort(field) {
    if (sort === field) setOrder(order === 'desc' ? 'asc' : 'desc');
    else { setSort(field); setOrder('desc'); }
    setPage(1);
  }

  async function handleExport() {
    setExporting(true);
    setExportError('');
    try {
      await downloadTeamPerformanceExport(queryParams);
    } catch (error) {
      setExportError(error?.message || String(error));
    } finally {
      setExporting(false);
    }
  }

  function refreshAll() {
    resource.retry();
    rosterResource.retry();
    if (userId) drawerResource.retry();
  }

  function openAssignTask(defaultAssigneeId) { setAssignTask({ defaultAssigneeId }); }
  function openRebalance(memberId) {
    if (String(userId) === String(memberId) && drawerResource.data) { setRebalanceMemberId(memberId); return; }
    setPendingRebalance(true);
    navigate(`/account-manager-admin/team/${memberId}`);
  }

  const rebalanceMember = rebalanceMemberId && drawerResource.data && String(drawerResource.data.id) === String(rebalanceMemberId) ? drawerResource.data : null;
  const activeFilters = [
    employeeId ? { key: 'employeeId', label: `Member: ${roster.find((member) => String(member.id) === employeeId)?.name || employeeId}`, clear: () => setEmployeeId('') } : null,
    workloadStatus ? { key: 'workloadStatus', label: `Status: ${WORKLOAD_STATUS_LABEL[workloadStatus] || workloadStatus}`, clear: () => setWorkloadStatus('') } : null,
    hasOverdue === 'true' ? { key: 'hasOverdue', label: 'Has overdue work', clear: () => setHasOverdue('') } : null,
    search ? { key: 'search', label: `Search: "${search}"`, clear: () => setSearch('') } : null,
  ].filter(Boolean);
  function resetFilters() {
    setEmployeeId(''); setWorkloadStatus(''); setHasOverdue(''); setSearch(''); setPage(1);
  }

  return (
    <section className="portal-page account-manager-admin-page admin-dash performance-page">
      <header className="admin-dash-header">
        <div className="admin-dash-header__greeting">
          <h2>Account Manager Team</h2>
          <p>Manage workload, assignments, availability and performance.</p>
        </div>
        <div className="performance-header-actions">
          <label className="field admin-task-search"><span className="sr-only">Search employees</span><input type="search" aria-label="Search employees" placeholder="Search employees or email…" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /></label>
          <select aria-label="Date range" value={range} onChange={(event) => { setRange(event.target.value); setPage(1); }}>
            {RANGE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
          <button type="button" className="secondary-button" onClick={handleExport} disabled={exporting}><Download size={16} strokeWidth={2} aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export Report'}</button>
          <button type="button" className="primary-button" onClick={() => openAssignTask(undefined)}><UserPlus size={16} strokeWidth={2} aria-hidden="true" /> Assign Task</button>
          <button type="button" className="icon-button" aria-label="Refresh" title="Refresh" onClick={refreshAll} disabled={resource.loading}><RefreshCw size={16} strokeWidth={1.9} className={resource.loading ? 'is-spinning' : ''} aria-hidden="true" /></button>
        </div>
      </header>
      <div className="performance-subheader">
        <p className="performance-last-updated">Last updated: {formatDateTime(data?.generatedAt)} ({data?.timezone || 'Africa/Cairo'})</p>
        <button type="button" className="text-button" onClick={() => setShowFormula((value) => !value)}><Info size={14} strokeWidth={2} aria-hidden="true" /> How performance &amp; capacity are calculated</button>
      </div>
      {exportError ? <p className="message--warning" role="status">{exportError}</p> : null}
      {showFormula && data ? (
        <div className="performance-formula-note">
          <Info size={14} strokeWidth={2} aria-hidden="true" />
          <span>{data.scoreFormula} Capacity = committed hours (estimated task effort) ÷ available hours (standard {'{'}40h{'}'} week × configured capacity %), shown only once an admin has configured a capacity for that employee.</span>
        </div>
      ) : null}
      <AdminResourceState resource={resource} emptyMessage="No Account Manager employees found.">
        {data ? (
          <>
            <WorkloadBanner alerts={data.alerts} dismissed={dismissedAlerts} navigate={navigate} onDismiss={(id) => setDismissedAlerts((current) => new Set(current).add(id))} onRebalance={openRebalance} />

            <section className="performance-kpi-grid" aria-label="Team performance summary">
              {KPI_DEFS.map((def) => (
                <KpiCard
                  key={def.key}
                  def={def}
                  summary={data.summary}
                  trends={data.summaryTrends}
                  onClick={def.key === 'overdueTasks' ? () => { setHasOverdue('true'); setPage(1); } : undefined}
                />
              ))}
            </section>

            <div className="admin-dash-split">
              <TrendChart trend={data.performanceTrend} />
              <WorkloadBalancePanel rows={data.workloadBalance} navigate={navigate} onAssignTask={openAssignTask} onRebalance={openRebalance} />
            </div>

            <section className="admin-dashboard-panel performance-table-panel">
              <header>
                <div><h3>Employee Performance</h3></div>
                <div className="performance-table-controls">
                  <select aria-label="Sort by" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}>
                    {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value}>Sort by: {option.label}</option>)}
                  </select>
                  <select aria-label="Team member" value={employeeId} onChange={(event) => { setEmployeeId(event.target.value); setPage(1); }}>
                    <option value="">All Team Members</option>
                    {roster.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
                  </select>
                  <select aria-label="Workload status" value={workloadStatus} onChange={(event) => { setWorkloadStatus(event.target.value); setPage(1); }}>
                    <option value="">All Statuses</option>
                    {Object.entries(WORKLOAD_STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <label className="performance-overdue-filter">
                    <input type="checkbox" checked={hasOverdue === 'true'} onChange={(event) => { setHasOverdue(event.target.checked ? 'true' : ''); setPage(1); }} />
                    Has overdue work
                  </label>
                </div>
                {activeFilters.length ? (
                  <div className="performance-filter-chips">
                    {activeFilters.map((filter) => <button key={filter.key} type="button" className="performance-filter-chip" onClick={filter.clear}>{filter.label} <X size={12} strokeWidth={2.5} aria-hidden="true" /></button>)}
                    <button type="button" className="text-button" onClick={resetFilters}>Reset Filters</button>
                  </div>
                ) : null}
              </header>
              {!data.items.length ? <p className="admin-panel-empty">No account managers match the current filters.</p> : (
                <div className="portal-table-wrap">
                  <table className="portal-table performance-table">
                    <caption className="sr-only">Employee performance for the selected period</caption>
                    <thead>
                      <tr>
                        {[
                          ['name', 'Employee'],
                          [null, 'Assigned'],
                          [null, 'Completed'],
                          ['onTimeRate', 'On Time'],
                          ['firstPassApprovalRate', 'First-Pass Approval'],
                          ['averageResponseTimeMinutes', 'Avg. Response'],
                          ['overdue', 'Overdue'],
                          ['performanceScore', 'Performance Score'],
                          [null, 'Trend'],
                          [null, 'Actions'],
                        ].map(([field, label]) => (
                          <th scope="col" key={label} aria-sort={sort === field ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}>
                            {field ? <button type="button" className="performance-sort-button" onClick={() => toggleSort(field)}>{label}{sort === field ? (order === 'asc' ? ' ↑' : ' ↓') : ''}</button> : (label === 'Performance Score' ? <span title="Weighted score: Completion (40%), On-Time (30%), First-Pass Approval (20%), Response Time (10%).">{label}</span> : label)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {data.items.map((row) => (
                        <tr key={row.id}>
                          <td><span className="performance-employee"><span className="performance-avatar">{row.initials || initials(row.name)}</span><span><strong>{row.name}</strong><small>{humanize(row.role)}</small></span></span></td>
                          <td>{row.assigned}</td>
                          <td>{row.completed}</td>
                          <td>{formatPercent(row.onTimeRate)}</td>
                          <td>{formatPercent(row.firstPassApprovalRate)}</td>
                          <td>{formatMinutes(row.averageResponseTimeMinutes)}{row.averageResponseTimeMinutes !== null ? ' (elapsed)' : ''}</td>
                          <td>{row.overdue}</td>
                          <td>{row.performanceScore === null ? 'Insufficient data' : row.performanceScore}</td>
                          <td><RowTrend status={row.trendStatus} percent={row.trendPercent} /></td>
                          <td>
                            <div className="performance-row-actions">
                              <button type="button" className="text-button" onClick={() => navigate(`/account-manager-admin/team/${row.id}`)}>View Details</button>
                              <button type="button" className="text-button" onClick={() => openAssignTask(row.id)}>Assign</button>
                              <button type="button" className="text-button" onClick={() => openRebalance(row.id)}>Rebalance</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <footer className="performance-table-footer">
                <span>{data.total} team member{data.total === 1 ? '' : 's'}</span>
                <div className="performance-pagination">
                  <button type="button" className="secondary-button" disabled={data.page <= 1} onClick={() => setPage((value) => Math.max(1, value - 1))}>Previous</button>
                  <span>Page {data.page} of {data.pages}</span>
                  <button type="button" className="secondary-button" disabled={data.page >= data.pages} onClick={() => setPage((value) => value + 1)}>Next</button>
                </div>
              </footer>
              <p className="performance-formula-footnote">Performance Score is a weighted score based on: Completion (40%), On-Time Delivery (30%), First-Pass Approval (20%), Response Time (10%).</p>
            </section>

            <OperationsBoard language={i18n.language} />

            <div className="admin-dash-quad">
              <QualityRevisionsCard quality={data.qualityAndRevisions} />
              <DeliveryDeadlinesCard delivery={data.deliveryAndDeadlines} navigate={navigate} />
              <ActivityAvailabilityCard activity={data.activityAndAvailability} navigate={navigate} />
              <RecognitionCoachingCard data={data.recognitionAndCoaching} navigate={navigate} />
            </div>
          </>
        ) : null}
      </AdminResourceState>

      {userId ? (
        <TeamMemberDrawer
          member={drawerResource.data}
          loading={drawerResource.loading}
          error={drawerResource.error}
          onClose={() => navigate('/account-manager-admin/team')}
          onRetry={drawerResource.retry}
          onAssignTask={(member) => openAssignTask(member.id)}
          onRebalance={(member) => setRebalanceMemberId(member.id)}
          navigate={navigate}
        />
      ) : null}
      {assignTask ? (
        <AssignTaskModal
          roster={roster}
          defaultAssigneeId={assignTask.defaultAssigneeId}
          onClose={() => setAssignTask(null)}
          onCreated={() => { refreshAll(); }}
        />
      ) : null}
      {rebalanceMember ? (
        <RebalanceWorkloadModal
          fromMember={rebalanceMember}
          roster={roster}
          onClose={() => setRebalanceMemberId(null)}
          onCompleted={() => { refreshAll(); setRebalanceMemberId(null); }}
        />
      ) : null}
    </section>
  );
}
