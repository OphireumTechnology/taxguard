import { useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { getStoredToken } from '../services/api';

export function useClientPanelSession(clientId: string): string {
  const { currentUser, authLifecycleState } = useApp();
  return useMemo(() => {
    const token = getStoredToken() || '';
    return `${clientId}:${currentUser?.id || 'anon'}:${authLifecycleState}:${token.slice(-8)}`;
  }, [clientId, currentUser?.id, authLifecycleState]);
}
