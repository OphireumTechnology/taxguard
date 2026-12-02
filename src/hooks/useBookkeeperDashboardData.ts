import { useEffect, useState } from 'react';
import type { User } from '../types';
import type { BookkeeperSnapshot } from '../types/bookkeeperDashboard';

const BOOKKEEPER_ROLES = new Set([
  'bookkeeper',
  'accountant',
  'admin',
  'super_admin',
  'super_administrator',
]);

export function useBookkeeperClientGrants(
  currentUser: User | null,
  authLifecycleState: string
) {
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      currentUser.status === 'active' &&
      BOOKKEEPER_ROLES.has(currentUser.role)
  );
  return {
    clients: [] as string[],
    loading: false,
    error: allowed ? false : false,
  };
}

export function useBookkeeperDashboardData(
  currentUser: User | null,
  authLifecycleState: string,
  clientId: string,
  year: string,
  period: string,
  refresh = 0
) {
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      currentUser.status === 'active' &&
      BOOKKEEPER_ROLES.has(currentUser.role)
  );
  const eligible = allowed && Boolean(clientId && Number(year) >= 2022);
  const [data, setData] = useState<BookkeeperSnapshot | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

  useEffect(() => {
    if (!eligible) {
      setData(null);
      setStatus('idle');
      return;
    }
    setStatus('ready');
    setData({
      transactions: [],
      reconciliations: [],
      accounts: [],
      journals: [],
      periods: [],
    });
  }, [eligible, clientId, year, period, refresh]);

  return { allowed, eligible, status, data };
}
