import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { User } from '../types';

export function useAuthoritativeClientProfile(user?: User | null, ..._args: any[]): any {
  const [profile, setProfile] = useState<any>(user ?? null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable' | 'error'>(user ? 'ready' : 'idle');
  const [error, setError] = useState<string | null>(null);

  const key = `${user?.id ?? 'anon'}:${user?.clientId ?? 'none'}`;
  const allowed = Boolean(user && user.status === 'active');

  const refresh = useCallback(async () => {
    if (!user?.id) return;
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest('/api/client/profile');
      if (res?.profile || res) {
        setProfile(res.profile ?? res);
      }
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || null);
      setProfile((prev: any) => prev ?? user ?? null);
      setStatus('ready');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      setProfile((prev: any) => prev ?? user);
      setStatus('ready');
    }
  }, [user]);

  return { profile, data: profile, status, allowed, key, loading, error, refresh, reload: refresh };
}
