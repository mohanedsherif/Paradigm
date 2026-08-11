import { useCallback, useEffect, useRef, useState } from 'react';
import { cancelSystemQueueJob, getSystemQueue, getSystemQueueJob, getSystemQueueSummary, retrySystemQueueJob } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

const statusOptions = ['', 'QUEUED', 'SCHEDULED', 'PROCESSING', 'RETRYING', 'COMPLETED', 'FAILED', 'CANCELLED'];
const queueOptions = ['', 'automation', 'media-processing', 'onedrive-organization'];
const stamp = (value) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)) : '—';
const duration = (milliseconds) => milliseconds == null ? '—' : milliseconds < 1000 ? `${milliseconds}ms` : `${(milliseconds / 1000).toFixed(1)}s`;

export function SystemQueuePage() {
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
    const description = kind === 'retry' ? 'retry this failed job' : 'cancel this queued job';
    if (!window.confirm(`Confirm: ${description}?`)) return;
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
    ['Processing now', summary?.processingNow], ['Queued', summary?.queuedJobs], ['Completed today', summary?.completedToday], ['Failed today', summary?.failedToday],
    ['Retrying', summary?.retrying], ['Avg processing', duration(summary?.averageProcessingMs)], ['Active workers', summary?.activeWorkers], ['Unhealthy workers', summary?.unhealthyWorkers]
  ];

  return <section className="portal-page system-queue-page" aria-busy={pageLoading}>
    <div className="portal-page__intro portal-page__intro--glass"><p className="eyebrow">Super Admin / IT</p><h2>Central Processing Queue</h2><p>Cross-platform background processing health. Times shown in UTC.</p></div>
    <div className="system-queue-metrics">{metrics.map(([label, value]) => <article key={label}><span>{label}</span><strong>{value ?? '—'}</strong></article>)}</div>
    <div className="system-queue-workers"><strong>Worker health</strong>{summary?.workers?.length ? summary.workers.map((worker) => <span key={`${worker.workerName}:${worker.workerId}`}><b className={`system-queue-worker--${worker.status.toLowerCase()}`}>{worker.status}</b> {worker.workerName} · {worker.currentJobs} active · {worker.completedJobs} completed · {worker.failedJobs} failed · last heartbeat {stamp(worker.lastHeartbeat)}</span>) : <span>No worker heartbeat has been received.</span>}</div>
    <form className="system-queue-filters" onSubmit={(event) => event.preventDefault()}>
      <input placeholder="Search job, event, user, task, file, correlation ID" value={filters.search || ''} onChange={(event) => filter('search', event.target.value)} />
      <select value={filters.status || ''} onChange={(event) => filter('status', event.target.value)}>{statusOptions.map((option) => <option key={option} value={option}>{option || 'All statuses'}</option>)}</select>
      <select value={filters.queue || ''} onChange={(event) => filter('queue', event.target.value)}>{queueOptions.map((option) => <option key={option} value={option}>{option || 'All queues'}</option>)}</select>
      <input placeholder="Job type" value={filters.jobType || ''} onChange={(event) => filter('jobType', event.target.value)} />
      <input aria-label="Created date" type="date" value={filters.date || ''} onChange={(event) => filter('date', event.target.value)} />
      <input placeholder="Event ID" value={filters.eventId || ''} onChange={(event) => filter('eventId', event.target.value)} />
      <input placeholder="User ID" value={filters.user || ''} onChange={(event) => filter('user', event.target.value)} />
      <input placeholder="Worker" value={filters.worker || ''} onChange={(event) => filter('worker', event.target.value)} />
      <label><input type="checkbox" checked={filters.failed === 'true'} onChange={(event) => filter('failed', event.target.checked ? 'true' : '')} /> Failed only</label>
      <label><input type="checkbox" checked={filters.retrying === 'true'} onChange={(event) => filter('retrying', event.target.checked ? 'true' : '')} /> Retrying only</label>
      <button className="secondary-button" type="button" onClick={() => setFilters({ page: 1, pageSize: 50 })}>Reset</button>
    </form>
    {loading ? <LoadingState label="Loading paginated processing queue" /> : error ? <EmptyState title="Unable to load processing queue" message={error} /> : !queue?.items?.length ? <EmptyState title="No matching jobs" message="No queue jobs match these filters." /> : <>
      <div className={`portal-table-wrap ${pageLoading ? 'system-queue-table--loading' : ''}`}>
        <table className="portal-table system-queue-table">
          <thead><tr>{['Job ID', 'Job Type', 'Queue', 'Related Event', 'Requested By', 'Status', 'Progress', 'Worker', 'Attempts', 'Created', 'Duration', 'Actions'].map((label) => <th key={label}>{label}</th>)}</tr></thead>
          <tbody>{queue.items.map((job) => <tr key={job.jobId} onClick={() => details(job.jobId)}><td>{job.jobId}</td><td>{job.jobType}</td><td>{job.queueName}</td><td>{job.metadata?.eventId || job.entityId || '—'}</td><td>{job.userId || 'System'}</td><td><span className={`system-queue-status system-queue-status--${job.status.toLowerCase()}`}>{job.status}{job.isStuck ? ' · STUCK' : ''}</span></td><td>{job.progress}%</td><td>{job.workerName || '—'}</td><td>{job.attempts}/{job.maxAttempts}</td><td>{stamp(job.createdAt)}</td><td>{duration(job.durationMs)}</td><td onClick={(event) => event.stopPropagation()}>{['FAILED', 'CANCELLED', 'RETRYING'].includes(job.status) ? <button className="secondary-button" disabled={actionId === job.jobId} onClick={() => action('retry', job)}>Retry</button> : null}{['QUEUED', 'SCHEDULED', 'RETRYING'].includes(job.status) ? <button className="secondary-button" disabled={actionId === job.jobId} onClick={() => action('cancel', job)}>Cancel</button> : null}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="system-queue-pagination">
        <span>{queue.pagination.total} jobs · page {queue.pagination.page} of {Math.max(1, queue.pagination.totalPages)}</span>
        {pageLoading ? <span className="system-queue-pagination__loading" role="status"><i aria-hidden="true" />Loading queue…</span> : null}
        <button className="secondary-button" disabled={pageLoading || queue.pagination.page <= 1} onClick={() => changePage(queue.pagination.page - 1)}>{pageLoading ? 'Loading…' : 'Previous'}</button>
        <button className="secondary-button" disabled={pageLoading || queue.pagination.page >= queue.pagination.totalPages} onClick={() => changePage(queue.pagination.page + 1)}>{pageLoading ? 'Loading…' : 'Next'}</button>
      </div>
    </>}
    {selected && <aside className="system-queue-details"><button className="secondary-button" onClick={() => setSelected(null)}>Close</button>{selected.loading ? <LoadingState label="Loading job details" /> : <><h3>{selected.jobId}</h3><dl>{[['Status', selected.status], ['Queue', selected.queueName], ['Type', selected.jobType], ['Created', stamp(selected.createdAt)], ['Scheduled', stamp(selected.scheduledAt)], ['Started', stamp(selected.startedAt)], ['Completed', stamp(selected.completedAt)], ['Worker', `${selected.workerName || '—'} / ${selected.workerId || '—'}`], ['Progress', `${selected.progress}%`], ['Attempts', `${selected.attempts}/${selected.maxAttempts}`], ['Next retry', stamp(selected.nextRetryAt)], ['Correlation ID', selected.correlationId], ['Sanitized error', selected.sanitizedError]].filter(([, value]) => value && value !== '—').map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><h4>Lifecycle</h4><pre>{JSON.stringify(selected.lifecycle || [], null, 2)}</pre><h4>Related System Logs</h4><a className="secondary-button" href={`/super-admin/system/logs?jobId=${encodeURIComponent(selected.id)}`}>Open filtered System Logs</a>{selected.logs?.length ? <ul>{selected.logs.map((log) => <li key={log.logId}>{stamp(log.timestamp)} · {log.level} · {log.message}</li>)}</ul> : <p>No related system logs.</p>}<h4>Metadata</h4><pre>{JSON.stringify(selected.metadata || {}, null, 2)}</pre></>}</aside>}
  </section>;
}
