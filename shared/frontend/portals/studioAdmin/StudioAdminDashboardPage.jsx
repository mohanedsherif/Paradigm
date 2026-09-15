import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useDashboardData } from '../../hooks/useDashboardData.js';
import { LoadingState } from '../../components/shared/LoadingState.jsx';
import { ErrorState } from '../../components/shared/ErrorState.jsx';
import { EmptyState } from '../../components/shared/EmptyState.jsx';
import { PermissionGate } from '../../components/shared/PermissionGate.jsx';
import { KpiCard } from '../../components/shared/KpiCard.jsx';
import { TaskStatusBadge } from '../../components/shared/TaskStatusBadge.jsx';
import { PriorityBadge } from '../../components/shared/PriorityBadge.jsx';
import { Avatar } from '../../components/shared/Avatar.jsx';
import { ProgressBar } from '../../components/shared/ProgressBar.jsx';
import { MiniBarChart } from '../../components/shared/charts/MiniBarChart.jsx';
import { patchPortalResource } from '../../services/api.js';

const PIPELINE_STAGES = [
  { key: 'incoming', labelKey: 'incoming', status: null },
  { key: 'assigned', labelKey: 'assigned', status: 'assigned' },
  { key: 'inProgress', labelKey: 'inProgress', status: 'in_progress' },
  { key: 'review', labelKey: 'review', status: 'ready_for_review' },
  { key: 'changesRequested', labelKey: 'changesRequested', status: 'changes_requested' },
  { key: 'readyForDelivery', labelKey: 'readyForDelivery', status: 'ready_for_delivery' },
  { key: 'completedToday', labelKey: 'completedToday', status: 'completed' }
];

const STATUS_CHART_COLOR = {
  in_progress: '#67e8f9',
  ready_for_review: '#fbbf24',
  changes_requested: '#fb7185',
  ready_for_delivery: '#a5b4fc',
  completed: 'var(--primary)',
  assigned: 'var(--muted)',
  cancelled: 'var(--muted)'
};

const TASK_TYPE_LABEL = {
  PHOTO_EDITING: 'Photo Editing',
  GRAPHIC_DESIGN: 'Graphic Design',
  PROPOSAL_DESIGN: 'Proposal Design',
  PHOTO_UPDATE: 'Photo Update',
  STUDIO_REQUEST: 'Studio Request',
  MEDIA_ORGANIZATION: 'Media Organization',
  OTHER: 'Uncategorized'
};

function greetingKey() {
  const hour = new Date().getHours();
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

function matchesQuery(query, ...fields) {
  if (!query) return true;
  const needle = query.trim().toLowerCase();
  return fields.some((field) => String(field || '').toLowerCase().includes(needle));
}

export function StudioAdminDashboardPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const locale = i18n.resolvedLanguage?.startsWith('ar') ? 'ar-EG' : 'en';
  const { data, loading, error, refresh } = useDashboardData('studio-admin');
  const [query, setQuery] = useState('');
  const [assigningId, setAssigningId] = useState(null);

  const dateLabel = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date()), [locale]);

  if (loading) return <LoadingState label={t('studioDashboard.admin.loading', 'Loading Studio dashboard...')} />;
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return null;

  const { summary, taskPipeline, teamWorkload, priorityTasks, incomingRequests, activeEvents, mediaProcessing, performance, upcomingDeadlines, recentMessages, recentActivity } = data;

  const filteredPriorityTasks = priorityTasks.filter((task) => matchesQuery(query, task.title, task.eventName, task.clientName, task.taskNumber));
  const filteredIncomingRequests = incomingRequests.filter((request) => matchesQuery(query, request.title, request.eventName, request.clientName));

  const completedTrend = summary.completedLastWeek
    ? Math.round(((summary.completedThisWeek - summary.completedLastWeek) / summary.completedLastWeek) * 100)
    : (summary.completedThisWeek > 0 ? 100 : 0);

  async function handleAssign(request, employeeId) {
    if (!employeeId) return;
    setAssigningId(request.id);
    try {
      await patchPortalResource(`studio-admin/tickets/${request.id}`, { assignedEmployeeId: Number(employeeId) });
      refresh();
    } finally {
      setAssigningId(null);
    }
  }

  return (
    <section className="sd-page">
      <DashboardHeader
        t={t}
        user={user}
        dateLabel={dateLabel}
        summary={summary}
        query={query}
        onQuery={setQuery}
        onNavigate={navigate}
      />

      <div className="sd-kpi-grid">
        <KpiCard label={t('studioDashboard.kpi.activeTasks', 'Active Tasks')} value={summary.activeTasks} to="/studio-admin/tasks" />
        <KpiCard
          label={t('studioDashboard.kpi.dueToday', 'Due Today')}
          value={summary.dueToday}
          tone={summary.dueToday > 0 ? 'warning' : 'default'}
          to="/studio-admin/tasks?filter=due_today"
        />
        <KpiCard
          label={t('studioDashboard.kpi.overdue', 'Overdue')}
          value={summary.overdue}
          tone={summary.overdue > 0 ? 'danger' : 'default'}
          to="/studio-admin/tasks?filter=overdue"
        />
        <KpiCard
          label={t('studioDashboard.kpi.waitingForAssignment', 'Waiting for Assignment')}
          value={summary.waitingForAssignment}
          tone={summary.waitingForAssignment > 0 ? 'warning' : 'default'}
          to="/studio-admin/requests"
        />
        <KpiCard
          label={t('studioDashboard.kpi.completedThisWeek', 'Completed This Week')}
          value={summary.completedThisWeek}
          delta={`${completedTrend > 0 ? '+' : ''}${completedTrend}% ${t('studioDashboard.kpi.vsLastWeek', 'vs last week')}`}
          deltaTone={completedTrend >= 0 ? 'up' : 'down'}
        />
        <KpiCard label={t('studioDashboard.kpi.activeEvents', 'Active Events')} value={summary.activeEvents} to="/studio-admin/events" />
      </div>

      <TeamWorkloadSection t={t} teamWorkload={teamWorkload} navigate={navigate} />

      <TaskPipelineSection t={t} taskPipeline={taskPipeline} navigate={navigate} />

      <PriorityTasksSection t={t} tasks={filteredPriorityTasks} navigate={navigate} locale={locale} />

      <IncomingRequestsSection
        t={t}
        requests={filteredIncomingRequests}
        teamWorkload={teamWorkload}
        navigate={navigate}
        onAssign={handleAssign}
        assigningId={assigningId}
      />

      <ActiveEventsSection t={t} events={activeEvents} navigate={navigate} locale={locale} />

      <MediaProcessingSection t={t} mediaProcessing={mediaProcessing} navigate={navigate} />

      <PerformanceSection t={t} performance={performance} locale={locale} />

      <div className="sd-grid-2">
        <DeadlinesSection t={t} deadlines={upcomingDeadlines} navigate={navigate} />
        <RecentMessagesSection t={t} messages={recentMessages} navigate={navigate} />
      </div>

      <RecentActivitySection t={t} activity={recentActivity} />

      <QuickActionsSection t={t} navigate={navigate} />
    </section>
  );
}

function DashboardHeader({ t, user, dateLabel, summary, query, onQuery, onNavigate }) {
  const summarySentence = t('studioDashboard.admin.summarySentence', {
    defaultValue: 'You have {{activeEvents}} active events, {{dueToday}} tasks due today, and {{waitingForAssignment}} requests waiting for assignment.',
    activeEvents: summary.activeEvents,
    dueToday: summary.dueToday,
    waitingForAssignment: summary.waitingForAssignment
  });

  return (
    <header className="sd-header">
      <div className="sd-header__greeting">
        <h1>{t(`studioDashboard.greeting.${greetingKey()}`, { defaultValue: 'Good day', name: user?.name || '' })}</h1>
        <div className="sd-header__meta">
          <span>{dateLabel}</span>
          <span>{t('studioDashboard.department', 'Department: Studio')}</span>
        </div>
      </div>
      <div className="sd-header__actions">
        <input
          type="search"
          className="sd-header__search"
          placeholder={t('studioDashboard.admin.searchPlaceholder', 'Search tasks & requests')}
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          aria-label={t('studioDashboard.admin.searchPlaceholder', 'Search tasks & requests')}
        />
        <PermissionGate permission="studio.tasks.assign">
          <button type="button" className="primary-button" onClick={() => onNavigate('/studio-admin/tasks/assign')}>
            {t('studioDashboard.admin.assignTask', '+ Assign Task')}
          </button>
        </PermissionGate>
      </div>
      <p className="sd-summary-banner sd-header__summary">{summarySentence}</p>
    </header>
  );
}

function TeamWorkloadSection({ t, teamWorkload, navigate }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <div>
          <h2 className="sd-panel__title">{t('studioDashboard.admin.teamWorkload.title', 'Team Workload')}</h2>
          <p className="sd-panel__subtitle">{t('studioDashboard.admin.teamWorkload.subtitle', 'Who can take on new work right now.')}</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/team')}>
          {t('studioDashboard.admin.teamWorkload.viewTeam', 'View Team')}
        </button>
      </div>
      {teamWorkload.length ? (
        <div className="sd-workload-list">
          {teamWorkload.map((member) => (
            <div
              className="sd-workload-row sd-workload-row--clickable"
              key={member.id}
              role="button"
              tabIndex={0}
              onClick={() => navigate(`/studio-admin/tasks?assignedTo=${member.id}`)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  navigate(`/studio-admin/tasks?assignedTo=${member.id}`);
                }
              }}
              aria-label={t('studioDashboard.admin.teamWorkload.rowAria', { defaultValue: 'View tasks assigned to {{name}}', name: member.name })}
            >
              <div className="sd-workload-row__person">
                <Avatar name={member.name} />
                <div>
                  <strong>{member.name}</strong>
                  <span>{t(`roles.${member.role}`, { defaultValue: member.role })}</span>
                </div>
              </div>
              <button
                type="button"
                className="sd-workload-row__count sd-workload-row__count--button"
                onClick={(event) => { event.stopPropagation(); navigate(`/studio-admin/tasks?assignedTo=${member.id}`); }}
                aria-label={t('studioDashboard.admin.teamWorkload.activeAria', { defaultValue: '{{count}} active tasks for {{name}}', count: member.active, name: member.name })}
              >
                <strong>{member.active}</strong><span>{t('studioDashboard.workload.active', 'Active')}</span>
              </button>
              <button
                type="button"
                className="sd-workload-row__count sd-workload-row__count--button"
                onClick={(event) => { event.stopPropagation(); navigate(`/studio-admin/tasks?assignedTo=${member.id}&filter=due_today`); }}
                aria-label={t('studioDashboard.admin.teamWorkload.dueTodayAria', { defaultValue: '{{count}} tasks due today for {{name}}', count: member.dueToday, name: member.name })}
              >
                <strong>{member.dueToday}</strong><span>{t('studioDashboard.workload.dueToday', 'Due Today')}</span>
              </button>
              <button
                type="button"
                className="sd-workload-row__count sd-workload-row__count--button"
                onClick={(event) => { event.stopPropagation(); navigate(`/studio-admin/tasks?assignedTo=${member.id}&filter=overdue`); }}
                aria-label={t('studioDashboard.admin.teamWorkload.overdueAria', { defaultValue: '{{count}} overdue tasks for {{name}}', count: member.overdue, name: member.name })}
              >
                <strong>{member.overdue}</strong><span>{t('studioDashboard.workload.overdue', 'Overdue')}</span>
              </button>
              <button
                type="button"
                className="sd-workload-row__count sd-workload-row__count--button"
                onClick={(event) => { event.stopPropagation(); navigate(`/studio-admin/tasks?assignedTo=${member.id}&filter=done`); }}
                aria-label={t('studioDashboard.admin.teamWorkload.completedAria', { defaultValue: '{{count}} tasks completed this week by {{name}}', count: member.completedThisWeek, name: member.name })}
              >
                <strong>{member.completedThisWeek}</strong><span>{t('studioDashboard.workload.completed', 'Completed')}</span>
              </button>
              <ProgressBar
                value={member.workloadPercent}
                tone={member.workloadPercent >= 100 ? 'danger' : member.workloadPercent >= 60 ? 'warning' : 'default'}
                label={t('studioDashboard.workload.workload', 'Workload')}
              />
              <span className={`sd-availability sd-availability--${member.availability}`}>
                {t(`studioDashboard.availability.${member.availability}`, member.availability)}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState title={t('studioDashboard.admin.teamWorkload.emptyTitle', 'No Studio team members yet')} message={t('studioDashboard.admin.teamWorkload.emptyMessage', 'Add Studio employees to see workload here.')} />
      )}
    </section>
  );
}

function TaskPipelineSection({ t, taskPipeline, navigate }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.admin.pipeline.title', 'Task Pipeline')}</h2>
      </div>
      <div className="sd-pipeline">
        {PIPELINE_STAGES.map((stage) => (
          <button
            type="button"
            key={stage.key}
            className="sd-pipeline__stage"
            onClick={() => navigate(stage.status ? `/studio-admin/tasks?filter=${stage.status}` : '/studio-admin/requests')}
          >
            <strong>{taskPipeline[stage.key]}</strong>
            <span>{t(`studioDashboard.pipeline.${stage.labelKey}`, stage.labelKey)}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function PriorityTasksSection({ t, tasks, navigate, locale }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <div>
          <h2 className="sd-panel__title">{t('studioDashboard.admin.priorityTasks.title', 'Needs Attention')}</h2>
          <p className="sd-panel__subtitle">{t('studioDashboard.admin.priorityTasks.subtitle', 'Overdue, due today, high priority, and blocked work first.')}</p>
        </div>
      </div>
      {tasks.length ? (
        <div className="sd-table-scroll">
          <table className="sd-table">
            <thead>
              <tr>
                <th>{t('studioDashboard.table.task', 'Task')}</th>
                <th>{t('studioDashboard.table.event', 'Event')}</th>
                <th>{t('studioDashboard.table.client', 'Client')}</th>
                <th>{t('studioDashboard.table.assignedTo', 'Assigned To')}</th>
                <th>{t('studioDashboard.table.priority', 'Priority')}</th>
                <th>{t('studioDashboard.table.deadline', 'Deadline')}</th>
                <th>{t('studioDashboard.table.status', 'Status')}</th>
                <th>{t('studioDashboard.table.action', 'Action')}</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((task) => {
                const overdue = task.dueDate && new Date(task.dueDate) < new Date() && !['completed', 'cancelled'].includes(task.status);
                return (
                  <tr key={task.id} className={overdue ? 'sd-table__row--overdue' : ''}>
                    <td><strong>{task.title}</strong></td>
                    <td>{task.eventName}</td>
                    <td>{task.clientName}</td>
                    <td>{task.assignedEmployeeName || '—'}</td>
                    <td><PriorityBadge priority={task.priority} /></td>
                    <td>{task.dueDate ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(task.dueDate)) : '—'}</td>
                    <td><TaskStatusBadge status={task.status} /></td>
                    <td>
                      <button type="button" className="text-button" onClick={() => navigate(`/studio-admin/tasks?taskId=${task.id}`)}>
                        {t('studioDashboard.table.viewTask', 'View Task')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={t('studioDashboard.admin.priorityTasks.emptyTitle', 'Nothing needs attention')} message={t('studioDashboard.admin.priorityTasks.emptyMessage', 'No overdue, blocked, or high-priority tasks right now. Your Studio team is on schedule.')} />
      )}
    </section>
  );
}

function IncomingRequestsSection({ t, requests, teamWorkload, navigate, onAssign, assigningId }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <div>
          <h2 className="sd-panel__title">{t('studioDashboard.admin.incomingRequests.title', 'Incoming Requests')}</h2>
          <p className="sd-panel__subtitle">{t('studioDashboard.admin.incomingRequests.subtitle', 'Account Manager requests waiting on Studio.')}</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/requests')}>
          {t('studioDashboard.admin.incomingRequests.openAll', 'Open Requests')}
        </button>
      </div>
      {requests.length ? (
        <div className="sd-table-scroll">
          <table className="sd-table">
            <thead>
              <tr>
                <th>{t('studioDashboard.table.request', 'Request')}</th>
                <th>{t('studioDashboard.table.accountManager', 'Account Manager')}</th>
                <th>{t('studioDashboard.table.event', 'Event')}</th>
                <th>{t('studioDashboard.table.client', 'Client')}</th>
                <th>{t('studioDashboard.table.priority', 'Priority')}</th>
                <th>{t('studioDashboard.table.deadline', 'Deadline')}</th>
                <th>{t('studioDashboard.table.attachments', 'Files')}</th>
                <th>{t('studioDashboard.table.assignment', 'Assignment')}</th>
                <th>{t('studioDashboard.table.action', 'Action')}</th>
              </tr>
            </thead>
            <tbody>
              {requests.map((request) => (
                <tr key={request.id}>
                  <td><strong>{request.title}</strong><div className="sd-inline-empty">{request.ticketNumber}</div></td>
                  <td>{request.accountManagerName}</td>
                  <td>{request.eventName || '—'}</td>
                  <td>{request.clientName || '—'}</td>
                  <td><PriorityBadge priority={request.priority} /></td>
                  <td>{request.deadline ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(request.deadline)) : '—'}</td>
                  <td>{request.attachmentsCount}</td>
                  <td>
                    {request.assignedEmployeeName ? request.assignedEmployeeName : (
                      <select
                        defaultValue=""
                        disabled={assigningId === request.id}
                        onChange={(event) => onAssign(request, event.target.value)}
                        aria-label={t('studioDashboard.admin.incomingRequests.assignEmployee', 'Assign Employee')}
                      >
                        <option value="" disabled>{t('studioDashboard.admin.incomingRequests.assignEmployee', 'Assign Employee')}</option>
                        {teamWorkload.map((member) => (
                          <option key={member.id} value={member.id}>{member.name}</option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td>
                    <button type="button" className="text-button" onClick={() => navigate(`/studio-admin/requests?request=${request.id}`)}>
                      {t('studioDashboard.admin.incomingRequests.openRequest', 'Open Request')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={t('studioDashboard.admin.incomingRequests.emptyTitle', 'No incoming requests')} message={t('studioDashboard.admin.incomingRequests.emptyMessage', 'No incoming Studio requests are waiting for assignment.')} />
      )}
    </section>
  );
}

function ActiveEventsSection({ t, events, navigate, locale }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.admin.activeEvents.title', 'Active Events')}</h2>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/events')}>
          {t('studioDashboard.admin.activeEvents.viewAll', 'View All Events')}
        </button>
      </div>
      {events.length ? (
        <div className="sd-event-grid">
          {events.map((event) => (
            <button type="button" className="sd-event-card" key={event.id} onClick={() => navigate(`/studio-admin/events?eventId=${event.id}`)}>
              <h4>{event.name}</h4>
              <div className="sd-event-card__meta">
                <span>{event.clientName}</span>
                {event.location ? <span>{event.location}</span> : null}
                <span>{event.accountManagerName}</span>
              </div>
              <div className="sd-event-card__stats">
                <div><span>{t('studioDashboard.event.tasks', 'Studio Tasks')}</span><strong>{event.completedTasks} / {event.totalTasks}</strong></div>
                <div>
                  <span>{t('studioDashboard.event.mediaProgress', 'Media Processing')}</span>
                  <strong>{event.mediaProgress === null ? t('studioDashboard.event.noMedia', 'No media yet') : `${event.mediaProgress}%`}</strong>
                </div>
                <div><span>{t('studioDashboard.event.delivery', 'Next Deadline')}</span><strong>{event.nextDeadline ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(event.nextDeadline)) : '—'}</strong></div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState title={t('studioDashboard.admin.activeEvents.emptyTitle', 'No active events')} message={t('studioDashboard.admin.activeEvents.emptyMessage', 'Studio has no events with open work right now.')} />
      )}
    </section>
  );
}

function MediaProcessingSection({ t, mediaProcessing, navigate }) {
  const { summary, jobs } = mediaProcessing;
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <div>
          <h2 className="sd-panel__title">{t('studioDashboard.admin.mediaProcessing.title', 'Media Processing')}</h2>
          <p className="sd-panel__subtitle">{t('studioDashboard.admin.mediaProcessing.subtitle', 'How the AI media pipeline is doing across events.')}</p>
        </div>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/media')}>
          {t('studioDashboard.admin.mediaProcessing.open', 'Open Media Library')}
        </button>
      </div>
      <div className="sd-media-kpi-row">
        <div className="sd-media-kpi"><strong>{summary.uploadedToday}</strong><span>{t('studioDashboard.media.uploadedToday', 'Uploaded Today')}</span></div>
        <div className="sd-media-kpi"><strong>{summary.processing}</strong><span>{t('studioDashboard.media.processing', 'Processing')}</span></div>
        <div className="sd-media-kpi"><strong>{summary.classified}</strong><span>{t('studioDashboard.media.classified', 'Classified')}</span></div>
        <div className="sd-media-kpi"><strong>{summary.embeddingsGenerated}</strong><span>{t('studioDashboard.media.embeddings', 'Embeddings')}</span></div>
        <div className={`sd-media-kpi${summary.failed > 0 ? ' sd-media-kpi--danger' : ''}`}><strong>{summary.failed}</strong><span>{t('studioDashboard.media.failed', 'Failed')}</span></div>
        <div className="sd-media-kpi"><strong>{summary.eventsProcessing}</strong><span>{t('studioDashboard.media.eventsProcessing', 'Events Processing')}</span></div>
      </div>
      {jobs.length ? (
        <div className="sd-media-jobs">
          {jobs.map((job) => (
            <div className="sd-media-job-row" key={job.eventId}>
              <div className="sd-media-job-row__head">
                <strong>{job.eventName}</strong>
                <TaskStatusBadge status={job.status === 'failed' ? 'cancelled' : job.status === 'completed' ? 'completed' : 'in_progress'} />
                {job.status === 'failed' ? (
                  <button type="button" className="text-button" onClick={() => navigate('/studio-admin/media')}>
                    {t('studioDashboard.media.retry', 'Retry')}
                  </button>
                ) : null}
              </div>
              <div className="sd-media-job-row__metrics">
                <div><span>{t('studioDashboard.media.classification', 'Classification')}</span><ProgressBar value={job.classificationPercent} /></div>
                <div><span>{t('studioDashboard.media.embedding', 'Embeddings')}</span><ProgressBar value={job.embeddingPercent} /></div>
                <div><span>{t('studioDashboard.media.oneDrive', 'OneDrive Sync')}</span><ProgressBar value={job.oneDriveSyncPercent} /></div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.admin.mediaProcessing.emptyJobs', 'No event media is currently processing.')}</p>
      )}
    </section>
  );
}

function PerformanceSection({ t, performance, locale }) {
  const completedSeries = performance.completedPerDay.map((point) => ({
    label: new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(new Date(point.date)),
    shortLabel: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(new Date(point.date)),
    value: point.completed
  }));
  const statusSeries = Object.entries(performance.statusDistribution)
    .filter(([, total]) => total > 0)
    .map(([status, total]) => ({
      label: t(`studioDashboard.status.${status}`, status.replaceAll('_', ' ')),
      shortLabel: t(`studioDashboard.status.${status}`, status.replaceAll('_', ' ')).slice(0, 4),
      value: total,
      color: STATUS_CHART_COLOR[status] || 'var(--muted)'
    }));
  const typeSeries = performance.workByType
    .filter((entry) => entry.total > 0)
    .map((entry) => ({ label: TASK_TYPE_LABEL[entry.type] || entry.type, shortLabel: (TASK_TYPE_LABEL[entry.type] || entry.type).slice(0, 6), value: entry.total }));
  const { thisWeek, lastWeek } = performance.averageCompletionHours;
  const hoursDelta = thisWeek !== null && lastWeek ? Math.round(((thisWeek - lastWeek) / lastWeek) * 100) : null;

  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.admin.performance.title', 'Studio Performance')}</h2>
      </div>
      <div className="sd-grid-3">
        <div>
          <p className="sd-panel__subtitle">{t('studioDashboard.admin.performance.completedPerDay', 'Tasks completed (last 14 days)')}</p>
          {completedSeries.some((point) => point.value > 0) ? (
            <MiniBarChart data={completedSeries} ariaLabel={t('studioDashboard.admin.performance.completedPerDay', 'Tasks completed (last 14 days)')} />
          ) : <p className="sd-inline-empty">{t('studioDashboard.admin.performance.emptyCompleted', 'No completed tasks in this window yet.')}</p>}
        </div>
        <div>
          <p className="sd-panel__subtitle">{t('studioDashboard.admin.performance.statusDistribution', 'Task status distribution')}</p>
          {statusSeries.length ? (
            <MiniBarChart data={statusSeries} ariaLabel={t('studioDashboard.admin.performance.statusDistribution', 'Task status distribution')} />
          ) : <p className="sd-inline-empty">{t('studioDashboard.admin.performance.emptyStatus', 'No active tasks to distribute yet.')}</p>}
        </div>
        <div>
          <p className="sd-panel__subtitle">{t('studioDashboard.admin.performance.workByType', 'Work by request type')}</p>
          {typeSeries.length ? (
            <MiniBarChart data={typeSeries} ariaLabel={t('studioDashboard.admin.performance.workByType', 'Work by request type')} />
          ) : <p className="sd-inline-empty">{t('studioDashboard.admin.performance.emptyType', 'No categorized work yet.')}</p>}
        </div>
      </div>
      <div className="sd-completion-compare">
        <span>{t('studioDashboard.admin.performance.averageCompletion', 'Average completion time this week')}</span>
        <strong>{thisWeek !== null ? t('studioDashboard.admin.performance.hours', '{{hours}}h', { hours: thisWeek }) : '—'}</strong>
        {hoursDelta !== null ? (
          <span className={hoursDelta <= 0 ? 'sd-kpi-card__delta--up' : 'sd-kpi-card__delta--down'}>
            {hoursDelta > 0 ? '+' : ''}{hoursDelta}% {t('studioDashboard.kpi.vsLastWeek', 'vs last week')}
          </span>
        ) : null}
      </div>
    </section>
  );
}

function DeadlinesSection({ t, deadlines, navigate }) {
  const groups = [
    { key: 'today', label: t('studioDashboard.deadlines.today', 'Today'), items: deadlines.today },
    { key: 'tomorrow', label: t('studioDashboard.deadlines.tomorrow', 'Tomorrow'), items: deadlines.tomorrow },
    { key: 'thisWeek', label: t('studioDashboard.deadlines.thisWeek', 'This Week'), items: deadlines.thisWeek }
  ];
  const hasAny = groups.some((group) => group.items.length);

  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.admin.deadlines.title', 'Upcoming Deadlines')}</h2>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/calendar')}>
          {t('studioDashboard.admin.deadlines.viewCalendar', 'View Calendar')}
        </button>
      </div>
      {hasAny ? (
        <div className="sd-deadline-groups">
          {groups.filter((group) => group.items.length).map((group) => (
            <div className="sd-deadline-group" key={group.key}>
              <h4>{group.label}</h4>
              {group.items.map((item) => (
                <button type="button" className="sd-deadline-item" key={item.taskId} onClick={() => navigate(`/studio-admin/tasks?taskId=${item.taskId}`)}>
                  <span className="sd-deadline-item__time">{new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(item.dueDate))}</span>
                  <span className="sd-deadline-item__title">{item.title}</span>
                  <PriorityBadge priority={item.priority} />
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.admin.deadlines.empty', 'No deadlines in the next 7 days.')}</p>
      )}
    </section>
  );
}

function RecentMessagesSection({ t, messages, navigate }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.admin.messages.title', 'Recent Messages & Updates')}</h2>
      </div>
      {messages.length ? (
        <div className="sd-feed">
          {messages.map((message) => (
            <button type="button" className="sd-feed-item" key={message.id} onClick={() => navigate(`/studio-admin/tasks?taskId=${message.taskId}`)}>
              <span className="sd-feed-item__dot" />
              <p><strong>{message.senderName}</strong> — {message.eventName || message.taskTitle}<br />&ldquo;{message.message}&rdquo;</p>
              <time>{new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(message.createdAt))}</time>
            </button>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.admin.messages.empty', 'No recent messages from Account Managers.')}</p>
      )}
    </section>
  );
}

function RecentActivitySection({ t, activity }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.admin.activity.title', 'Recent Activity')}</h2>
      </div>
      {activity.length ? (
        <div className="sd-feed">
          {activity.map((item) => (
            <div className="sd-feed-item" key={item.id}>
              <span className="sd-feed-item__dot sd-feed-item__dot--read" />
              <p><strong>{item.actorName}</strong> {item.description}</p>
              <time>{new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(item.createdAt))}</time>
            </div>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.admin.activity.empty', 'No recent Studio activity yet.')}</p>
      )}
    </section>
  );
}

function QuickActionsSection({ t, navigate }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.admin.quickActions.title', 'Quick Actions')}</h2>
      </div>
      <div className="sd-quick-actions">
        <PermissionGate permission="studio.tasks.assign">
          <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/tasks/assign')}>{t('studioDashboard.admin.quickActions.assignTask', 'Assign Task')}</button>
        </PermissionGate>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/requests')}>{t('studioDashboard.admin.quickActions.reviewRequests', 'Review Incoming Requests')}</button>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/events')}>{t('studioDashboard.admin.quickActions.openEvents', 'Open Active Events')}</button>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/tasks?filter=overdue')}>{t('studioDashboard.admin.quickActions.viewOverdue', 'View Overdue Tasks')}</button>
        <PermissionGate permission="studio.team.manage">
          <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/team')}>{t('studioDashboard.admin.quickActions.manageTeam', 'Manage Studio Team')}</button>
        </PermissionGate>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/media')}>{t('studioDashboard.admin.quickActions.openMedia', 'Open Media Processing')}</button>
        <button type="button" className="secondary-button" onClick={() => navigate('/studio-admin/calendar')}>{t('studioDashboard.admin.quickActions.openCalendar', 'Open Calendar')}</button>
      </div>
    </section>
  );
}
