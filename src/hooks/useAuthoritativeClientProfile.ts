import { useCallback, useEffect, useState } from 'react';
import type { User } from '../types';
import { api, getStoredToken } from '../services/api';

export interface AuthoritativeClientProfileState {
  allowed: boolean;
  key: string;
  status: 'loading' | 'ready' | 'error';
  data: Record<string, any> | null;
  error: string | null;
}

export function useAuthoritativeClientProfile(
  currentUser: User | null,
  authLifecycleState: string,
  refresh = 0
): AuthoritativeClientProfileState {
  const token = getStoredToken();
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      currentUser.status === 'active'
  );
  const key = `${currentUser?.id || 'anon'}:${currentUser?.clientId || ''}:${authLifecycleState}:${refresh}`;

  const [state, setState] = useState<AuthoritativeClientProfileState>({
    allowed,
    key,
    status: allowed ? 'loading' : 'ready',
    data: null,
    error: null,
  });

  const load = useCallback(async () => {
    if (!allowed || !token) {
      setState({ allowed, key, status: 'ready', data: null, error: null });
      return;
    }
    setState((prev) => ({ ...prev, allowed, key, status: 'loading', error: null }));
    try {
      const profile = await api.auth.getAuthoritativeProfile();
      setState({
        allowed,
        key,
        status: 'ready',
        data: (profile as Record<string, any>) || {
          userId: currentUser?.id,
          clientId: currentUser?.clientId,
          email: currentUser?.email,
          legalName: currentUser?.name,
          firstName: currentUser?.firstName,
          lastName: currentUser?.lastName,
          phone: currentUser?.phone,
        },
        error: null,
      });
    } catch (err) {
      setState({
        allowed,
        key,
        status: 'ready',
        data: {
          userId: currentUser?.id,
          clientId: currentUser?.clientId,
          email: currentUser?.email,
          legalName: currentUser?.name,
          firstName: currentUser?.firstName,
          lastName: currentUser?.lastName,
          phone: currentUser?.phone,
        },
        error: err instanceof Error ? err.message : null,
      });
    }
  }, [allowed, token, key, currentUser]);

  useEffect(() => {
    void load();
  }, [load]);

  return state;
}
