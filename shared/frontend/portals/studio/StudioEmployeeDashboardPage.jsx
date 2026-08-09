import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useAuth } from '../../auth/AuthProvider.jsx';
import { useDashboardData } from '../../hooks/useDashboardData.js';
import { LoadingState } from '../../components/shared/LoadingState.jsx';
import { ErrorState } from '../../components/shared/ErrorState.jsx';
import { EmptyState } from '../../components/shared/EmptyState.jsx';
import { TaskStatusBadge } from '../../components/shared/TaskStatusBadge.jsx';
import { PriorityBadge } from '../../components/shared/PriorityBadge.jsx';
import { ProgressBar } from '../../components/shared/ProgressBar.jsx';
import { postPortalResource } from '../../services/api.js';

function greetingKey() {
  const hour = new Date().getHours();
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

export function StudioEmployeeDashboardPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const navigate = useNavigate();
  const locale = i18n.resolvedLanguage?.startsWith('ar') ? 'ar-EG' : 'en';
  const { data, loading, error, refresh } = useDashboardData('studio');

  const dateLabel = useMemo(() => new Intl.DateTimeFormat(locale, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date()), [locale]);

  if (loading) return <LoadingState label={t('studioDashboard.employee.loading', 'Loading your dashboard...')} />;
  if (error) return <ErrorState message={error.message} onRetry={refresh} />;
  if (!data) return null;

  const { summary, currentTask, priorityQueue, changesRequested, myEvents, mediaJobs, upcomingDeadlines, notifications, announcements, recentActivity } = data;

  const changesCount = changesRequested.length;
  const summarySentence = t('studioDashboard.employee.summarySentence', {
    defaultValue: 'You have {{activeTasks}} active tasks. {{dueToday}} are due today and {{changes}} request is waiting for your review.',
    activeTasks: summary.activeTasks,
    dueToday: summary.dueToday,
    changes: changesCount
  });

  async function markNotificationRead(notificationId) {
    await postPortalResource(`studio/notifications/${notificationId}/read`);
    refresh();
  }

  async function markAnnouncementRead(announcementId) {
    await postPortalResource(`studio/announcements/${announcementId}/read`);
    refresh();
  }

  return (
    <section className="sd-page">
      <header className="sd-header">
        <div className="sd-header__greeting">
          <h1>{t(`studioDashboard.greeting.${greetingKey()}`, { defaultValue: 'Good day', name: user?.name || '' })}</h1>
          <div className="sd-header__meta">
            <span>{dateLabel}</span>
          </div>
        </div>
        <p className="sd-summary-banner sd-header__summary">{summarySentence}</p>
      </header>

      <div className="sd-kpi-grid">
        <KpiRow t={t} summary={summary} changesCount={changesCount} navigate={navigate} />
      </div>

      {currentTask ? <CurrentTaskCard t={t} task={currentTask} navigate={navigate} /> : null}

      <WorkQueueSection t={t} tasks={priorityQueue} navigate={navigate} locale={locale} />

      <ChangesRequestedSection t={t} items={changesRequested} navigate={navigate} />

      <MyEventsSection t={t} events={myEvents} navigate={navigate} locale={locale} />

      {mediaJobs.length ? <MyMediaJobsSection t={t} jobs={mediaJobs} navigate={navigate} /> : null}

      <div className="sd-grid-2">
        <DeadlinesSection t={t} deadlines={upcomingDeadlines} navigate={navigate} />
        <NotificationsSection t={t} notifications={notifications} onMarkRead={markNotificationRead} navigate={navigate} />
      </div>

      <AnnouncementsSection t={t} announcements={announcements} onMarkRead={markAnnouncementRead} />

      <RecentActivitySection t={t} activity={recentActivity} />
    </section>
  );
}

function KpiRow({ t, summary, changesCount, navigate }) {
  return (
    <>
      <button type="button" className="sd-kpi-card sd-kpi-card--interactive" onClick={() => navigate('/studio/tasks')}>
        <div className="sd-kpi-card__top"><span className="sd-kpi-card__label">{t('studioDashboard.kpi.myActiveTasks', 'My Active Tasks')}</span></div>
        <strong className="sd-kpi-card__value">{summary.activeTasks}</strong>
      </button>
      <button type="button" className={`sd-kpi-card sd-kpi-card--interactive${summary.dueToday > 0 ? ' sd-kpi-card--warning' : ''}`} onClick={() => navigate('/studio/tasks?filter=due_today')}>
        <div className="sd-kpi-card__top"><span className="sd-kpi-card__label">{t('studioDashboard.kpi.dueToday', 'Due Today')}</span></div>
        <strong className="sd-kpi-card__value">{summary.dueToday}</strong>
      </button>
      <button type="button" className={`sd-kpi-card sd-kpi-card--interactive${summary.overdue > 0 ? ' sd-kpi-card--danger' : ''}`} onClick={() => navigate('/studio/tasks?filter=overdue')}>
        <div className="sd-kpi-card__top"><span className="sd-kpi-card__label">{t('studioDashboard.kpi.overdue', 'Overdue')}</span></div>
        <strong className="sd-kpi-card__value">{summary.overdue}</strong>
      </button>
      <button type="button" className="sd-kpi-card sd-kpi-card--interactive" onClick={() => navigate('/studio/tasks?filter=ready_for_review')}>
        <div className="sd-kpi-card__top"><span className="sd-kpi-card__label">{t('studioDashboard.kpi.waitingForReview', 'Waiting for Review')}</span></div>
        <strong className="sd-kpi-card__value">{summary.inReview}</strong>
      </button>
      <button type="button" className={`sd-kpi-card sd-kpi-card--interactive${changesCount > 0 ? ' sd-kpi-card--warning' : ''}`} onClick={() => navigate('/studio/tasks?filter=changes_requested')}>
        <div className="sd-kpi-card__top"><span className="sd-kpi-card__label">{t('studioDashboard.kpi.changesRequested', 'Changes Requested')}</span></div>
        <strong className="sd-kpi-card__value">{summary.changesRequested}</strong>
      </button>
      <button type="button" className="sd-kpi-card sd-kpi-card--interactive" onClick={() => navigate('/studio/tasks?filter=completed')}>
        <div className="sd-kpi-card__top"><span className="sd-kpi-card__label">{t('studioDashboard.kpi.completedThisWeek', 'Completed This Week')}</span></div>
        <strong className="sd-kpi-card__value">{summary.completedThisWeek}</strong>
      </button>
    </>
  );
}

function CurrentTaskCard({ t, task, navigate }) {
  const completedItems = task.checklist.filter((item) => item.isCompleted).length;
  return (
    <section className="sd-current-task">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.currentTask.title', 'Currently Working On')}</h2>
        <TaskStatusBadge status={task.status} />
      </div>
      <div>
        <strong>{task.eventName}</strong>
        <p className="sd-panel__subtitle">{task.title}</p>
      </div>
      <div className="sd-current-task__meta">
        <span>{t('studioDashboard.employee.currentTask.started', 'Started')}: {task.startedAt ? new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(task.startedAt)) : '—'}</span>
        <span>{t('studioDashboard.employee.currentTask.deadline', 'Deadline')}: {task.dueDate ? new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(task.dueDate)) : '—'}</span>
        {task.checklist.length ? <span>{t('studioDashboard.employee.currentTask.checklist', '{{done}} / {{total}} checklist items', { done: completedItems, total: task.checklist.length })}</span> : null}
      </div>
      <ProgressBar value={task.progressPercentage} label={t('studioDashboard.employee.currentTask.progress', 'Progress')} />
      <div className="sd-current-task__actions">
        <button type="button" className="primary-button" onClick={() => navigate(`/studio/tasks?taskId=${task.id}`)}>
          {t('studioDashboard.employee.currentTask.continue', 'Continue Task')}
        </button>
        {task.oneDriveFolderUrl ? (
          <a className="secondary-button" href={task.oneDriveFolderUrl} target="_blank" rel="noreferrer">
            {t('studioDashboard.employee.currentTask.openFiles', 'Open Files')}
          </a>
        ) : null}
        <button type="button" className="secondary-button" onClick={() => navigate(`/studio/tasks?taskId=${task.id}`)}>
          {t('studioDashboard.employee.currentTask.openConversation', 'Open Conversation')}
        </button>
      </div>
    </section>
  );
}

function WorkQueueSection({ t, tasks, navigate, locale }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <div>
          <h2 className="sd-panel__title">{t('studioDashboard.employee.workQueue.title', 'My Work Queue')}</h2>
          <p className="sd-panel__subtitle">{t('studioDashboard.employee.workQueue.subtitle', 'Sorted by what needs you first: overdue, due today, high priority, then changes requested.')}</p>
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
                <th>{t('studioDashboard.table.priority', 'Priority')}</th>
                <th>{t('studioDashboard.table.deadline', 'Deadline')}</th>
                <th>{t('studioDashboard.table.status', 'Status')}</th>
                <th>{t('studioDashboard.table.progress', 'Progress')}</th>
                <th>{t('studioDashboard.table.accountManager', 'Account Manager')}</th>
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
                    <td><PriorityBadge priority={task.priority} /></td>
                    <td>{task.dueDate ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(task.dueDate)) : '—'}</td>
                    <td><TaskStatusBadge status={task.status} /></td>
                    <td><ProgressBar value={task.progressPercentage} /></td>
                    <td>{task.accountManagerName}</td>
                    <td>
                      <button type="button" className="text-button" onClick={() => navigate(`/studio/tasks?taskId=${task.id}`)}>
                        {task.status === 'in_progress' ? t('studioDashboard.table.continueWork', 'Continue Work') : t('studioDashboard.table.openTask', 'Open Task')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title={t('studioDashboard.employee.workQueue.emptyTitle', 'Your queue is clear')} message={t('studioDashboard.employee.workQueue.emptyMessage', 'No active tasks right now. New assignments will show up here.')} />
      )}
    </section>
  );
}

function ChangesRequestedSection({ t, items, navigate }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.changesRequested.title', 'Changes Requested')}</h2>
      </div>
      {items.length ? (
        <div className="sd-workload-list">
          {items.map(({ task, requestedBy, note, requestedAt }) => (
            <div className="sd-changes-card" key={task.id}>
              <div className="sd-panel__header">
                <strong>{task.title}</strong>
                <button type="button" className="text-button" onClick={() => navigate(`/studio/tasks?taskId=${task.id}`)}>
                  {t('studioDashboard.employee.changesRequested.view', 'View Changes')}
                </button>
              </div>
              <div className="sd-changes-card__meta">
                <span>{t('studioDashboard.employee.changesRequested.requestedBy', 'Requested by')}: {requestedBy || '—'}</span>
                <span>{requestedAt ? new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(requestedAt)) : ''}</span>
                {task.dueDate ? <span>{t('studioDashboard.table.deadline', 'Deadline')}: {new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(task.dueDate))}</span> : null}
              </div>
              {note ? <blockquote>&ldquo;{note}&rdquo;</blockquote> : null}
            </div>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.employee.changesRequested.empty', 'No changes have been requested on your work.')}</p>
      )}
    </section>
  );
}

function MyEventsSection({ t, events, navigate, locale }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.myEvents.title', 'My Events')}</h2>
      </div>
      {events.length ? (
        <div className="sd-event-grid">
          {events.map((event) => (
            <button type="button" className="sd-event-card" key={event.id} onClick={() => navigate(`/studio/tasks?eventId=${event.id}`)}>
              <h4>{event.name}</h4>
              <div className="sd-event-card__meta">
                <span>{event.clientName}</span>
                <span>{event.accountManagerName}</span>
              </div>
              <div className="sd-event-card__stats">
                <div><span>{t('studioDashboard.event.myTasks', 'My Tasks')}</span><strong>{event.myCompletedTasks} / {event.myTotalTasks}</strong></div>
                <div>
                  <span>{t('studioDashboard.event.progress', 'Event Progress')}</span>
                  <strong>{event.totalTasks ? `${Math.round((event.completedTasks / event.totalTasks) * 100)}%` : '—'}</strong>
                </div>
                <div><span>{t('studioDashboard.event.nextDeadline', 'Next Deadline')}</span><strong>{event.nextDeadline ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(event.nextDeadline)) : '—'}</strong></div>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState title={t('studioDashboard.employee.myEvents.emptyTitle', 'No assigned events yet')} message={t('studioDashboard.employee.myEvents.emptyMessage', 'Events you have tasks on will show up here.')} />
      )}
    </section>
  );
}

function MyMediaJobsSection({ t, jobs, navigate }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.mediaJobs.title', 'My Media Jobs')}</h2>
      </div>
      <div className="sd-media-jobs">
        {jobs.map((job) => (
          <div className="sd-media-job-row" key={job.eventId}>
            <div className="sd-media-job-row__head">
              <button type="button" className="text-button" onClick={() => navigate(`/studio/media?eventId=${job.eventId}`)}>
                <strong>{job.eventName}</strong>
              </button>
              <TaskStatusBadge status={job.status === 'failed' ? 'cancelled' : job.status === 'completed' ? 'completed' : 'in_progress'} />
            </div>
            <div className="sd-media-job-row__metrics">
              <div><span>{t('studioDashboard.media.classification', 'Classification')}</span><ProgressBar value={job.classificationPercent} /></div>
              <div><span>{t('studioDashboard.media.embedding', 'Embeddings')}</span><ProgressBar value={job.embeddingPercent} /></div>
              <div><span>{t('studioDashboard.media.oneDrive', 'OneDrive Sync')}</span><ProgressBar value={job.oneDriveSyncPercent} /></div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function DeadlinesSection({ t, deadlines, navigate }) {
  const groups = [
    { key: 'today', label: t('studioDashboard.deadlines.today', 'Today'), items: deadlines.today },
    { key: 'tomorrow', label: t('studioDashboard.deadlines.tomorrow', 'Tomorrow'), items: deadlines.tomorrow },
    { key: 'thisWeek', label: t('studioDashboard.deadlines.thisWeek', 'Next 7 Days'), items: deadlines.thisWeek }
  ];
  const hasAny = groups.some((group) => group.items.length);

  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.deadlines.title', 'Upcoming Deadlines')}</h2>
      </div>
      {hasAny ? (
        <div className="sd-deadline-groups">
          {groups.filter((group) => group.items.length).map((group) => (
            <div className="sd-deadline-group" key={group.key}>
              <h4>{group.label}</h4>
              {group.items.map((item) => (
                <button type="button" className="sd-deadline-item" key={item.taskId} onClick={() => navigate(`/studio/tasks?taskId=${item.taskId}`)}>
                  <span className="sd-deadline-item__time">{new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(item.dueDate))}</span>
                  <span className="sd-deadline-item__title">{item.title}</span>
                  <PriorityBadge priority={item.priority} />
                </button>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.employee.deadlines.empty', 'No deadlines in the next 7 days.')}</p>
      )}
    </section>
  );
}

function NotificationsSection({ t, notifications, onMarkRead, navigate }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.notifications.title', 'Notifications')}</h2>
      </div>
      {notifications.length ? (
        <div className="sd-feed">
          {notifications.slice(0, 8).map((notification) => (
            <div
              className="sd-feed-item"
              key={notification.id}
              role={notification.resourceType === 'task' ? 'button' : undefined}
              tabIndex={notification.resourceType === 'task' ? 0 : undefined}
              onClick={() => {
                if (!notification.readAt) onMarkRead(notification.id);
                if (notification.resourceType === 'task') navigate(`/studio/tasks?taskId=${notification.resourceId}`);
              }}
            >
              <span className={`sd-feed-item__dot${notification.readAt ? ' sd-feed-item__dot--read' : ''}`} />
              <p><strong>{notification.title}</strong><br />{notification.message}</p>
              <time>{new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(new Date(notification.createdAt))}</time>
            </div>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.employee.notifications.empty', 'No new notifications.')}</p>
      )}
    </section>
  );
}

function AnnouncementsSection({ t, announcements, onMarkRead }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.announcements.title', 'Studio Announcements')}</h2>
      </div>
      {announcements.length ? (
        <div className="sd-workload-list">
          {announcements.map((announcement) => (
            <div className={`sd-announcement${announcement.isRead ? '' : ' sd-announcement--unread'}`} key={announcement.id}>
              <div className="sd-announcement__head">
                <strong>{announcement.title}</strong>
                {!announcement.isRead ? (
                  <button type="button" className="text-button" onClick={() => onMarkRead(announcement.id)}>
                    {t('studioDashboard.employee.announcements.markRead', 'Mark as read')}
                  </button>
                ) : null}
              </div>
              <p>{announcement.message}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="sd-inline-empty">{t('studioDashboard.employee.announcements.empty', 'No announcements right now.')}</p>
      )}
    </section>
  );
}

function RecentActivitySection({ t, activity }) {
  return (
    <section className="sd-panel">
      <div className="sd-panel__header">
        <h2 className="sd-panel__title">{t('studioDashboard.employee.activity.title', 'Recent Activity')}</h2>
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
        <p className="sd-inline-empty">{t('studioDashboard.employee.activity.empty', 'No recent activity yet.')}</p>
      )}
    </section>
  );
}
