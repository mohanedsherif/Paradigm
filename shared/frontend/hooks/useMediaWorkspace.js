import { useEffect, useState } from 'react';
import { getMediaWorkspace } from '../services/api.js';

const emptyWorkspace = {
  summary: [],
  filters: { categories: [], photographers: [] },
  folders: [],
  assets: [],
  activity: []
};

export function useMediaWorkspace() {
  const [workspace, setWorkspace] = useState(emptyWorkspace);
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
          setWorkspace(emptyWorkspace);
          setError('The media workspace is unavailable. Retry when the API connection is restored.');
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
