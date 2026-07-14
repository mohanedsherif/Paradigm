import { useTranslation } from 'react-i18next';
import { AccountManagerLink, formatAccountManagerDate, userHasAccountManagerPermission } from '../AccountManagerUi.jsx';

function DashboardIcon({ name }) {
  const paths = {
    clients: <><circle cx="8" cy="8" r="3" /><circle cx="17" cy="9" r="2.5" /><path d="M3 20c0-4 2-7 5-7s5 3 5 7M14 14c3-1 6 1 7 5" /></>,
    events: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18M8 14h3M8 17h7" /></>,
    packages: <><path d="m4 7 8-4 8 4-8 4-8-4Z" /><path d="m4 7v10l8 4 8-4V7M12 11v10" /></>,
    requests: <><path d="M5 3h10l4 4v14H5zM14 3v5h5" /><path d="M8 12h8M8 16h6" /></>,
    deliveries: <><path d="M3 7h12v10H3zM15 10h3l3 3v4h-6z" /><circle cx="7" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></>,
    photo: <><rect x="3" y="5" width="18" height="15" rx="3" /><circle cx="9" cy="11" r="2" /><path d="m21 16-5-5-8 8" /></>,
    alert: <><path d="M12 3 2.5 20h19L12 3Z" /><path d="M12 9v5M12 17h.01" /></>,
    task: <><path d="M9 5h11M9 12h11M9 19h11M3 5l2 2 3-4M3 12l2 2 3-4M3 19l2 2 3-4" /></>,
    studio: <><path d="M4 20V8l8-5 8 5v12M9 20v-6h6v6" /><path d="M8 9h.01M12 9h.01M16 9h.01" /></>,
    upload: <><path d="M12 16V4M7 9l5-5 5 5M4 20h16" /></>,
  };
  return <svg className="am-dashboard-icon" aria-hidden="true" viewBox="0 0 24 24">{paths[name] || paths.task}</svg>;
}

export function AccountManagerProfileCard({ profile, metrics }) {
  const { t } = useTranslation();
  const portfolio = [
    ['activeClients', metrics.activeClients],
    ['activeEvents', metrics.activeEvents],
    ['packagesWaitingReview', metrics.packagesWaitingReview],
    ['openStudioRequests', metrics.openStudioRequests],
    ['openPhotoUpdates', metrics.openPhotoUpdates],
    ['proposalsInProgress', metrics.proposalsInProgress],
  ];
  return <section className="am-profile-card" aria-labelledby="am-profile-name">
    <div className="am-profile-card__brand">
      <div className="am-profile-avatar">{profile.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : <span>{profile.initials || 'AM'}</span>}<i aria-label={t(`accountManager.status.${String(profile.availability || 'available').toUpperCase()}`)} /></div>
      <div><p className="eyebrow">{t('accountManager.dashboard.portfolio')}</p><h3 id="am-profile-name">{profile.name}</h3><span>{profile.roleLabel || t('accountManager.dashboard.accountManagerRole')}</span></div>
    </div>
    <div className="am-profile-card__details">
      <dl><div><dt>{t('accountManager.labels.department')}</dt><dd>{t(`accountManager.departments.${profile.department}`, { defaultValue: profile.department })}</dd></div><div><dt>{t('accountManager.labels.email')}</dt><dd dir="ltr">{profile.email}</dd></div>{profile.phoneExtension ? <div><dt>{t('accountManager.labels.phoneExtension')}</dt><dd>{profile.phoneExtension}</dd></div> : null}<div><dt>{t('accountManager.labels.availability')}</dt><dd><span className="am-availability">{t(`accountManager.status.${String(profile.availability || 'available').toUpperCase()}`)}</span></dd></div></dl>
      <ul className="am-portfolio-list">{portfolio.map(([key, value]) => <li key={key}><span>{t(`accountManager.dashboard.metrics.${key}`)}</span><strong>{value ?? 0}</strong></li>)}</ul>
      <div className="am-profile-card__actions"><AccountManagerLink to="/account-manager/tasks" className="secondary-button">{t('accountManager.dashboard.openMyTasks')}</AccountManagerLink></div>
    </div>
  </section>;
}

export function DashboardMetricRow({ metrics }) {
  const { t } = useTranslation();
  const items = [
    { key: 'activeEvents', icon: 'events', path: '/account-manager/clients' },
    { key: 'packagesWaitingReview', icon: 'packages', path: '/account-manager/packages' },
    { key: 'openStudioRequests', icon: 'requests', path: '/account-manager/studio-requests' },
    { key: 'deliveriesThisWeek', icon: 'deliveries', path: '/account-manager/clients' },
  ];
  return <section className="am-metric-row" aria-label={t('accountManager.dashboard.summaryMetrics')}>{items.map((item) => <article className="am-metric-card" key={item.key}><span className="am-metric-card__icon"><DashboardIcon name={item.icon} /></span><div><span>{t(`accountManager.dashboard.metrics.${item.key}`)}</span><strong>{metrics[item.key] ?? 0}</strong></div><AccountManagerLink to={item.path} className="am-card-link"><span className="sr-only">{t(`accountManager.dashboard.metrics.${item.key}`)}</span>→</AccountManagerLink></article>)}</section>;
}

export function DashboardQuickActions({ user }) {
  const { t } = useTranslation();
  const actions = [
    { permission: 'account_manager.events.create', label: 'createEvent', icon: 'events', path: '/account-manager/clients?create=event' },
    { permission: 'account_manager.studio_requests.create', label: 'createStudioRequest', icon: 'studio', path: '/account-manager/studio-requests/new' },
    { permission: 'account_manager.photographer_uploads.create', label: 'uploadPhotographerImages', icon: 'upload', path: '/account-manager/photographer-uploads' },
    { permission: 'account_manager.packages.view', label: 'reviewPublishedPackage', icon: 'packages', path: '/account-manager/packages' },
  ].filter((item) => userHasAccountManagerPermission(user, item.permission)).slice(0, 4);
  if (!actions.length) return null;
  return <section className="am-quick-actions" aria-labelledby="am-quick-actions-title"><header><div><p className="eyebrow">{t('accountManager.dashboard.shortcuts')}</p><h3 id="am-quick-actions-title">{t('accountManager.dashboard.quickActions')}</h3></div></header><div>{actions.map((item) => <AccountManagerLink key={item.label} to={item.path} className="am-quick-action"><DashboardIcon name={item.icon} /><span>{t(`accountManager.actions.${item.label}`)}</span></AccountManagerLink>)}</div></section>;
}

export function AttentionSummary({ items, onViewAll }) {
  const { t } = useTranslation();
  if (!items.length) return null;
  return <section className="am-attention" aria-labelledby="am-attention-title">
    <span className="am-attention__icon"><DashboardIcon name="alert" /></span>
    <div className="am-attention__content"><header><div><p className="eyebrow">{t('accountManager.dashboard.actionRequired')}</p><h3 id="am-attention-title">{t('accountManager.dashboard.attentionCount', { count: items.length })}</h3></div><button className="text-button" type="button" onClick={onViewAll}>{t('accountManager.dashboard.viewAll')}</button></header><ul>{items.slice(0, 3).map((item) => <li key={`${item.type}-${item.resourceId || item.id}`}><AccountManagerLink to={item.href}><strong>{item.title}</strong><span>{t(`accountManager.dashboard.attentionTypes.${item.type}`)}{item.deadline ? ` · ${formatAccountManagerDate(item.deadline)}` : ''}</span></AccountManagerLink></li>)}</ul></div>
  </section>;
}

export function ResponsiblePeople({ people, canViewTeam }) {
  const { t } = useTranslation();
  if (!people.length) return null;
  return <section className="am-responsibility" aria-labelledby="am-responsibility-title"><header className="am-dashboard-card__header"><div><p className="eyebrow">{t('accountManager.dashboard.ownership')}</p><h3 id="am-responsibility-title">{t('accountManager.dashboard.responsibility')}</h3></div>{canViewTeam ? <AccountManagerLink to="/account-manager/team">{t('accountManager.dashboard.viewTeam')}</AccountManagerLink> : null}</header><div className="am-responsibility__grid">{people.slice(0, 2).map((person) => <article className="am-person-card" key={person.id}><div className="am-person-avatar">{person.avatarUrl ? <img src={person.avatarUrl} alt="" /> : person.initials}</div><div><strong>{person.name}</strong><span>{person.roleLabel}</span><small>{t('accountManager.dashboard.activeItemCount', { count: person.activeItems })}{person.attentionItems ? ` · ${t('accountManager.dashboard.attentionItemCount', { count: person.attentionItems })}` : ''}</small></div><AccountManagerLink to={person.href} className="text-button">{t('accountManager.actions.open')}</AccountManagerLink></article>)}</div></section>;
}

export function DashboardFilters({ filters, options, onChange, onReset }) {
  const { t } = useTranslation();
  const events = options.events?.filter((event) => !filters.clientId || String(event.clientId) === String(filters.clientId)) || [];
  return <section className="am-dashboard-filters" aria-labelledby="am-filters-title"><header><div><p className="eyebrow">{t('accountManager.dashboard.workspace')}</p><h3 id="am-filters-title">{t('accountManager.dashboard.filters')}</h3></div><button type="button" className="text-button" onClick={onReset}>{t('accountManager.dashboard.resetFilters')}</button></header><div className="am-dashboard-filters__grid"><label><span>{t('accountManager.labels.search')}</span><input type="search" value={filters.search} placeholder={t('accountManager.dashboard.searchPlaceholder')} onChange={(event) => onChange({ search: event.target.value })} /></label><label><span>{t('accountManager.dashboard.dateRange')}</span><select value={filters.range} onChange={(event) => onChange({ range: event.target.value })}>{['7d', '30d', '3m', '6m', 'year'].map((range) => <option value={range} key={range}>{t(`accountManager.dashboard.ranges.${range}`)}</option>)}</select></label><label><span>{t('accountManager.labels.client')}</span><select value={filters.clientId} onChange={(event) => onChange({ clientId: event.target.value, eventId: '' })}><option value="">{t('accountManager.dashboard.allClients')}</option>{options.clients?.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label><label><span>{t('accountManager.labels.event')}</span><select value={filters.eventId} onChange={(event) => onChange({ eventId: event.target.value })}><option value="">{t('accountManager.dashboard.allEvents')}</option>{events.map((event) => <option key={event.id} value={event.id}>{event.name}</option>)}</select></label></div></section>;
}

export function DashboardSkeleton() {
  return <div className="am-dashboard-skeleton" aria-label="Loading dashboard" aria-busy="true"><div className="am-skeleton am-skeleton--profile" /><div className="am-skeleton am-skeleton--chart" /><div className="am-skeleton am-skeleton--metric" /><div className="am-skeleton am-skeleton--metric" /><div className="am-skeleton am-skeleton--metric" /><div className="am-skeleton am-skeleton--metric" /><div className="am-skeleton am-skeleton--table" /><div className="am-skeleton am-skeleton--donut" /></div>;
}

export function DashboardErrorState({ message, retry }) {
  const { t } = useTranslation();
  return <section className="am-dashboard-error" role="alert"><DashboardIcon name="alert" /><h3>{t('accountManager.dashboard.loadError')}</h3><p>{message}</p><button type="button" className="primary-button" onClick={retry}>{t('accountManager.actions.retry')}</button></section>;
}
