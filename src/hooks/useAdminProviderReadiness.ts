import { useEffect, useState } from 'react';
import type { User } from '../types';
import { apiEndpoint } from '../config/apiEndpoint';

export interface ReportedProvider {
  provider: string;
  status: string;
  description: string;
  lastChecked: string;
  isOperational?: boolean;
}

export interface AdminProviderReadinessResult {
  allowed: boolean;
  status: 'loading' | 'ready' | 'error';
  providers: ReportedProvider[];
}

export function useAdminProviderReadiness(
  currentUser: User | null,
  authLifecycleState: string,
  refresh = 0,
): AdminProviderReadinessResult {
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      ['admin', 'super_admin', 'super_administrator'].includes(currentUser.role) &&
      currentUser.status === 'active' &&
      currentUser.tenantId,
  );

  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    providers: ReportedProvider[];
  }>({ status: 'loading', providers: [] });

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    setState((prev) => ({ ...prev, status: 'loading' }));
    fetch(apiEndpoint('/api/admin/providers/readiness'), {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        const list = Array.isArray(data?.providers) ? data.providers : [];
        setState({ status: 'ready', providers: list });
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setState({ status: 'error', providers: [] });
      });
    return () => controller.abort();
  }, [allowed, refresh]);

  return { allowed, ...state };
}
