import { useCallback, useEffect, useRef, useState } from 'react';
import { getPortalDashboard } from '../services/api.js';

const POLL_INTERVAL_MS = 45_000;

export function useDashboardData(portal) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const mountedRef = useRef(true);

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const result = await getPortalDashboard(portal);
      if (mountedRef.current) setData(result.data);
    } catch (requestError) {
      if (mountedRef.current) setError(requestError);
    } finally {
      if (mountedRef.current && !silent) setLoading(false);
    }
  }, [portal]);

  useEffect(() => {
    mountedRef.current = true;
    load();
    const interval = setInterval(() => load({ silent: true }), POLL_INTERVAL_MS);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [load]);

  return { data, loading, error, refresh: () => load({ silent: Boolean(data) }) };
}
