import { useCallback, useEffect, useMemo, useState } from 'react';
import { getSystemLogDetails, getSystemLogExportUrl, getSystemLogSummary, getSystemLogs } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

const FILTERS = [
  ['level', 'Level', ['', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'CRITICAL']],
  ['service', 'Service', ['', 'api', 'auth', 'database', 'worker', 'storage', 'ai', 'integration']],
  ['category', 'Category', ['', 'API_ERROR', 'SERVER_ERROR', 'AUTHENTICATION', 'SECURITY', 'DATABASE_ERROR', 'POSTGRESQL_ERROR', 'INTEGRATION_FAILURE', 'WORKER_ERROR', 'QUEUE_ERROR', 'AI_ERROR', 'YOLO_ERROR', 'EMBEDDING_ERROR', 'SEARCH_ERROR', 'NOTIFICATION_ERROR', 'SCHEDULED_JOB_ERROR']],
  ['integration', 'Integration', ['', 'Microsoft Graph', 'OneDrive', 'Email']],
];

function dateTime(value) { return value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)) : '—'; }
function userLabel(log) { return log.userName || log.userId || 'System'; }
function detailsJson(value) { return JSON.stringify(value || {}, null, 2); }

export function SystemLogsPage() {
  const [filters, setFilters] = useState(() => ({ page: 1, pageSize: 50, jobId: new URLSearchParams(window.location.search).get('jobId') || '' }));
  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [logsResponse, summaryResponse] = await Promise.all([getSystemLogs(filters), getSystemLogSummary()]);
      setResult(logsResponse.data); setSummary(summaryResponse.data);
    } catch (requestError) { setError(requestError.message); }
    finally { setLoading(false); }
  }, [filters]);

  useEffect(() => { load(); }, [load]);

  const updateFilter = (key, value) => setFilters((previous) => ({ ...previous, [key]: value, page: 1 }));
  const pagination = result?.pagination;
  const metrics = useMemo(() => [
    ['Errors today', summary?.errorsToday ?? '—', 'danger'],
    ['Warnings today', summary?.warningsToday ?? '—', 'warning'],
    ['Critical errors', summary?.criticalErrors ?? '—', 'danger'],
    ['Failed integrations', summary?.failedIntegrations ?? '—', 'warning'],
    ['Failed background jobs', summary?.failedBackgroundJobs ?? '—', 'danger'],
  ], [summary]);
  const exportUrl = useMemo(() => {
    const query = new URLSearchParams(Object.entries(filters).filter(([key, value]) => key !== 'page' && key !== 'pageSize' && value !== undefined && value !== null && String(value).trim() !== '')).toString();
    return getSystemLogExportUrl(Object.fromEntries(new URLSearchParams(query)));
  }, [filters]);

  async function openDetails(logId) {
    setDetailsLoading(true);
    try { const response = await getSystemLogDetails(logId); setSelected(response.data); }
    catch (requestError) { setError(requestError.message); }
    finally { setDetailsLoading(false); }
  }

  return <section className="portal-page system-logs-page">
    <div className="portal-page__intro portal-page__intro--glass">
      <p className="eyebrow">Super Admin / IT</p><h2>System Logs</h2>
      <p>UTC operational telemetry. Sensitive technical details are restricted to Super Admin IT.</p>
    </div>
    <div className="system-logs-metrics">{metrics.map(([label, value, tone]) => <article className={`system-log-metric system-log-metric--${tone}`} key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
    <div className="system-logs-security">
      <strong>Recent authentication &amp; security issues</strong>
      {(summary?.recentSecurityIssues || []).length ? <span>{summary.recentSecurityIssues.map((item) => `${item.action} · ${dateTime(item.timestamp)}`).join(' | ')}</span> : <span>No recent issues.</span>}
    </div>
    <form className="system-log-filters" onSubmit={(event) => { event.preventDefault(); updateFilter('page', 1); }}>
      <input aria-label="Search logs" placeholder="Search ID, request, job, user, event, message" value={filters.search || ''} onChange={(event) => updateFilter('search', event.target.value)} />
      <input aria-label="From date (UTC)" type="datetime-local" value={(filters.from || '').slice(0, 16)} onChange={(event) => updateFilter('from', event.target.value ? `${event.target.value}:00.000Z` : '')} />
      <input aria-label="To date (UTC)" type="datetime-local" value={(filters.to || '').slice(0, 16)} onChange={(event) => updateFilter('to', event.target.value ? `${event.target.value}:00.000Z` : '')} />
      {FILTERS.map(([key, label, options]) => <select aria-label={label} key={key} value={filters[key] || ''} onChange={(event) => updateFilter(key, event.target.value)}>{options.map((option) => <option key={option} value={option}>{option || `All ${label}s`}</option>)}</select>)}
      <input aria-label="User" placeholder="User" value={filters.user || ''} onChange={(event) => updateFilter('user', event.target.value)} />
      <input aria-label="Event ID" placeholder="Event ID" value={filters.eventId || ''} onChange={(event) => updateFilter('eventId', event.target.value)} />
      <input aria-label="Job ID" placeholder="Job ID" value={filters.jobId || ''} onChange={(event) => updateFilter('jobId', event.target.value)} />
      <input aria-label="Request ID" placeholder="Request ID" value={filters.requestId || ''} onChange={(event) => updateFilter('requestId', event.target.value)} />
      <input aria-label="HTTP status" type="number" placeholder="HTTP status" value={filters.statusCode || ''} onChange={(event) => updateFilter('statusCode', event.target.value)} />
      <button className="secondary-button" type="button" onClick={() => setFilters({ page: 1, pageSize: 50 })}>Reset</button>
      <a className="secondary-button" href={exportUrl}>Export filtered JSON</a>
    </form>
    {loading ? <LoadingState label="Loading paginated system logs" /> : error ? <EmptyState title="Unable to load logs" message={error} /> : !result?.items?.length ? <EmptyState title="No matching log entries" message="Try widening the date range or removing a filter." /> : <>
      <div className="portal-table-wrap"><table className="portal-table system-logs-table"><thead><tr>{['Timestamp', 'Level', 'Service', 'Category', 'Action', 'User', 'Event', 'Message', 'Request ID', 'Status'].map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{result.items.map((log) => <tr key={log.logId} tabIndex="0" role="button" onClick={() => openDetails(log.logId)} onKeyDown={(event) => { if (event.key === 'Enter') openDetails(log.logId); }}><td>{dateTime(log.timestamp)}</td><td><span className={`system-log-level system-log-level--${log.level.toLowerCase()}`}>{log.level}</span></td><td>{log.service}</td><td>{log.category}</td><td>{log.action}</td><td>{userLabel(log)}</td><td>{log.eventId || '—'}</td><td title={log.message}>{log.message}</td><td>{log.requestId || '—'}</td><td>{log.statusCode || '—'}</td></tr>)}</tbody></table></div>
      <div className="system-log-pagination"><span>{pagination.total} matching logs · page {pagination.page} of {Math.max(1, pagination.totalPages)}</span><button className="secondary-button" disabled={pagination.page <= 1} onClick={() => setFilters((previous) => ({ ...previous, page: pagination.page - 1 }))}>Previous</button><button className="secondary-button" disabled={pagination.page >= pagination.totalPages} onClick={() => setFilters((previous) => ({ ...previous, page: pagination.page + 1 }))}>Next</button></div>
    </>}
    {(selected || detailsLoading) && <aside className="system-log-details" aria-label="System log details"><button className="secondary-button" onClick={() => setSelected(null)}>Close</button>{detailsLoading ? <LoadingState label="Loading sensitive details" /> : <><h3>{selected.level} · {selected.logId}</h3><dl>{[['Timestamp', dateTime(selected.timestamp)], ['Category', selected.category], ['Service', selected.service], ['Action', selected.action], ['User', `${userLabel(selected)}${selected.userRole ? ` (${selected.userRole})` : ''}`], ['Event', selected.eventId], ['Task', selected.taskId], ['Job', selected.jobId], ['Request / correlation', `${selected.requestId || '—'} / ${selected.correlationId || '—'}`], ['HTTP', `${selected.method || '—'} ${selected.endpoint || ''} ${selected.statusCode || ''}`], ['Worker', selected.workerName], ['Integration', selected.integrationName], ['Environment', selected.environment], ['Message', selected.message], ['Sanitized error', selected.errorMessage]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{selected.stackTrace && <><h4>Sanitized stack trace</h4><pre>{selected.stackTrace}</pre></>}<h4>Metadata</h4><pre>{detailsJson(selected.metadata)}</pre></>}</aside>}
  </section>;
}
