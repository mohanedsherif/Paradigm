import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useNotifications } from '../providers/NotificationProvider.jsx';
import { postNotificationAction } from '@shared/services/api.js';
import { localeFor } from '../i18n/format.js';

function destination(item) {
  if (item.destination) return item.destination;
  if (item.resourceType === 'announcement') return '/';
  if (item.resourceType === 'package') return `/account-manager/packages/${item.resourceId}`;
  if (item.resourceType === 'studio_request') return `/account-manager/studio-requests/${item.resourceId}?tab=conversation`;
  if (item.resourceType === 'feedback') return `/account-manager/feedback/${item.resourceId}`;
  if (item.resourceType === 'photo_update') return `/account-manager/photo-updates/${item.resourceId}`;
  if (item.resourceType === 'photographer_task') return `/account-manager/photographer-tasks/${item.resourceId}`;
  if (item.resourceType === 'proposal') return `/account-manager/proposals/${item.resourceId}`;
  if (item.resourceType === 'event') return `/account-manager/events/${item.resourceId}`;
  if (item.resourceType === 'upload_batch') return '/studio/uploads';
  if (item.type?.includes('ONEDRIVE')) return '/studio-admin/uploads';
  return `/studio/tasks/${item.resourceId}`;
}

export function NotificationBell() {
  const { t, i18n } = useTranslation(); const data = useNotifications(); const [open, setOpen] = useState(false); const button = useRef(null); const navigate = useNavigate();
  useEffect(() => { if (!open) return undefined; const handler = (event) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } }; document.addEventListener('keydown', handler); return () => document.removeEventListener('keydown', handler); }, [open]);
  if (!data) return null;
  const locale = localeFor(i18n.resolvedLanguage || i18n.language);
  const formatCount = (value) => new Intl.NumberFormat(locale).format(value);
  function togglePanel() {
    setOpen((current) => {
      const next = !current;
      if (next) void data.refresh();
      return next;
    });
  }
  async function openItem(item) { try { const response = await postNotificationAction(`${item.id}/open`); if (!item.readAt) await data.mark(item.id, true); setOpen(false); navigate(destination(response.data || item)); } catch { /* Authorization is revalidated server-side; keep the panel open on denial. */ } }
  return <div className="notification-menu"><button ref={button} className="notification-bell" type="button" onClick={togglePanel} aria-expanded={open} aria-haspopup="dialog" aria-label={t('notifications.openPanel')}><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></svg><span>{t('notifications.title')}</span>{data.unreadCount ? <b>{data.unreadCount > 99 ? `${formatCount(99)}+` : formatCount(data.unreadCount)}</b> : null}</button>{open ? <section className="notification-panel" role="dialog" aria-label={t('notifications.title')}><header><strong>{t('notifications.title')}</strong><button type="button" className="text-button" onClick={data.markAll}>{t('common.markAllRead')}</button></header><div>{data.loading ? <p>{t('common.loading')}</p> : data.items.length ? data.items.map((item) => <article key={item.id} className={`notification-item ${item.readAt ? '' : 'notification-item--unread'}`}><button type="button" onClick={() => openItem(item)}><strong><bdi dir="auto">{t(item.translationKey || `notifications.${item.type}`, { ...(item.translationParamsJson || {}), defaultValue: item.title || item.type })}</bdi></strong><small>{new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.createdAt || item.created_at))}</small><em>{t(`priority.${item.priority || 'NORMAL'}`, { defaultValue: item.priority || 'NORMAL' })}</em></button><div><button type="button" onClick={() => data.mark(item.id, !item.readAt)}>{t(item.readAt ? 'common.markUnread' : 'common.markRead')}</button><button type="button" onClick={() => data.dismiss(item.id)}>{t('common.delete')}</button></div></article>) : <p>{t('notifications.empty')}</p>}</div></section> : null}</div>;
}
