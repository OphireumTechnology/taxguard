import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';

export interface ReportedProvider {
  provider: string;
  status: string;
  description: string;
  configured?: boolean;
  [key: string]: any;
}

export type AdminProviderReadinessState =
  | { status: 'loading'; providers: ReportedProvider[]; allowed: boolean }
  | { status: 'ready'; providers: ReportedProvider[]; allowed: boolean }
  | { status: 'error'; providers: ReportedProvider[]; allowed: boolean };

function hasAdminReadinessAccess(user: User | null, authLifecycleState: string): boolean {
  if (authLifecycleState !== 'AUTHENTICATED' || !user || user.status !== 'active' || !user.tenantId) {
    return false;
  }
  return ['admin', 'administrator', 'super_admin', 'super_administrator'].includes(user.role);
}

export function useAdminProviderReadiness(
  user: User | null,
  authLifecycleState: string,
  refresh = 0,
): AdminProviderReadinessState {
  const allowed = hasAdminReadinessAccess(user, authLifecycleState);
  const [state, setState] = useState<AdminProviderReadinessState>({
    status: allowed ? 'loading' : 'error',
    providers: [],
    allowed,
  });

  useEffect(() => {
    const isAllowed = hasAdminReadinessAccess(user, authLifecycleState);
    if (!isAllowed) {
      setState({ status: 'error', providers: [], allowed: false });
      return;
    }
    const token = getStoredToken();
    const controller = new AbortController();
    setState({ status: 'loading', providers: [], allowed: true });
    fetch('/api/admin/provider-readiness', {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Readiness unavailable');
        const data = await res.json();
        setState({
          status: 'ready',
          providers: Array.isArray(data?.providers) ? data.providers : [],
          allowed: true,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ status: 'error', providers: [], allowed: true });
        }
      });
    return () => controller.abort();
  }, [user, authLifecycleState, refresh]);

  return state;
}
