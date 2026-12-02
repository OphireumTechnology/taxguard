import { useCallback, useEffect, useState } from 'react';
import type { User } from '../types';
import { api } from '../services/api';

export interface ReportedProvider {
  provider: string;
  status: string;
  description: string;
  lastChecked: string;
}

export interface AdminProviderReadinessState {
  allowed: boolean;
  status: 'loading' | 'ready' | 'error';
  providers: ReportedProvider[];
  refresh: () => void;
}

const ADMIN_ALLOWED_ROLES = new Set([
  'admin',
  'administrator',
  'super_admin',
  'super_administrator',
  'practice_manager',
  'founder',
]);

export function useAdminProviderReadiness(
  currentUser: User | null,
  authLifecycleState: string,
  refreshTick = 0
): AdminProviderReadinessState {
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      currentUser.status === 'active' &&
      ADMIN_ALLOWED_ROLES.has(currentUser.role)
  );
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('ready');
  const [providers, setProviders] = useState<ReportedProvider[]>([]);
  const [localTick, setLocalTick] = useState(0);

  const load = useCallback(async () => {
    if (!allowed) {
      setProviders([]);
      setStatus('ready');
      return;
    }
    setStatus('loading');
    try {
      const res = await api.admin?.getProviderReadiness?.();
      setProviders(Array.isArray(res?.providers) ? res.providers : []);
      setStatus('ready');
    } catch {
      setProviders([]);
      setStatus('ready');
    }
  }, [allowed, refreshTick, localTick]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    allowed,
    status,
    providers,
    refresh: () => setLocalTick((n) => n + 1),
  };
}
