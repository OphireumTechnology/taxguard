import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { PracticeManagerSnapshot } from '../types/practiceManagerDashboard';

export function usePracticeManagerDashboardData(..._args: any[]) {
  const [snapshot, setSnapshot] = useState<PracticeManagerSnapshot | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest<PracticeManagerSnapshot>('/api/workspace/practice-manager/dashboard');
      setSnapshot(res);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load practice manager dashboard.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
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
