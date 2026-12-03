import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { User } from '../types';
import type { BookkeeperSnapshot } from '../types/bookkeeperDashboard';

export function useBookkeeperDashboardData(..._args: any[]) {
  const [snapshot, setSnapshot] = useState<BookkeeperSnapshot | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest<BookkeeperSnapshot>('/api/workspace/bookkeeper/dashboard');
      setSnapshot(res);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load bookkeeper dashboard.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    eligible: true,
    allowed: true,
    status,
    snapshot,
    data: snapshot,
    loading,
    error,
    refresh,
    reload: refresh,
  };
}

export function useBookkeeperClientGrants(userOrClientId?: User | string | null, ..._args: any[]) {
  const [grants, setGrants] = useState<string[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const targetId = typeof userOrClientId === 'string' ? userOrClientId : userOrClientId?.id ?? null;

  const refresh = useCallback(async () => {
    if (!targetId) {
      setGrants([]);
      return;
    }
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest<{ grants?: string[]; clients?: string[] }>(
        `/api/workspace/bookkeeper/clients/${encodeURIComponent(targetId)}/grants`
      );
      const list = Array.isArray(res?.clients) ? res.clients : Array.isArray(res?.grants) ? res.grants : [];
      setGrants(list);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load client bookkeeping grants.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { clients: grants, grants, items: grants, status, loading, error, refresh, reload: refresh };
}
