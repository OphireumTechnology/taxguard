import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { User } from '../types';
import type { AccountantCase } from '../components/workspace/accountantDashboardModel';

export function accountantAccess(user?: User | null, ..._args: any[]): boolean {
  return Boolean(
    user &&
      user.status === 'active' &&
      ['accountant', 'preparer', 'practice_manager', 'admin', 'super_admin', 'super_administrator'].includes(user.role)
  );
}

export interface AccountantDashboardDataState {
  allowed: boolean;
  session: { user?: User | null; [key: string]: any };
  rows: AccountantCase[];
  unavailableFields: string[];
  data: any;
  status: 'idle' | 'loading' | 'ready' | 'error';
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  reload: () => Promise<void>;
}

export function useAccountantDashboardData(user?: User | null, ..._args: any[]): AccountantDashboardDataState {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  const allowed = accountantAccess(user);

  const refresh = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest('/api/workspace/accountant/dashboard');
      setData(res);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load accountant dashboard.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    allowed,
    session: { user },
    rows: Array.isArray(data?.rows) ? (data.rows as AccountantCase[]) : [],
    unavailableFields: Array.isArray(data?.unavailableFields) ? (data.unavailableFields as string[]) : [],
    data,
    status,
    loading,
    error,
    refresh,
    reload: refresh,
  };
}
