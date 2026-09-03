import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { ArrowDownRight, ArrowUpRight, Bell, Calendar, CheckCircle2, FilePlus, FileText, MessageCircle, Plus, RefreshCw, Send, UploadCloud, UserPlus } from 'lucide-react';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
import { accountManagerAdminApi } from '../services/accountManagerAdminApi.js';
import { AdminPage, AdminResourceState, AdminSection, humanize, useAdminResource } from '../components/AccountManagerAdminUi.jsx';

function RefreshButton({ onRefresh, loading, label = 'Refresh' }) {
  return (
    <button type="button" className="icon-button" onClick={onRefresh} disabled={loading} aria-label={label} title={label}>
      <RefreshCw size={18} strokeWidth={1.75} className={loading ? 'is-spinning' : ''} />
    </button>
  );
}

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
  greetingMorning: 'Good morning',
  greetingAfternoon: 'Good afternoon',
  greetingEvening: 'Good evening',
  dashboardSubtitle: "Here's what needs your attention today.",
  createRequest: 'Create Request',
  addEvent: 'Add Event',
  upcomingEvents: 'Upcoming Events',
  activeTasks: 'Account Manager Tasks',
  activeEvents: 'Active Events',
  activeClients: 'Clients',
  completedEvents: 'Finished Events',
  mediaAwaitingReview: 'Media Awaiting Review',
  pendingApprovals: 'Pending Approvals',
  fromLastSevenDays: 'from last 7 days',
  needsYourAttention: 'Needs Your Attention',
  attentionSubtitle: 'Blockers, overdue items, and capacity issues',
  requestEventColumn: 'Request / Event',
  dueColumn: 'Due',
  reviewNow: 'Review Now',
  viewRequest: 'View Request',
  checkProgress: 'Check Progress',
  openTask: 'Open Task',
  rebalanceWorkload: 'Rebalance Workload',
  taskEventOverview: 'Tasks & Events Overview',
  totalItems: 'Total',
  overdueTasks: 'Overdue',
  eventsComingSoon: 'Events Coming Soon',
  studioTurnaround: 'Account Manager Turnaround (7 Days)',
  average: 'Average',
  days: 'days',
  venue: 'Venue',
  mediaStatus: 'Media Status',
  onTrack: 'On Track',
  atRisk: 'At Risk',
  planning: 'Planning',
  activeRequests: 'Active Requests',
  viewAll: 'View All',
  noUpcomingEvents: 'No upcoming events in the next 30 days.',
  noActivity: 'No recent activity yet.',
  collectingData: 'Collecting data',
  newTrend: 'New',
  noChange: 'No change',
  upcomingEventsTooltip: 'Events in the next 30 days that are not cancelled, archived, or completed.',
  activeTasksTooltip: 'Active Account Manager department tasks assigned to the team.',
  activeEventsTooltip: 'Events in the Account Management department that are not completed, cancelled, or archived.',
  activeClientsTooltip: 'Active clients in the Account Management department scope.',
  completedEventsTooltip: 'Events in the Account Management department marked completed, approved, or delivered.',
  openStudioRequestsTooltip: 'Studio requests that are not yet completed, cancelled, or archived.',
  mediaAwaitingReviewTooltip: 'Uploaded media files not yet approved or marked searchable.',
  pendingApprovalsTooltip: 'Requests, packages, photo updates, feedback, and proposals waiting on an Account Manager decision.',
  noTaskEventOverview: 'No tasks or events to show yet.',
  turnaroundHours: '{{hours}}h',
  turnaroundDays: '{{days}} days',
  noCompletedRequests: 'No completed tasks yet.',
  turnaroundWillAppear: 'Turnaround will appear after the first completed task.',
};

const adminLabel = (t, key) => t(`accountManagerAdmin.labels.${key}`, { defaultValue: fallbackLabels[key] || key });

function initials(name = '') {
  return String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'AM';
}

const AVATAR_TONES = ['blue', 'purple', 'green', 'orange', 'red', 'teal'];
function toneForKey(key = '') {
  let hash = 0;
  for (const character of String(key)) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

const TASK_EVENT_OVERVIEW_ICONS = { activeTasks: FileText, overdueTasks: Bell, eventsComingSoon: Calendar, completedEvents: CheckCircle2 };

function activityVisual(action = '') {
  const value = String(action).toLowerCase();
  if (value.includes('upload')) return { Icon: UploadCloud, tone: 'blue' };
  if (value.includes('comment') || value.includes('feedback') || value.includes('preview')) return { Icon: MessageCircle, tone: 'purple' };
  if (value.includes('approve') || value.includes('complete')) return { Icon: CheckCircle2, tone: 'green' };
  if (value.includes('disable') || value.includes('cancel') || value.includes('reject') || value.includes('block')) return { Icon: Bell, tone: 'orange' };
  if (value.includes('request') || value.includes('create') || value.includes('new')) return { Icon: FilePlus, tone: 'orange' };
  return { Icon: Bell, tone: 'blue' };
}

function formatActivityAction(action = '') {
  const text = String(action).toLowerCase().replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function greetingKey() {
  const hour = new Date().getHours();
  if (hour < 12) return 'greetingMorning';
  if (hour < 18) return 'greetingAfternoon';
  return 'greetingEvening';
}

function firstName(name = '') {
  return String(name).trim().split(/\s+/)[0] || '';
}

function relativeTime(value, t) {
  const timestamp = Date.parse(value || '');
  if (!Number.isFinite(timestamp)) return '';
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  if (minutes < 1) return t('accountManagerAdmin.relativeTime.justNow', { defaultValue: 'Just now' });
  if (minutes < 60) return t('accountManagerAdmin.relativeTime.minutesAgo', { count: minutes, defaultValue: `${minutes} min ago` });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('accountManagerAdmin.relativeTime.hoursAgo', { count: hours, defaultValue: `${hours} hr${hours === 1 ? '' : 's'} ago` });
  const days = Math.round(hours / 24);
  return t('accountManagerAdmin.relativeTime.daysAgo', { count: days, defaultValue: `${days} day${days === 1 ? '' : 's'} ago` });
}

function attentionActionLabel(t, item) {
  if (item.type === 'overloaded_manager') return adminLabel(t, 'rebalanceWorkload');
  if (item.priority === 'overdue') return adminLabel(t, 'reviewNow');
  if (item.type === 'studio_request') return adminLabel(t, 'viewRequest');
  if (item.type === 'photo_update' || item.type === 'package_review') return adminLabel(t, 'checkProgress');
  return adminLabel(t, 'openTask');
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

function Sparkline({ data = [], tone = 'default' }) {
  // Callers only ever pass 0 or 2+ points (the backend omits history until
  // there's genuine day-over-day variation to plot) — a single point can't
  // draw a <polyline>, and we don't fabricate a second one to fake a line.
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

// Never claims a percentage change that isn't backed by real history:
// 'collecting' (fewer than 2 snapshots yet), 'new' (was zero, now isn't),
// 'no_change' (equal), or 'ok' (a real, computed percent).
function TrendTag({ status, percent }) {
  const { t } = useTranslation();
  if (status === 'collecting') return <span className="admin-trend-tag admin-trend-tag--muted">{adminLabel(t, 'collectingData')}</span>;
  if (status === 'new') return <span className="admin-trend-tag admin-trend-tag--up"><ArrowUpRight size={13} strokeWidth={2.25} aria-hidden="true" /> {adminLabel(t, 'newTrend')}</span>;
  if (status === 'no_change') return <span className="admin-trend-tag admin-trend-tag--muted">{adminLabel(t, 'noChange')}</span>;
  const value = Number(percent || 0);
  const up = value >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`admin-trend-tag admin-trend-tag--${up ? 'up' : 'down'}`}>
      <Icon size={13} strokeWidth={2.25} aria-hidden="true" /> {Math.abs(value)}% {adminLabel(t, 'fromLastSevenDays')}
    </span>
  );
}

const STAT_CARD_DEFS = [
  { key: 'activeTasks', icon: FileText, tone: 'requests', href: '/account-manager-admin/tasks', tooltipKey: 'activeTasksTooltip' },
  { key: 'activeEvents', icon: Calendar, tone: 'events', href: '/account-manager-admin/events', tooltipKey: 'activeEventsTooltip' },
  { key: 'activeClients', icon: UserPlus, tone: 'media', href: '/account-manager-admin/clients', tooltipKey: 'activeClientsTooltip' },
  { key: 'completedEvents', icon: CheckCircle2, tone: 'approvals', href: '/account-manager-admin/events?status=completed', tooltipKey: 'completedEventsTooltip' },
];

function StatCardsRow({ stats = {} }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  return (
    <section className="admin-stat-grid" aria-label={adminLabel(t, 'commandCenter')}>
      {STAT_CARD_DEFS.map((def) => {
        const stat = stats[def.key] || {};
        const Icon = def.icon;
        return (
          <button type="button" className={`admin-stat-card admin-stat-card--${def.tone}`} key={def.key} onClick={() => navigate(def.href)} title={adminLabel(t, def.tooltipKey)}>
            <div className="admin-stat-card__head">
              <span className="admin-stat-card__icon"><Icon size={18} strokeWidth={1.9} aria-hidden="true" /></span>
              <span className="admin-stat-card__label">{adminLabel(t, def.key)}</span>
            </div>
            <strong className="admin-stat-card__value">{formatAdminNumber(stat.value, i18n.language)}</strong>
            <div className="admin-stat-card__foot">
              <TrendTag status={stat.status} percent={stat.percent} />
              <Sparkline data={stat.history} tone={def.tone} />
            </div>
          </button>
        );
      })}
    </section>
  );
}

function DashboardHeader({ onRefresh, loading }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  return (
    <header className="admin-dash-header">
      <div className="admin-dash-header__greeting">
        <h2>{adminLabel(t, greetingKey())}{firstName(user?.name) ? `, ${firstName(user.name)}` : ''}</h2>
        <p>{adminLabel(t, 'dashboardSubtitle')}</p>
      </div>
      <div className="admin-dash-header__actions">
        <RefreshButton onRefresh={onRefresh} loading={loading} label="Refresh dashboard" />
        <button type="button" className="secondary-button" onClick={() => navigate('/account-manager-admin/assignments')}><Plus size={16} strokeWidth={2.25} aria-hidden="true" /> {adminLabel(t, 'addEvent')}</button>
        <button type="button" className="primary-button" onClick={() => navigate('/account-manager-admin/studio-requests')}><Plus size={16} strokeWidth={2.25} aria-hidden="true" /> {adminLabel(t, 'createRequest')}</button>
      </div>
    </header>
  );
}

function PriorityPill({ priority }) {
  return <span className={`admin-priority-pill admin-priority-pill--${priority || 'normal'}`}>{humanize(priority)}</span>;
}

function MediaStatusPill({ value }) {
  const { t } = useTranslation();
  const key = { on_track: 'onTrack', at_risk: 'atRisk', planning: 'planning' }[value] || 'onTrack';
  return <span className={`admin-media-status-pill admin-media-status-pill--${value || 'on_track'}`}>{adminLabel(t, key)}</span>;
}

const ATTENTION_PREVIEW_LIMIT = 7;

function AttentionBoard({ items = [] }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const visible = items.slice(0, ATTENTION_PREVIEW_LIMIT);
  return (
    <section className="admin-dashboard-panel admin-attention-panel">
      <header>
        <div>
          <h3>{adminLabel(t, 'needsYourAttention')}{items.length ? <span className="admin-panel-count">{items.length}</span> : null}</h3>
          <p>{adminLabel(t, 'attentionSubtitle')}</p>
        </div>
        {items.length > ATTENTION_PREVIEW_LIMIT ? <button type="button" className="text-button" onClick={() => navigate('/account-manager-admin/team-performance')}>{adminLabel(t, 'viewAll')}</button> : null}
      </header>
      {!items.length ? <p className="admin-panel-empty">{t('accountManagerAdmin.labels.noAttention')}</p> : (
        <div className="admin-attention-table admin-attention-table--detailed">
          <div className="admin-attention-row admin-attention-row--head admin-attention-row--detailed">
            <span>{t('accountManagerAdmin.labels.priority')}</span>
            <span>{adminLabel(t, 'requestEventColumn')}</span>
            <span>{t('accountManagerAdmin.labels.client')}</span>
            <span>{t('accountManagerAdmin.labels.assignee')}</span>
            <span>{adminLabel(t, 'dueColumn')}</span>
            <span />
          </div>
          {visible.map((item, index) => (
            <div className="admin-attention-row admin-attention-row--detailed" key={`${item.type}-${item.href}-${index}`}>
              <span><PriorityPill priority={item.priority} /></span>
              <span className="admin-attention-row__title"><strong>{item.title}</strong><small>{item.reason || humanize(item.type)}</small></span>
              <span className="admin-attention-row__person">{item.clientName && item.clientName !== '—' ? <span className={`admin-client-dot admin-client-dot--${toneForKey(item.clientName)}`}>{initials(item.clientName)}</span> : null}{item.clientName || '—'}</span>
              <span className="admin-attention-row__person">{item.assigneeName && item.assigneeName !== '—' ? <span className={`admin-person-dot admin-person-dot--${toneForKey(item.assigneeName)}`}>{initials(item.assigneeName)}</span> : null}{item.assigneeName || '—'}</span>
              <span className={item.priority === 'overdue' ? 'admin-attention-row__due--overdue' : ''}>{formatAdminDate(item.due, i18n.language)}</span>
              <span><button type="button" className={`admin-attention-row__action admin-attention-row__action--${item.priority === 'overdue' ? 'overdue' : 'default'}`} onClick={() => navigate(item.href)}>{attentionActionLabel(t, item)}</button></span>
            </div>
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
      <header>
        <div><h3>{t('accountManagerAdmin.labels.teamWorkload')}</h3><p>{adminLabel(t, 'activeRequests')} and capacity</p></div>
        <button type="button" className="text-button" onClick={() => navigate('/account-manager-admin/team-performance')}>{adminLabel(t, 'viewAll')}</button>
      </header>
      <div className="admin-team-load-list admin-team-load-list--metrics">
        <div className="admin-team-load-list__head">
          <span />
          <span>{adminLabel(t, 'activeRequests')}</span>
          <span>{t('accountManagerAdmin.labels.capacity')}</span>
        </div>
        {team.slice(0, 5).map((member) => (
          <button className={`admin-team-load-row admin-team-load-row--${member.state}`} type="button" key={member.id} onClick={() => navigate(`/account-manager-admin/team/${member.id}`)}>
            <div className="admin-team-load-row__top">
              <span className={`admin-person-dot admin-person-dot--${toneForKey(member.name)}`}>{member.initials || initials(member.name)}</span>
              <div><strong>{member.name}</strong><small>{adminLabel(t, 'accountManager')}</small></div>
              <span className="admin-team-load-row__requests">{member.activeTasks ?? 0}</span>
              <span className="admin-team-load-row__percent">{member.capacityConfigured ? `${member.percent}%` : '—'}</span>
            </div>
            <div className="admin-load-bar"><i style={{ width: `${Math.min(100, member.percent || 0)}%` }} /></div>
          </button>
        ))}
      </div>
    </section>
  );
}

function RecentActivityBoard({ rows = [] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <section className="admin-dashboard-panel admin-recent-panel admin-recent-panel--feed">
      <header>
        <div><h3>{adminLabel(t, 'recentActivity')}</h3></div>
        <button type="button" className="text-button" onClick={() => navigate('/account-manager-admin/activity')}>{adminLabel(t, 'viewAll')}</button>
      </header>
      {!rows.length ? <p className="admin-panel-empty">{adminLabel(t, 'noActivity')}</p> : (
        <ul className="admin-recent-feed">
          {rows.slice(0, 7).map((item, index) => {
            const { Icon, tone } = activityVisual(item.action);
            return (
              <li key={item.id || index}>
                <span className={`admin-activity-dot admin-activity-dot--${tone}`}><Icon size={15} strokeWidth={2} aria-hidden="true" /></span>
                <div>
                  <p><strong>{item.actorName || 'System'}</strong> {formatActivityAction(item.action)}{item.detail ? <span className="admin-recent-feed__detail"> — {item.detail}</span> : null}</p>
                  <time>{relativeTime(item.createdAt, t)}</time>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const TASK_EVENT_OVERVIEW_HREFS = {
  activeTasks: '/account-manager-admin/tasks',
  overdueTasks: '/account-manager-admin/tasks?status=overdue',
  eventsComingSoon: '/account-manager-admin/events?status=upcoming',
  completedEvents: '/account-manager-admin/events?status=completed',
};

function TaskEventOverviewBoard({ overview }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const stages = overview?.stages || [];
  const total = overview?.total ?? 0;
  return (
    <section className="admin-dashboard-panel admin-pipeline-panel">
      <header><div><h3>{adminLabel(t, 'taskEventOverview')}</h3></div></header>
      {!total ? <p className="admin-panel-empty">{adminLabel(t, 'noTaskEventOverview')}</p> : (
        <>
          <div className="admin-pipeline admin-pipeline--quad">
            {stages.map((stage) => {
              const Icon = TASK_EVENT_OVERVIEW_ICONS[stage.key] || Send;
              return (
                <button
                  type="button"
                  className={`admin-pipeline__stage admin-pipeline__stage--${stage.key}`}
                  key={stage.key}
                  onClick={() => navigate(TASK_EVENT_OVERVIEW_HREFS[stage.key] || '/account-manager-admin/tasks')}
                >
                  <span className="admin-pipeline__stage-icon"><Icon size={16} strokeWidth={2} aria-hidden="true" /></span>
                  <strong>{stage.count}</strong>
                  <span>{adminLabel(t, stage.key)}</span>
                  <small>{stage.percent}%</small>
                </button>
              );
            })}
          </div>
          <footer className="admin-pipeline__footer">
            <span>{adminLabel(t, 'totalItems')}: <strong>{total}</strong></span>
            <TrendTag status={overview?.status} percent={overview?.percent} />
          </footer>
        </>
      )}
    </section>
  );
}

function formatTurnaroundDuration(averageDays, t) {
  const hours = averageDays * 24;
  return hours < 48
    ? adminLabel(t, 'turnaroundHours').replace('{{hours}}', Math.round(hours))
    : adminLabel(t, 'turnaroundDays').replace('{{days}}', Math.round(averageDays * 10) / 10);
}

function TurnaroundChart({ turnaround }) {
  const { t, i18n } = useTranslation();
  const days = turnaround?.days || [];
  const hasData = Boolean(turnaround?.hasData);
  const rawMax = Math.max(1, ...days.map((day) => day.averageDays ?? 0));
  const axisMax = Math.max(1, Math.ceil(rawMax + 1));
  const points = days.map((day, index) => ({
    x: days.length > 1 ? (index / (days.length - 1)) * 100 : 50,
    y: 100 - ((day.averageDays ?? 0) / axisMax) * 100,
    hasValue: day.averageDays !== null,
  }));
  const knownPoints = points.filter((point) => point.hasValue);
  const linePoints = knownPoints.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
  const areaPoints = knownPoints.length ? `0,100 ${linePoints} 100,100` : '';
  // Capped tick count so a large axisMax (e.g. a 40+ day turnaround) doesn't
  // render one label per integer day and blow out the chart's height. Never
  // exceeds axisMax so evenly-spaced ticks can't round to duplicate values.
  const axisTickCount = Math.max(1, Math.min(5, axisMax));
  const axisTicks = Array.from({ length: axisTickCount + 1 }, (_, index) => Math.round((axisMax * (axisTickCount - index)) / axisTickCount));
  return (
    <section className="admin-dashboard-panel admin-turnaround-panel">
      <header>
        <div><h3>{adminLabel(t, 'studioTurnaround')}</h3></div>
        {hasData ? (
          <div className="admin-turnaround-panel__average" title={t('accountManagerAdmin.labels.turnaroundTooltip', { count: turnaround.completedCount, defaultValue: `${turnaround.completedCount} completed requests` })}>
            <span>{adminLabel(t, 'average')}</span><strong>{formatTurnaroundDuration(turnaround.averageDays, t)}</strong>
          </div>
        ) : null}
      </header>
      {!hasData ? (
        <div className="admin-panel-empty admin-turnaround-empty">
          <p>{adminLabel(t, 'noCompletedRequests')}</p>
          <small>{adminLabel(t, 'turnaroundWillAppear')}</small>
        </div>
      ) : (
      <div className="admin-turnaround-chart">
        <div className="admin-turnaround-chart__body">
          <div className="admin-turnaround-chart__axis">
            {axisTicks.map((tick) => <span key={tick}>{tick}</span>)}
          </div>
          <div className="admin-turnaround-chart__plot">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {axisTicks.map((tick) => (
                <line key={tick} className="admin-turnaround-chart__grid" x1="0" x2="100" y1={100 - (tick / axisMax) * 100} y2={100 - (tick / axisMax) * 100} />
              ))}
              {areaPoints ? <polygon className="admin-turnaround-chart__area" points={areaPoints} /> : null}
              {linePoints ? <polyline className="admin-turnaround-chart__line" points={linePoints} fill="none" /> : null}
            </svg>
            <div className="admin-turnaround-chart__dots">
              {knownPoints.map((point, index) => <span key={index} className="admin-turnaround-chart__dot" style={{ left: `${point.x}%`, top: `${point.y}%` }} />)}
            </div>
          </div>
        </div>
        <div className="admin-turnaround-chart__labels">
          <span className="admin-turnaround-chart__axis-spacer" aria-hidden="true" />
          {days.map((day) => <span key={day.date}>{new Intl.DateTimeFormat(i18n.language, { month: 'short', day: 'numeric' }).format(new Date(day.date))}</span>)}
        </div>
      </div>
      )}
    </section>
  );
}

function UpcomingEventsBoard({ events = [] }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  return (
    <section className="admin-dashboard-panel admin-events-panel">
      <header>
        <div><h3>{adminLabel(t, 'upcomingEvents')}</h3></div>
        <button type="button" className="text-button" onClick={() => navigate('/account-manager-admin/events')}>{adminLabel(t, 'viewAll')}</button>
      </header>
      {!events.length ? <p className="admin-panel-empty">{adminLabel(t, 'noUpcomingEvents')}</p> : (
        <div className="portal-table-wrap admin-events-table-wrap">
          <table className="portal-table admin-events-table">
            <thead>
              <tr>
                <th>{t('accountManagerAdmin.labels.client')}</th>
                <th>{t('accountManagerAdmin.labels.event')}</th>
                <th>Date</th>
                <th>{adminLabel(t, 'venue')}</th>
                <th>{adminLabel(t, 'owner')}</th>
                <th>{adminLabel(t, 'mediaStatus')}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} onClick={() => navigate(`/account-manager-admin/events/${event.id}`)}>
                  <td><span className="admin-attention-row__person">{event.clientName ? <span className={`admin-client-dot admin-client-dot--${toneForKey(event.clientName)}`}>{initials(event.clientName)}</span> : null}{event.clientName || '—'}</span></td>
                  <td><strong>{event.name}</strong></td>
                  <td>{formatAdminDate(event.startDate, i18n.language)}</td>
                  <td>{event.venue || event.location || '—'}</td>
                  <td><span className="admin-attention-row__person">{event.accountManagerName ? <span className={`admin-person-dot admin-person-dot--${toneForKey(event.accountManagerName)}`}>{initials(event.accountManagerName)}</span> : null}{event.accountManagerName || adminLabel(t, 'unassigned')}</span></td>
                  <td><MediaStatusPill value={event.mediaStatus} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function AccountManagerAdminDashboardPage() {
  const resource = useAdminResource(() => accountManagerAdminApi.dashboard({ forceRefresh: true }), 'admin-dashboard');
  return (
    <section className="portal-page account-manager-admin-page admin-dash">
      <DashboardHeader onRefresh={resource.retry} loading={resource.loading} />
      <AdminResourceState resource={resource}>
        {resource.data ? (
          <div className="admin-dash-body">
            <StatCardsRow stats={resource.data.stats || {}} />
            <div className="admin-dash-grid">
              <AttentionBoard items={resource.data.attention || []} />
              <RecentActivityBoard rows={resource.data.recentActivity || []} />
            </div>
            <div className="admin-dash-split">
              <TaskEventOverviewBoard overview={resource.data.taskEventOverview} />
              <TurnaroundChart turnaround={resource.data.turnaround} />
            </div>
            <div className="admin-dash-grid admin-dash-grid--events">
              <UpcomingEventsBoard events={resource.data.upcomingEvents || []} />
              <TeamWorkloadBoard team={resource.data.teamWorkload || []} />
            </div>
          </div>
        ) : null}
      </AdminResourceState>
    </section>
  );
}

