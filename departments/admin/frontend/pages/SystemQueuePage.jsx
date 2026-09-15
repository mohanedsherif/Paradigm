import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cancelSystemQueueJob, getSystemQueue, getSystemQueueJob, getSystemQueueSummary, retrySystemQueueJob } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

const statusOptions = ['', 'QUEUED', 'SCHEDULED', 'PROCESSING', 'RETRYING', 'COMPLETED', 'FAILED', 'CANCELLED'];
const queueOptions = ['', 'automation', 'media-processing', 'onedrive-organization'];
const stamp = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)) : '—';
const duration = (milliseconds) => milliseconds == null ? '—' : milliseconds < 1000 ? `${milliseconds}ms` : `${(milliseconds / 1000).toFixed(1)}s`;

export function SystemQueuePage() {
  const { t } = useTranslation();
  const [filters, setFilters] = useState({ page: 1, pageSize: 50 });
  const [queue, setQueue] = useState(null);
  const [summary, setSummary] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageLoading, setPageLoading] = useState(false);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState('');
  const firstLoad = useRef(true);
  const queueRef = useRef(null);

  const load = useCallback(async ({ refreshSummary = false } = {}) => {
    const initialLoad = !queueRef.current;
    if (initialLoad) setLoading(true);
    else setPageLoading(true);
    setError('');
    try {
      const jobsRequest = getSystemQueue(filters);
      const healthRequest = (refreshSummary || !summary) ? getSystemQueueSummary() : null;
      const [jobs, health] = await Promise.all([jobsRequest, healthRequest]);
      queueRef.current = jobs.data;
      setQueue(jobs.data);
      if (health) setSummary(health.data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (initialLoad) setLoading(false);
      else setPageLoading(false);
    }
  }, [filters, summary]);

  useEffect(() => {
    const initial = firstLoad.current;
    firstLoad.current = false;
    load({ refreshSummary: initial });
  }, [load]);

  const filter = (key, value) => setFilters((previous) => ({ ...previous, [key]: value, page: 1 }));
  const changePage = (page) => {
    setPageLoading(true);
    setFilters((previous) => ({ ...previous, page }));
  };

  async function details(jobId) {
    try {
      setSelected((previous) => previous ? previous : { loading: true });
      const response = await getSystemQueueJob(jobId);
      setSelected(response.data);
    } catch (requestError) {
      setError(requestError.message);
      setSelected(null);
    }
  }

  async function action(kind, job) {
    const confirmMessage = kind === 'retry' ? t('admin.queue.confirmRetry') : t('admin.queue.confirmCancel');
    if (!window.confirm(confirmMessage)) return;
    setActionId(job.jobId);
    try {
      const response = kind === 'retry' ? await retrySystemQueueJob(job.jobId) : await cancelSystemQueueJob(job.jobId);
      setSelected(response.data);
      await load({ refreshSummary: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setActionId('');
    }
  }

  const metrics = [
    [t('admin.queue.metrics.processingNow'), summary?.processingNow], [t('admin.queue.metrics.queued'), summary?.queuedJobs],
    [t('admin.queue.metrics.completedToday'), summary?.completedToday], [t('admin.queue.metrics.failedToday'), summary?.failedToday],
    [t('admin.queue.metrics.retrying'), summary?.retrying], [t('admin.queue.metrics.avgProcessing'), duration(summary?.averageProcessingMs)],
    [t('admin.queue.metrics.activeWorkers'), summary?.activeWorkers], [t('admin.queue.metrics.unhealthyWorkers'), summary?.unhealthyWorkers]
  ];

  const columns = [t('admin.queue.table.jobId'), t('admin.queue.table.jobType'), t('admin.queue.table.queue'), t('admin.queue.table.relatedEvent'), t('admin.queue.table.requestedBy'), t('admin.queue.table.status'), t('admin.queue.table.progress'), t('admin.queue.table.worker'), t('admin.queue.table.attempts'), t('admin.queue.table.created'), t('admin.queue.table.duration'), t('admin.queue.table.actions')];

  return <section className="portal-page system-queue-page" aria-busy={pageLoading}>
    <div className="portal-page__intro portal-page__intro--glass"><p className="eyebrow">{t('admin.queue.eyebrow')}</p><h2>{t('admin.queue.title')}</h2><p>{t('admin.queue.description')}</p></div>
    <div className="system-queue-metrics">{metrics.map(([label, value]) => <article key={label}><span>{label}</span><strong>{value ?? '—'}</strong></article>)}</div>
    <div className="system-queue-workers"><strong>{t('admin.queue.workers.heading')}</strong>{summary?.workers?.length ? summary.workers.map((worker) => <span key={`${worker.workerName}:${worker.workerId}`}><b className={`system-queue-worker--${worker.status.toLowerCase()}`}>{worker.status}</b> {t('admin.queue.workers.summary', { workerName: worker.workerName, currentJobs: worker.currentJobs, completedJobs: worker.completedJobs, failedJobs: worker.failedJobs, heartbeat: stamp(worker.lastHeartbeat) })}</span>) : <span>{t('admin.queue.workers.none')}</span>}</div>
    <form className="system-queue-filters" onSubmit={(event) => event.preventDefault()}>
      <input placeholder={t('admin.queue.filters.searchPlaceholder')} value={filters.search || ''} onChange={(event) => filter('search', event.target.value)} />
      <select value={filters.status || ''} onChange={(event) => filter('status', event.target.value)}>{statusOptions.map((option) => <option key={option} value={option}>{option || t('admin.queue.filters.allStatuses')}</option>)}</select>
      <select value={filters.queue || ''} onChange={(event) => filter('queue', event.target.value)}>{queueOptions.map((option) => <option key={option} value={option}>{option || t('admin.queue.filters.allQueues')}</option>)}</select>
      <input placeholder={t('admin.queue.filters.jobType')} value={filters.jobType || ''} onChange={(event) => filter('jobType', event.target.value)} />
      <input aria-label={t('admin.queue.filters.createdDate')} type="date" value={filters.date || ''} onChange={(event) => filter('date', event.target.value)} />
      <input placeholder={t('admin.queue.filters.eventId')} value={filters.eventId || ''} onChange={(event) => filter('eventId', event.target.value)} />
      <input placeholder={t('admin.queue.filters.userId')} value={filters.user || ''} onChange={(event) => filter('user', event.target.value)} />
      <input placeholder={t('admin.queue.filters.worker')} value={filters.worker || ''} onChange={(event) => filter('worker', event.target.value)} />
      <label><input type="checkbox" checked={filters.failed === 'true'} onChange={(event) => filter('failed', event.target.checked ? 'true' : '')} /> {t('admin.queue.filters.failedOnly')}</label>
      <label><input type="checkbox" checked={filters.retrying === 'true'} onChange={(event) => filter('retrying', event.target.checked ? 'true' : '')} /> {t('admin.queue.filters.retryingOnly')}</label>
      <button className="secondary-button" type="button" onClick={() => setFilters({ page: 1, pageSize: 50 })}>{t('admin.queue.filters.reset')}</button>
    </form>
    {loading ? <LoadingState label={t('admin.queue.loading')} /> : error ? <EmptyState title={t('admin.queue.loadErrorTitle')} message={error} /> : !queue?.items?.length ? <EmptyState title={t('admin.queue.emptyTitle')} message={t('admin.queue.emptyMessage')} /> : <>
      <div className={`portal-table-wrap ${pageLoading ? 'system-queue-table--loading' : ''}`}>
        <table className="portal-table system-queue-table">
          <thead><tr>{columns.map((label) => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{queue.items.map((job) => <tr key={job.jobId} onClick={() => details(job.jobId)}><td>{job.jobId}</td><td>{job.jobType}</td><td>{job.queueName}</td><td>{job.metadata?.eventId || job.entityId || '—'}</td><td>{job.userId || t('admin.queue.requestedBySystem')}</td><td><span className={`system-queue-status system-queue-status--${job.status.toLowerCase()}`}>{job.isStuck ? t('admin.queue.statusStuck', { status: job.status }) : job.status}</span></td><td>{job.progress}%</td><td>{job.workerName || '—'}</td><td>{job.attempts}/{job.maxAttempts}</td><td>{stamp(job.createdAt)}</td><td>{duration(job.durationMs)}</td><td onClick={(event) => event.stopPropagation()}>{['FAILED', 'CANCELLED', 'RETRYING'].includes(job.status) ? <button className="secondary-button" disabled={actionId === job.jobId} onClick={() => action('retry', job)}>{t('admin.queue.retry')}</button> : null}{['QUEUED', 'SCHEDULED', 'RETRYING'].includes(job.status) ? <button className="secondary-button" disabled={actionId === job.jobId} onClick={() => action('cancel', job)}>{t('admin.queue.cancel')}</button> : null}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="system-queue-pagination">
        <span>{t('admin.queue.pagination.summary', { total: queue.pagination.total, page: queue.pagination.page, totalPages: Math.max(1, queue.pagination.totalPages) })}</span>
        {pageLoading ? <span className="system-queue-pagination__loading" role="status"><i aria-hidden="true" />{t('admin.queue.pagination.loadingMore')}</span> : null}
        <button className="secondary-button" disabled={pageLoading || queue.pagination.page <= 1} onClick={() => changePage(queue.pagination.page - 1)}>{pageLoading ? t('admin.queue.pagination.loadingEllipsis') : t('admin.queue.pagination.previous')}</button>
        <button className="secondary-button" disabled={pageLoading || queue.pagination.page >= queue.pagination.totalPages} onClick={() => changePage(queue.pagination.page + 1)}>{pageLoading ? t('admin.queue.pagination.loadingEllipsis') : t('admin.queue.pagination.next')}</button>
      </div>
    </>}
    {selected && <aside className="system-queue-details"><button className="secondary-button" onClick={() => setSelected(null)}>{t('admin.common.close')}</button>{selected.loading ? <LoadingState label={t('admin.queue.details.loading')} /> : <><h3>{selected.jobId}</h3><dl>{[[t('admin.queue.details.status'), selected.status], [t('admin.queue.details.queue'), selected.queueName], [t('admin.queue.details.type'), selected.jobType], [t('admin.queue.details.created'), stamp(selected.createdAt)], [t('admin.queue.details.scheduled'), stamp(selected.scheduledAt)], [t('admin.queue.details.started'), stamp(selected.startedAt)], [t('admin.queue.details.completed'), stamp(selected.completedAt)], [t('admin.queue.details.worker'), t('admin.queue.details.workerValue', { workerName: selected.workerName || '—', workerId: selected.workerId || '—' })], [t('admin.queue.details.progress'), t('admin.queue.details.progressValue', { progress: selected.progress })], [t('admin.queue.details.attempts'), t('admin.queue.details.attemptsValue', { attempts: selected.attempts, maxAttempts: selected.maxAttempts })], [t('admin.queue.details.nextRetry'), stamp(selected.nextRetryAt)], [t('admin.queue.details.correlationId'), selected.correlationId], [t('admin.queue.details.sanitizedError'), selected.sanitizedError]].filter(([, value]) => value && value !== '—').map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><h4>{t('admin.queue.details.lifecycleTitle')}</h4><pre>{JSON.stringify(selected.lifecycle || [], null, 2)}</pre><h4>{t('admin.queue.details.relatedLogsTitle')}</h4><a className="secondary-button" href={`/super-admin/system/logs?jobId=${encodeURIComponent(selected.id)}`}>{t('admin.queue.details.openFilteredLogs')}</a>{selected.logs?.length ? <ul>{selected.logs.map((log) => <li key={log.logId}>{stamp(log.timestamp)} · {log.level} · {log.message}</li>)}</ul> : <p>{t('admin.queue.details.noRelatedLogs')}</p>}<h4>{t('admin.queue.details.metadataTitle')}</h4><pre>{JSON.stringify(selected.metadata || {}, null, 2)}</pre></>}</aside>}
  </section>;
}
