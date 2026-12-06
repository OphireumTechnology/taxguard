import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';

export function useClientPanelSession(clientId: string): string {
  const [token, setToken] = useState<string | null>(() => getStoredToken());

  useEffect(() => {
    const sync = () => setToken(getStoredToken());
    sync();
    window.addEventListener('storage', sync);
    window.addEventListener('taxguard-session-changed', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('taxguard-session-changed', sync);
    };
  }, [clientId]);

  return `${clientId}:${token ?? 'none'}`;
}
