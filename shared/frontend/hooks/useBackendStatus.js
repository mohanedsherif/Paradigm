import { useEffect, useState } from 'react';
import { getHealth, getMessage } from '../services/api.js';

export function useBackendStatus() {
  const [status, setStatus] = useState('checking');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [health, responseMessage] = await Promise.all([getHealth(), getMessage()]);

        if (!cancelled) {
          setStatus(health.status || 'online');
          setMessage(responseMessage.message || '');
        }
      } catch (_error) {
        if (!cancelled) {
          setStatus('offline');
          setMessage('Could not reach the backend API.');
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  return { status, message };
}
