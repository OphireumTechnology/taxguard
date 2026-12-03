import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';

export function useAuthoritativeClientProfile(
  currentUser: User | null,
  authLifecycleState: string,
  refresh = 0,
) {
  const token = getStoredToken();
  const allowed = Boolean(authLifecycleState === 'AUTHENTICATED' && currentUser && token);
  const key = `${currentUser?.id || 'anon'}:${currentUser?.clientId || ''}:${refresh}`;
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    if (!allowed) {
      setStatus('error');
      setData(null);
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    fetch('/api/client/profile', {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Profile unavailable');
        const body = await res.json();
        setData(body?.profile ?? body);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('error');
          setData(null);
        }
      });
    return () => controller.abort();
  }, [allowed, token, refresh]);

  return { allowed, key, status, data };
}
