import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../supabase/config';

export function useProviderIdentityBoundary() {
  const [identity, setIdentity] = useState<{ uid: string | null; email: string | null }>({
    uid: null,
    email: null,
  });
  const keyRef = useRef('anon:0');
  const [key, setKey] = useState('anon:0');

  useEffect(() => {
    if (!supabase || !isSupabaseConfigured()) return;
    supabase.auth.getUser().then(({ data }) => {
      const next = {
        uid: data?.user?.id ?? null,
        email: data?.user?.email?.toLowerCase() ?? null,
      };
      setIdentity(next);
      const nextKey = `${next.uid ?? 'anon'}:${next.email ?? 'none'}`;
      keyRef.current = nextKey;
      setKey(nextKey);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = {
        uid: session?.user?.id ?? null,
        email: session?.user?.email?.toLowerCase() ?? null,
      };
      setIdentity(next);
      const nextKey = `${next.uid ?? 'anon'}:${next.email ?? 'none'}`;
      keyRef.current = nextKey;
      setKey(nextKey);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const capture = useCallback(() => keyRef.current, []);
  const isCurrent = useCallback((captured: string) => captured === keyRef.current, []);
  const current = useCallback(() => identity, [identity]);

  return { key, capture, isCurrent, current };
}
