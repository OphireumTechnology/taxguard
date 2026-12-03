import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';
import type { ManagerDashboardData } from '../components/workspace/practiceManagerModel';

const MANAGER_ROLES = new Set([
  'practice_manager',
  'admin',
  'administrator',
  'founder',
  'super_admin',
  'super_administrator',
]);

export function usePracticeManagerDashboardData(
  user: User | null,
  authLifecycleState: string,
  year: string,
  refresh: number,
) {
  const token = getStoredToken();
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      user.tenantId &&
      token &&
      MANAGER_ROLES.has(String(user.role || '').toLowerCase()),
  );
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<ManagerDashboardData | null>(null);

  useEffect(() => {
    if (!allowed) {
      setStatus('error');
      setData(null);
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    fetch(`/api/workspace/practice-manager?taxYear=${encodeURIComponent(year)}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unavailable');
        const body = await res.json();
        setData(body?.data ?? body);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('error');
          setData(null);
        }
      });
    return () => controller.abort();
  }, [allowed, year, token, refresh]);

  return { allowed, status, data };
}
