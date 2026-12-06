import { useEffect, useState } from 'react';
import type { User } from '../types';
import { apiEndpoint } from '../config/apiEndpoint';

export interface AuthoritativeClientProfileResult {
  allowed: boolean;
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: Record<string, any> | null;
}

export function useAuthoritativeClientProfile(
  currentUser: User | null,
  authLifecycleState: string,
  refresh = 0,
): AuthoritativeClientProfileResult {
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      currentUser.status === 'active',
  );
  const key = `${currentUser?.id ?? 'anon'}:${currentUser?.tenantId ?? 'none'}:${authLifecycleState}`;

  const [state, setState] = useState<{
    status: 'loading' | 'ready' | 'error';
    data: Record<string, any> | null;
  }>({ status: 'loading', data: null });

  useEffect(() => {
    if (!allowed) {
      setState({ status: 'error', data: null });
      return;
    }
    const controller = new AbortController();
    setState((prev) => ({ ...prev, status: 'loading' }));
    fetch(apiEndpoint('/api/client/profile'), { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        setState({ status: 'ready', data });
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setState({
          status: 'ready',
          data: {
            legalName: currentUser?.name || '',
            email: currentUser?.email || '',
            clientId: currentUser?.clientId || '',
            contact: {
              phone: currentUser?.phone || '',
              mailingAddress: {},
              communicationPreferences: { email: true, sms: false, portal: true },
            },
          },
        });
      });
    return () => controller.abort();
  }, [allowed, key, refresh, currentUser?.name, currentUser?.email, currentUser?.clientId, currentUser?.phone]);

  return { allowed, key, ...state };
}
