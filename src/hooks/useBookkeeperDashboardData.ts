import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';
import type { BookkeeperSnapshot } from '../types/bookkeeperDashboard';

const BOOKKEEPER_ROLES = new Set([
  'bookkeeper',
  'accountant',
  'admin',
  'administrator',
  'founder',
  'super_admin',
  'super_administrator',
]);

export function useBookkeeperClientGrants(user: User | null, authLifecycleState: string) {
  const [clients, setClients] = useState<string[]>([]);
  const [error, setError] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (authLifecycleState !== 'AUTHENTICATED' || !user || !token) {
      setClients([]);
      return;
    }
    const controller = new AbortController();
    fetch('/api/workspace/bookkeeper/grants', {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}`, 'x-session-token': token },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Grants unavailable');
        const data = await res.json();
        setClients(Array.isArray(data?.clients) ? data.clients : []);
        setError(false);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [user, authLifecycleState]);

  return { clients, error };
}

export function useBookkeeperDashboardData(
  user: User | null,
  authLifecycleState: string,
  clientId: string,
  year: string,
  period: string,
  refresh: number,
) {
  const token = getStoredToken();
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      user.tenantId &&
      token &&
      BOOKKEEPER_ROLES.has(String(user.role || '').toLowerCase()),
  );
  const eligible = allowed && Boolean(clientId && Number(year) >= 2022);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [data, setData] = useState<BookkeeperSnapshot | null>(null);

  useEffect(() => {
    if (!eligible) {
      setData(null);
      setStatus('idle');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    const qs = new URLSearchParams({ clientId, taxYear: year });
    if (period) qs.set('period', period);
    fetch(`/api/workspace/bookkeeper?${qs.toString()}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unavailable');
        const body = await res.json();
        setData(body?.snapshot ?? body);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setData(null);
          setStatus('error');
        }
      });
    return () => controller.abort();
  }, [eligible, clientId, year, period, token, refresh]);

  return { allowed, eligible, status, data };
}
