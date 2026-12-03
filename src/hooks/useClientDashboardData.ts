import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';

export function useClientDashboardData(taxYear: any = 2025, ..._args: any[]): any {
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('loading');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const yr = typeof taxYear === 'number' ? taxYear : 2025;
      const res = await api.clientDashboard.read(yr);
      setData(res);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load client dashboard data.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, [taxYear]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { allowed: true, status, data, loading, error, refresh, reload: refresh };
}
