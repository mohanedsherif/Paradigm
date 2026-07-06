import { useEffect, useState } from 'react';
import { getMediaWorkspace } from '../services/api.js';
import { mockWorkspace } from '../data/mockWorkspace.js';

export function useMediaWorkspace() {
  const [workspace, setWorkspace] = useState(mockWorkspace);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function refreshWorkspace() {
    const data = await getMediaWorkspace();
    setWorkspace(data);
    setError('');
    return data;
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await getMediaWorkspace();

        if (!cancelled) {
          setWorkspace(data);
          setError('');
        }
      } catch (_error) {
        if (!cancelled) {
          setError('Using local preview data until the media API is connected.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, []);

  return { workspace, loading, error, setError, refreshWorkspace };
}
