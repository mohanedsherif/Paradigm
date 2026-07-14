import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useNotifications } from '../providers/NotificationProvider.jsx';
import { postNotificationAction } from '@shared/services/api.js';

function destination(item) {
  if (item.destination) return item.destination;
  if (item.resourceType === 'package') return `/account-manager/packages/${item.resourceId}`;
  if (item.resourceType === 'studio_request') return `/account-manager/studio-requests/${item.resourceId}?tab=conversation`;
  if (item.resourceType === 'feedback') return `/account-manager/feedback/${item.resourceId}`;
  if (item.resourceType === 'photo_update') return `/account-manager/photo-updates/${item.resourceId}`;
  if (item.resourceType === 'photographer_task') return `/account-manager/photographer-tasks/${item.resourceId}`;
  if (item.resourceType === 'proposal') return `/account-manager/proposals/${item.resourceId}`;
  if (item.resourceType === 'event') return `/account-manager/events/${item.resourceId}`;
  if (item.resourceType === 'upload_batch') return '/studio/uploads';
  if (item.type?.includes('ONEDRIVE')) return '/studio-admin/onedrive-status';
  return `/studio/tasks/${item.resourceId}`;
}

export function NotificationBell() {
  const { t } = useTranslation(); const data = useNotifications(); const [open, setOpen] = useState(false); const button = useRef(null); const navigate = useNavigate();
  useEffect(() => { if (!open) return undefined; const handler = (event) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } }; document.addEventListener('keydown', handler); return () => document.removeEventListener('keydown', handler); }, [open]);
  if (!data) return null;
  async function openItem(item) { try { const response = await postNotificationAction(`${item.id}/open`); if (!item.readAt) await data.mark(item.id, true); setOpen(false); navigate(destination(response.data || item)); } catch { /* Authorization is revalidated server-side; keep the panel open on denial. */ } }
  return <div className="notification-menu"><button ref={button} className="notification-bell" type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="dialog"><span aria-hidden="true">N</span><span>{t('notifications.title')}</span>{data.unreadCount ? <b>{data.unreadCount > 99 ? '99+' : data.unreadCount}</b> : null}</button>{open ? <section className="notification-panel" role="dialog" aria-label={t('notifications.title')}><header><strong>{t('notifications.title')}</strong><button type="button" className="text-button" onClick={data.markAll}>{t('common.markAllRead')}</button></header><div>{data.items.length ? data.items.map((item) => <article key={item.id} className={`notification-item ${item.readAt ? '' : 'notification-item--unread'}`}><button type="button" onClick={() => openItem(item)}><strong>{t(item.translationKey || `notifications.${item.type}`, { ...(item.translationParamsJson || {}), defaultValue: item.title || item.type })}</strong><small>{new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.createdAt || item.created_at))}</small><em>{item.priority || 'NORMAL'}</em></button><div><button type="button" onClick={() => data.mark(item.id, !item.readAt)}>{t(item.readAt ? 'common.markUnread' : 'common.markRead')}</button><button type="button" onClick={() => data.dismiss(item.id)}>{t('common.delete')}</button></div></article>) : <p>{t('notifications.empty')}</p>}</div></section> : null}</div>;
}
