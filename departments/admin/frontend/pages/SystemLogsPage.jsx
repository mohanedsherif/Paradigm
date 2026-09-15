import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getSystemLogDetails, getSystemLogExportUrl, getSystemLogSummary, getSystemLogs } from '@shared/services/api.js';
import { EmptyState } from '@shared/components/shared/EmptyState.jsx';
import { LoadingState } from '@shared/components/shared/LoadingState.jsx';

function dateTime(value) { return value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC' }).format(new Date(value)) : '—'; }

export function SystemLogsPage() {
  const { t } = useTranslation();
  const [filters, setFilters] = useState(() => ({ page: 1, pageSize: 50, jobId: new URLSearchParams(window.location.search).get('jobId') || '' }));
  const [result, setResult] = useState(null);
  const [summary, setSummary] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [error, setError] = useState('');

  const FILTERS = useMemo(() => [
    ['level', t('admin.logs.filters.level'), t('admin.logs.filters.allLevels'), ['', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'CRITICAL']],
    ['service', t('admin.logs.filters.service'), t('admin.logs.filters.allServices'), ['', 'api', 'auth', 'database', 'worker', 'storage', 'ai', 'integration']],
    ['category', t('admin.logs.filters.category'), t('admin.logs.filters.allCategories'), ['', 'API_ERROR', 'SERVER_ERROR', 'AUTHENTICATION', 'SECURITY', 'DATABASE_ERROR', 'POSTGRESQL_ERROR', 'INTEGRATION_FAILURE', 'WORKER_ERROR', 'QUEUE_ERROR', 'AI_ERROR', 'YOLO_ERROR', 'EMBEDDING_ERROR', 'SEARCH_ERROR', 'NOTIFICATION_ERROR', 'SCHEDULED_JOB_ERROR']],
    ['integration', t('admin.logs.filters.integration'), t('admin.logs.filters.allIntegrations'), ['', 'Microsoft Graph', 'OneDrive', 'Email']],
  ], [t]);

  const userLabel = useCallback((log) => log.userName || log.userId || t('admin.logs.userSystem'), [t]);
  function detailsJson(value) { return JSON.stringify(value || {}, null, 2); }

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
    [t('admin.logs.metrics.errorsToday'), summary?.errorsToday ?? '—', 'danger'],
    [t('admin.logs.metrics.warningsToday'), summary?.warningsToday ?? '—', 'warning'],
    [t('admin.logs.metrics.criticalErrors'), summary?.criticalErrors ?? '—', 'danger'],
    [t('admin.logs.metrics.failedIntegrations'), summary?.failedIntegrations ?? '—', 'warning'],
    [t('admin.logs.metrics.failedBackgroundJobs'), summary?.failedBackgroundJobs ?? '—', 'danger'],
  ], [summary, t]);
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

  const columns = [t('admin.logs.table.timestamp'), t('admin.logs.table.level'), t('admin.logs.table.service'), t('admin.logs.table.category'), t('admin.logs.table.action'), t('admin.logs.table.user'), t('admin.logs.table.event'), t('admin.logs.table.message'), t('admin.logs.table.requestId'), t('admin.logs.table.status')];

  return <section className="portal-page system-logs-page">
    <div className="portal-page__intro portal-page__intro--glass">
      <p className="eyebrow">{t('admin.logs.eyebrow')}</p><h2>{t('admin.logs.title')}</h2>
      <p>{t('admin.logs.description')}</p>
    </div>
    <div className="system-logs-metrics">{metrics.map(([label, value, tone]) => <article className={`system-log-metric system-log-metric--${tone}`} key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
    <div className="system-logs-security">
      <strong>{t('admin.logs.security.heading')}</strong>
      {(summary?.recentSecurityIssues || []).length ? <span>{summary.recentSecurityIssues.map((item) => t('admin.logs.security.entry', { action: item.action, timestamp: dateTime(item.timestamp) })).join(' | ')}</span> : <span>{t('admin.logs.security.none')}</span>}
    </div>
    <form className="system-log-filters" onSubmit={(event) => { event.preventDefault(); updateFilter('page', 1); }}>
      <input aria-label={t('admin.logs.filters.search')} placeholder={t('admin.logs.filters.searchPlaceholder')} value={filters.search || ''} onChange={(event) => updateFilter('search', event.target.value)} />
      <input aria-label={t('admin.logs.filters.fromDate')} type="datetime-local" value={(filters.from || '').slice(0, 16)} onChange={(event) => updateFilter('from', event.target.value ? `${event.target.value}:00.000Z` : '')} />
      <input aria-label={t('admin.logs.filters.toDate')} type="datetime-local" value={(filters.to || '').slice(0, 16)} onChange={(event) => updateFilter('to', event.target.value ? `${event.target.value}:00.000Z` : '')} />
      {FILTERS.map(([key, label, allLabel, options]) => <select aria-label={label} key={key} value={filters[key] || ''} onChange={(event) => updateFilter(key, event.target.value)}>{options.map((option) => <option key={option} value={option}>{option || allLabel}</option>)}</select>)}
      <input aria-label={t('admin.logs.filters.user')} placeholder={t('admin.logs.filters.user')} value={filters.user || ''} onChange={(event) => updateFilter('user', event.target.value)} />
      <input aria-label={t('admin.logs.filters.eventId')} placeholder={t('admin.logs.filters.eventId')} value={filters.eventId || ''} onChange={(event) => updateFilter('eventId', event.target.value)} />
      <input aria-label={t('admin.logs.filters.jobId')} placeholder={t('admin.logs.filters.jobId')} value={filters.jobId || ''} onChange={(event) => updateFilter('jobId', event.target.value)} />
      <input aria-label={t('admin.logs.filters.requestId')} placeholder={t('admin.logs.filters.requestId')} value={filters.requestId || ''} onChange={(event) => updateFilter('requestId', event.target.value)} />
      <input aria-label={t('admin.logs.filters.statusCode')} type="number" placeholder={t('admin.logs.filters.statusCode')} value={filters.statusCode || ''} onChange={(event) => updateFilter('statusCode', event.target.value)} />
      <button className="secondary-button" type="button" onClick={() => setFilters({ page: 1, pageSize: 50 })}>{t('admin.logs.filters.reset')}</button>
      <a className="secondary-button" href={exportUrl}>{t('admin.logs.filters.exportJson')}</a>
    </form>
    {loading ? <LoadingState label={t('admin.logs.loading')} /> : error ? <EmptyState title={t('admin.logs.loadErrorTitle')} message={error} /> : !result?.items?.length ? <EmptyState title={t('admin.logs.emptyTitle')} message={t('admin.logs.emptyMessage')} /> : <>
      <div className="portal-table-wrap"><table className="portal-table system-logs-table"><thead><tr>{columns.map((label) => <th key={label}>{label}</th>)}</tr></thead><tbody>{result.items.map((log) => <tr key={log.logId} tabIndex="0" role="button" onClick={() => openDetails(log.logId)} onKeyDown={(event) => { if (event.key === 'Enter') openDetails(log.logId); }}><td>{dateTime(log.timestamp)}</td><td><span className={`system-log-level system-log-level--${log.level.toLowerCase()}`}>{log.level}</span></td><td>{log.service}</td><td>{log.category}</td><td>{log.action}</td><td>{userLabel(log)}</td><td>{log.eventId || '—'}</td><td title={log.message}>{log.message}</td><td>{log.requestId || '—'}</td><td>{log.statusCode || '—'}</td></tr>)}</tbody></table></div>
      <div className="system-log-pagination"><span>{t('admin.logs.pagination.summary', { total: pagination.total, page: pagination.page, totalPages: Math.max(1, pagination.totalPages) })}</span><button className="secondary-button" disabled={pagination.page <= 1} onClick={() => setFilters((previous) => ({ ...previous, page: pagination.page - 1 }))}>{t('admin.logs.pagination.previous')}</button><button className="secondary-button" disabled={pagination.page >= pagination.totalPages} onClick={() => setFilters((previous) => ({ ...previous, page: pagination.page + 1 }))}>{t('admin.logs.pagination.next')}</button></div>
    </>}
    {(selected || detailsLoading) && <aside className="system-log-details" aria-label={t('admin.logs.details.ariaLabel')}><button className="secondary-button" onClick={() => setSelected(null)}>{t('admin.common.close')}</button>{detailsLoading ? <LoadingState label={t('admin.logs.details.loading')} /> : <><h3>{t('admin.logs.details.heading', { level: selected.level, logId: selected.logId })}</h3><dl>{[[t('admin.logs.details.timestamp'), dateTime(selected.timestamp)], [t('admin.logs.details.category'), selected.category], [t('admin.logs.details.service'), selected.service], [t('admin.logs.details.action'), selected.action], [t('admin.logs.details.user'), selected.userRole ? t('admin.logs.details.userWithRole', { user: userLabel(selected), role: selected.userRole }) : userLabel(selected)], [t('admin.logs.details.event'), selected.eventId], [t('admin.logs.details.task'), selected.taskId], [t('admin.logs.details.job'), selected.jobId], [t('admin.logs.details.requestCorrelation'), t('admin.logs.details.requestCorrelationValue', { requestId: selected.requestId || '—', correlationId: selected.correlationId || '—' })], [t('admin.logs.details.http'), `${selected.method || '—'} ${selected.endpoint || ''} ${selected.statusCode || ''}`], [t('admin.logs.details.worker'), selected.workerName], [t('admin.logs.details.integration'), selected.integrationName], [t('admin.logs.details.environment'), selected.environment], [t('admin.logs.details.message'), selected.message], [t('admin.logs.details.sanitizedError'), selected.errorMessage]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{selected.stackTrace && <><h4>{t('admin.logs.details.stackTraceTitle')}</h4><pre>{selected.stackTrace}</pre></>}<h4>{t('admin.logs.details.metadataTitle')}</h4><pre>{detailsJson(selected.metadata)}</pre></>}</aside>}
  </section>;
}
