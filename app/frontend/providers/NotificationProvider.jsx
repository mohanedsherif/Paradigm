import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { deleteNotification, getNotifications, getNotificationUnreadCount, postNotificationAction } from '@shared/services/api.js';
import { useAuth } from '@shared/auth/AuthProvider.jsx';
const NotificationContext = createContext(null);
export function NotificationProvider({ children }) {
  const { user } = useAuth(); const [state, setState] = useState({ items: [], unreadCount: 0, loading: false });
  const userIdRef = useRef(user?.id);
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
  useEffect(() => {
    if (!user) { setState({ items: [], unreadCount: 0, loading: false }); return undefined; }
    void refresh({ countOnly: true });
    const refreshCount = () => { if (!document.hidden) void refresh({ countOnly: true }); };
    document.addEventListener('visibilitychange', refreshCount);
    const interval = window.setInterval(refreshCount, 30_000);
    return () => { document.removeEventListener('visibilitychange', refreshCount); window.clearInterval(interval); };
  }, [refresh, user]);
  const mark = async (id, read) => { const previous = state; setState((old) => ({ ...old, items: old.items.map((item) => item.id === id ? { ...item, readAt: read ? new Date().toISOString() : null } : item), unreadCount: Math.max(0, old.unreadCount + (read ? -1 : 1)) })); try { await postNotificationAction(`${id}/${read ? 'read' : 'unread'}`); } catch { setState(previous); } };
  const markAll = async () => { const previous = state; setState((old) => ({ ...old, items: old.items.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })), unreadCount: 0 })); try { await postNotificationAction('read-all'); } catch { setState(previous); } };
  const dismiss = async (id) => { const previous = state; setState((old) => ({ ...old, items: old.items.filter((item) => item.id !== id), unreadCount: old.unreadCount - (old.items.find((item) => item.id === id)?.readAt ? 0 : 1) })); try { await deleteNotification(id); } catch { setState(previous); } };
  const value = useMemo(() => ({ ...state, refresh, mark, markAll, dismiss }), [state, refresh]); return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
}
export const useNotifications = () => useContext(NotificationContext);
