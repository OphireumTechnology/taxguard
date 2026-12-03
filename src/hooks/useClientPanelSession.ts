import { useMemo } from 'react';
import { useApp } from '../context/AppContext';

export function useClientPanelSession(..._args: any[]): any {
  const { currentUser, authLifecycleState } = useApp();
  return useMemo(
    () => ({
      user: currentUser,
      clientId: currentUser?.clientId ?? null,
      authenticated: authLifecycleState === 'AUTHENTICATED' && Boolean(currentUser),
      allowed: authLifecycleState === 'AUTHENTICATED' && Boolean(currentUser),
      key: `${authLifecycleState}:${currentUser?.id ?? 'anon'}:${currentUser?.clientId ?? 'none'}`,
      sessionKey: `${authLifecycleState}:${currentUser?.id ?? 'anon'}:${currentUser?.clientId ?? 'none'}`,
    }),
    [currentUser, authLifecycleState]
  );
}
