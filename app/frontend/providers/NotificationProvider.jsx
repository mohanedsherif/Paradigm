import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { deleteNotification, getNotifications, getNotificationUnreadCount, postNotificationAction } from '@shared/services/api.js';
import { useAuth } from '@shared/auth/AuthProvider.jsx';

const NotificationContext = createContext(null);
const CHANNEL_NAME = 'paradigm-notifications';

export function NotificationProvider({ children }) {
  const { user } = useAuth();
  const [state, setState] = useState({ items: [], unreadCount: 0, loading: false });
  const userIdRef = useRef(user?.id);
  const channelRef = useRef(null);

  useEffect(() => { userIdRef.current = user?.id; }, [user]);

  const refresh = useCallback(async ({ countOnly = false } = {}) => {
    if (!user || document.hidden) return;
    const requestUserId = user.id;
    if (!countOnly) setState((old) => ({ ...old, loading: true }));
    try {
      const { data } = countOnly
        ? await getNotificationUnreadCount()
        : await getNotifications({ pageSize: 30 });
      if (userIdRef.current !== requestUserId) return;
      setState((old) => countOnly
        ? { ...old, unreadCount: data.unreadCount }
        : { items: data.items, unreadCount: data.unreadCount, loading: false });
    } catch {
      if (userIdRef.current !== requestUserId) return;
      if (!countOnly) setState((old) => ({ ...old, loading: false }));
    }
  }, [user]);

  const broadcastRefresh = useCallback(() => {
    channelRef.current?.postMessage({ type: 'notifications-changed', userId: userIdRef.current });
  }, []);

  useEffect(() => {
    if (!user) {
      setState({ items: [], unreadCount: 0, loading: false });
      return undefined;
    }
    void refresh({ countOnly: true });
    const refreshCount = () => { if (!document.hidden) void refresh({ countOnly: true }); };
    document.addEventListener('visibilitychange', refreshCount);
    const interval = window.setInterval(refreshCount, 30_000);
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel(CHANNEL_NAME);
      channelRef.current = channel;
      channel.onmessage = (event) => {
        if (String(event.data?.userId || '') === String(userIdRef.current || '')) refreshCount();
      };
    }
    return () => {
      document.removeEventListener('visibilitychange', refreshCount);
      window.clearInterval(interval);
      channelRef.current?.close();
      channelRef.current = null;
    };
  }, [refresh, user]);

  const mark = async (id, read) => {
    const previous = state;
    setState((old) => {
      const target = old.items.find((item) => item.id === id);
      const wasUnread = Boolean(target && !target.readAt);
      const unreadDelta = read ? (wasUnread ? -1 : 0) : (wasUnread ? 0 : 1);
      return {
        ...old,
        items: old.items.map((item) => item.id === id ? { ...item, readAt: read ? new Date().toISOString() : null } : item),
        unreadCount: Math.max(0, old.unreadCount + unreadDelta)
      };
    });
    try {
      await postNotificationAction(`${id}/${read ? 'read' : 'unread'}`);
      broadcastRefresh();
    } catch { setState(previous); }
  };

  const markAll = async () => {
    const previous = state;
    setState((old) => ({ ...old, items: old.items.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })), unreadCount: 0 }));
    try {
      await postNotificationAction('read-all');
      broadcastRefresh();
    } catch { setState(previous); }
  };

  const dismiss = async (id) => {
    const previous = state;
    setState((old) => {
      const removed = old.items.find((item) => item.id === id);
      return {
        ...old,
        items: old.items.filter((item) => item.id !== id),
        unreadCount: Math.max(0, old.unreadCount - (removed && !removed.readAt ? 1 : 0))
      };
    });
    try {
      await deleteNotification(id);
      broadcastRefresh();
    } catch { setState(previous); }
  };

  const value = useMemo(
    () => ({ ...state, refresh, mark, markAll, dismiss }),
    [state, refresh, broadcastRefresh]
  );
  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}

export const useNotifications = () => useContext(NotificationContext);
