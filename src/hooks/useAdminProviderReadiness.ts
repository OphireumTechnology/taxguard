import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';

export interface ReportedProvider {
  provider: string;
  status: string;
  description?: string;
  lastChecked?: string;
  [key: string]: any;
}

export function useAdminProviderReadiness(..._args: any[]): any {
  const [providers, setProviders] = useState<ReportedProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest<{ providers?: ReportedProvider[] }>('/api/admin/provider-readiness');
      setProviders(Array.isArray(res?.providers) ? res.providers : []);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load provider readiness.');
      setStatus('unavailable');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { providers, status, loading, error, refresh, reload: refresh };
}
