import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { deleteNotification, getNotifications, postNotificationAction } from '@shared/services/api.js';
import { resolveNotificationDestination } from '@shared/utils/notificationDestination.js';
import { EmptyState } from './EmptyState.jsx';
import { LoadingState } from './LoadingState.jsx';

const PAGE_SIZE = 20;
const TABS = ['all', 'unread', 'read'];
const CATEGORY_OPTIONS = [
  { value: '', label: 'All categories' },
  { value: 'PHOTOGRAPHY', label: 'Photography' },
  { value: 'ANNOUNCEMENT', label: 'Announcements' }
];
const PRIORITY_OPTIONS = ['', 'NORMAL', 'IMPORTANT', 'URGENT'];

export function NotificationsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);
  const [category, setCategory] = useState('');
  const [priority, setPriority] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [state, setState] = useState({ items: [], total: 0, loading: true, error: '' });
  const locale = i18n.resolvedLanguage || i18n.language || undefined;

  const load = useCallback(async () => {
    setState((previous) => ({ ...previous, loading: true, error: '' }));
    try {
      const { data } = await getNotifications({
        page,
        pageSize: PAGE_SIZE,
        ...(tab === 'unread' ? { unread: true } : tab === 'read' ? { unread: false } : {}),
        ...(category ? { category } : {}),
        ...(priority ? { priority } : {}),
        ...(dateFrom ? { dateFrom } : {})
      });
      setState({ items: data.items, total: data.total, loading: false, error: '' });
    } catch (error) {
      setState({ items: [], total: 0, loading: false, error: error.message });
    }
  }, [category, dateFrom, page, priority, tab]);

  useEffect(() => { void load(); }, [load]);

  const visible = state.items;

  async function toggleRead(item) {
    setState((previous) => ({ ...previous, items: previous.items.map((entry) => entry.id === item.id ? { ...entry, readAt: item.readAt ? null : new Date().toISOString() } : entry) }));
    try {
      await postNotificationAction(`${item.id}/${item.readAt ? 'unread' : 'read'}`);
    } catch {
      void load();
    }
  }

  async function markAll() {
    setState((previous) => ({ ...previous, items: previous.items.map((entry) => ({ ...entry, readAt: entry.readAt || new Date().toISOString() })) }));
    try {
      await postNotificationAction('read-all');
    } catch {
      void load();
    }
  }

  async function dismiss(item) {
    setState((previous) => ({ ...previous, items: previous.items.filter((entry) => entry.id !== item.id) }));
    try {
      await deleteNotification(item.id);
    } catch {
      void load();
    }
  }

  async function open(item) {
    try {
      const response = await postNotificationAction(`${item.id}/open`);
      if (!item.readAt) await toggleRead(item);
      navigate(resolveNotificationDestination(response.data || item));
    } catch {
      /* Authorization is revalidated server-side; keep the user on this page on denial. */
    }
  }

  const totalPages = Math.max(1, Math.ceil(state.total / PAGE_SIZE));

  return (
    <section className="portal-page notifications-page">
      <div className="portal-page__intro portal-page__intro--glass">
        <h2>{t('notifications.title')}</h2>
      </div>
      <div className="notifications-page__toolbar">
        <div className="notifications-page__tabs" role="tablist">
          {TABS.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={`notifications-page__tab ${tab === value ? 'notifications-page__tab--active' : ''}`}
              onClick={() => { setTab(value); setPage(1); }}
            >
              {t(`notifications.${value}Tab`)}
            </button>
          ))}
        </div>
        <button type="button" className="secondary-button" onClick={markAll}>{t('common.markAllRead')}</button>
      </div>
      <div className="notifications-page__filters" aria-label="Notification filters">
        <label>
          <span>Category</span>
          <select value={category} onChange={(event) => { setCategory(event.target.value); setPage(1); }}>
            {CATEGORY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label>
          <span>Priority</span>
          <select value={priority} onChange={(event) => { setPriority(event.target.value); setPage(1); }}>
            {PRIORITY_OPTIONS.map((value) => <option key={value || 'all'} value={value}>{value || 'All priorities'}</option>)}
          </select>
        </label>
        <label>
          <span>From date</span>
          <input type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setPage(1); }} />
        </label>
      </div>

      {state.loading ? <LoadingState label={t('common.loading')} /> : state.error ? <EmptyState title={t('resource.featureUnavailable', { defaultValue: 'Unable to load notifications' })} message={state.error} /> : !visible.length ? (
        <EmptyState title={t('notifications.empty')} message={tab === 'unread' ? t('notifications.emptyUnread') : tab === 'read' ? t('notifications.emptyRead') : ''} />
      ) : (
        <ul className="notifications-page__list">
          {visible.map((item) => (
            <li key={item.id} className={`notifications-page__item notifications-page__item--${(item.priority || 'NORMAL').toLowerCase()} ${item.readAt ? '' : 'notifications-page__item--unread'}`}>
              <button type="button" className="notifications-page__item-main" onClick={() => open(item)}>
                <span className="notifications-page__dot" aria-hidden="true">{item.readAt ? '' : '●'}</span>
                <span>
                  <strong><bdi dir="auto">{t(item.translationKey || `notifications.${item.type}`, { ...(item.translationParamsJson || {}), defaultValue: item.title || item.type })}</bdi></strong>
                  <small>{item.message}</small>
                  <small>{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.createdAt || item.created_at))}</small>
                </span>
                <em className={`notifications-page__priority notifications-page__priority--${(item.priority || 'NORMAL').toLowerCase()}`}>{t(`priority.${item.priority || 'NORMAL'}`, { defaultValue: item.priority || 'NORMAL' })}</em>
              </button>
              <div className="notifications-page__item-actions">
                <button type="button" onClick={() => toggleRead(item)}>{t(item.readAt ? 'common.markUnread' : 'common.markRead')}</button>
                <button type="button" onClick={() => dismiss(item)}>{t('common.delete')}</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {!state.loading && !state.error && state.total > PAGE_SIZE ? (
        <div className="notifications-page__pagination">
          <span>{state.total} · {t('common.all')} {page}/{totalPages}</span>
          <button type="button" className="secondary-button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>‹</button>
          <button type="button" className="secondary-button" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>›</button>
        </div>
      ) : null}
    </section>
  );
}
