import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { AccountManagerLink, AccountManagerStatus, formatAccountManagerDate } from '../AccountManagerUi.jsx';

const defaultPageSize = 8;
const dayCounts = { '7d': 7, '30d': 30, '3m': 90, '6m': 180, year: 365 };

function priorityRank(priority) {
  return { urgent: 4, high: 3, normal: 2, low: 1 }[String(priority || '').toLowerCase()] || 0;
}

function defaultSort(left, right) {
  return Number(right.overdue) - Number(left.overdue)
    || priorityRank(right.priority) - priorityRank(left.priority)
    || String(left.deadline || '9999').localeCompare(String(right.deadline || '9999'))
    || String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''));
}

function WorkProgress({ item, t }) {
  return <div className="am-work-progress"><div><span>{t('accountManager.dashboard.stepProgress', { completed: item.completedSteps, total: item.totalSteps })}</span><strong>{Math.round((item.completedSteps / Math.max(1, item.totalSteps)) * 100)}%</strong></div><progress max={item.totalSteps} value={item.completedSteps}>{item.completedSteps}/{item.totalSteps}</progress></div>;
}

function WorkAction({ item, t }) {
  return <AccountManagerLink to={item.action?.href || `/account-manager/events/${encodeURIComponent(item.eventId)}`} className="am-table-action">{t(`accountManager.dashboard.rowActions.${item.action?.type || 'view_event'}`)}</AccountManagerLink>;
}

function ActiveWorkMobileCard({ item, t }) {
  return <article className="am-work-mobile-card"><header><div><span>{item.clientName}</span><h4>{item.eventName}</h4></div><AccountManagerStatus value={item.status} /></header><dl><div><dt>{t('accountManager.dashboard.currentStage')}</dt><dd>{t(`accountManager.dashboard.stages.${item.stage}`)}</dd></div><div><dt>{t('accountManager.dashboard.responsiblePerson')}</dt><dd>{item.responsible?.name || '—'}</dd></div><div><dt>{t('accountManager.labels.deadline')}</dt><dd>{formatAccountManagerDate(item.deadline)}</dd></div><div><dt>{t('accountManager.labels.priority')}</dt><dd>{t(`accountManager.priority.${String(item.priority || 'normal').toUpperCase()}`)}</dd></div></dl><WorkProgress item={item} t={t} /><WorkAction item={item} t={t} /></article>;
}

export function ActiveWorkTable({ items = [], filters, selectedStatus, onStatusChange, initialTab = 'active', requestedTab }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [tab, setTab] = useState(initialTab);
  const [priority, setPriority] = useState('');
  const [sort, setSort] = useState('priority');
  const [page, setPage] = useState(1);

  useEffect(() => { if (selectedStatus) setTab('active'); }, [selectedStatus]);
  useEffect(() => { if (requestedTab?.tab) setTab(requestedTab.tab); }, [requestedTab]);
  useEffect(() => { setPage(1); }, [filters, priority, selectedStatus, sort, tab]);

  const rows = useMemo(() => {
    const days = dayCounts[filters.range] || 180;
    const cutoff = Date.now() - (days * 24 * 60 * 60 * 1000);
    const needle = String(filters.search || '').trim().toLowerCase();
    return items.filter((item) => {
      const categoryMatches = tab === 'active'
        ? ['active', 'needs_attention'].includes(item.category)
        : item.category === tab;
      const date = Date.parse(item.updatedAt || item.deadline || item.eventDate || '');
      return categoryMatches
        && (!needle || `${item.clientName || ''} ${item.eventName || ''}`.toLowerCase().includes(needle))
        && (!filters.clientId || String(item.clientId) === String(filters.clientId))
        && (!filters.eventId || String(item.eventId) === String(filters.eventId))
        && (!selectedStatus || item.stage === selectedStatus)
        && (!priority || String(item.priority).toLowerCase() === priority)
        && (!Number.isFinite(date) || date >= cutoff);
    }).sort(sort === 'latest'
      ? (left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))
      : sort === 'deadline'
        ? (left, right) => String(left.deadline || '9999').localeCompare(String(right.deadline || '9999'))
        : defaultSort);
  }, [filters, items, priority, selectedStatus, sort, tab]);

  const pages = Math.max(1, Math.ceil(rows.length / defaultPageSize));
  const visible = rows.slice((page - 1) * defaultPageSize, page * defaultPageSize);

  function activateRow(event, item) {
    if (event.key === 'Enter' && event.target === event.currentTarget) navigate(item.action?.href || `/account-manager/events/${encodeURIComponent(item.eventId)}`);
  }

  return <section className="am-dashboard-card am-active-work" aria-labelledby="am-active-work-title">
    <header className="am-dashboard-card__header am-active-work__header"><div><p className="eyebrow">{t('accountManager.dashboard.deliveryDesk')}</p><h3 id="am-active-work-title">{t('accountManager.dashboard.activeWork')}</h3></div><div className="am-table-controls"><label><span className="sr-only">{t('accountManager.labels.priority')}</span><select value={priority} onChange={(event) => setPriority(event.target.value)}><option value="">{t('accountManager.dashboard.allPriorities')}</option>{['urgent', 'high', 'normal', 'low'].map((value) => <option key={value} value={value}>{t(`accountManager.priority.${value.toUpperCase()}`)}</option>)}</select></label><label><span className="sr-only">{t('accountManager.dashboard.sortBy')}</span><select value={sort} onChange={(event) => setSort(event.target.value)}><option value="priority">{t('accountManager.dashboard.sortPriority')}</option><option value="deadline">{t('accountManager.dashboard.sortDeadline')}</option><option value="latest">{t('accountManager.dashboard.sortLatest')}</option></select></label></div></header>
    <div className="am-work-tabs" role="tablist" aria-label={t('accountManager.dashboard.workViews')}>{['active', 'needs_attention', 'completed'].map((value) => <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'is-active' : ''} onClick={() => setTab(value)}>{t(`accountManager.dashboard.tabs.${value}`)}<span>{items.filter((item) => value === 'active' ? ['active', 'needs_attention'].includes(item.category) : item.category === value).length}</span></button>)}<label className="am-secondary-filter"><span className="sr-only">{t('accountManager.dashboard.otherRecords')}</span><select value={['cancelled', 'archived'].includes(tab) ? tab : ''} onChange={(event) => event.target.value && setTab(event.target.value)}><option value="">{t('accountManager.dashboard.otherRecords')}</option><option value="cancelled">{t('accountManager.tasks.cancelled')}</option><option value="archived">{t('accountManager.tasks.archived')}</option></select></label>{selectedStatus ? <button className="am-clear-filter" type="button" onClick={() => onStatusChange?.('')}>{t('accountManager.dashboard.clearStatusFilter')}</button> : null}</div>
    {!visible.length ? <div className="am-table-empty"><h4>{t('accountManager.dashboard.noActiveWork')}</h4><p>{t('accountManager.dashboard.noActiveWorkMessage')}</p>{!items.length ? <AccountManagerLink to="/account-manager/clients?create=event" className="primary-button">{t('accountManager.actions.createEvent')}</AccountManagerLink> : null}</div> : <>
      <div className="am-work-table-wrap"><table className="am-work-table"><thead><tr><th>{t('accountManager.labels.client')}</th><th>{t('accountManager.labels.event')}</th><th>{t('accountManager.dashboard.currentStage')}</th><th>{t('accountManager.dashboard.responsiblePerson')}</th><th>{t('accountManager.dashboard.progress')}</th><th>{t('accountManager.labels.priority')}</th><th>{t('accountManager.labels.deadline')}</th><th>{t('accountManager.labels.status')}</th><th>{t('accountManager.labels.actions')}</th></tr></thead><tbody>{visible.map((item) => <tr key={item.id} tabIndex="0" onKeyDown={(event) => activateRow(event, item)}><td><strong>{item.clientName || '—'}</strong></td><td><span>{item.eventName}</span><small>{formatAccountManagerDate(item.eventDate)}</small></td><td><span className="am-stage-label">{t(`accountManager.dashboard.stages.${item.stage}`)}</span></td><td><div className="am-table-person"><span>{item.responsible?.initials || '—'}</span><div><strong>{item.responsible?.name || '—'}</strong><small>{item.responsible?.roleLabel || ''}</small></div></div></td><td><WorkProgress item={item} t={t} /></td><td><span className={`am-priority am-priority--${String(item.priority).toLowerCase()}`}>{t(`accountManager.priority.${String(item.priority || 'normal').toUpperCase()}`)}</span></td><td className={item.overdue ? 'is-overdue' : ''}>{formatAccountManagerDate(item.deadline)}{item.overdue ? <small>{t('accountManager.status.OVERDUE')}</small> : null}</td><td><AccountManagerStatus value={item.status} /></td><td><WorkAction item={item} t={t} /></td></tr>)}</tbody></table></div>
      <div className="am-work-mobile-list">{visible.map((item) => <ActiveWorkMobileCard key={item.id} item={item} t={t} />)}</div>
      {pages > 1 ? <nav className="am-pagination" aria-label={t('accountManager.dashboard.pagination')}><button type="button" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>{t('accountManager.dashboard.previous')}</button><span>{t('accountManager.dashboard.pageCount', { page, pages })}</span><button type="button" disabled={page === pages} onClick={() => setPage((value) => value + 1)}>{t('accountManager.dashboard.next')}</button></nav> : null}
    </>}
  </section>;
}
