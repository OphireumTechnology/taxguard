import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';

export function useClientPanelSession(clientId?: string) {
  const [sessionKey, setSessionKey] = useState<string>(() => `${clientId || ''}:${getStoredToken() || ''}`);

  useEffect(() => {
    const update = () => setSessionKey(`${clientId || ''}:${getStoredToken() || ''}`);
    update();
    window.addEventListener('storage', update);
    return () => window.removeEventListener('storage', update);
  }, [clientId]);

  return sessionKey;
}
