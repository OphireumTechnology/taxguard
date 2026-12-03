import { useCallback, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../supabase/config';

export interface ProviderIdentitySnapshot {
  key: string;
  email: string | null;
  uid: string | null;
}

export interface ProviderIdentityBoundary {
  key: string;
  capture: () => string;
  isCurrent: (proof: string) => boolean;
  current: () => ProviderIdentitySnapshot;
}

export function useProviderIdentityBoundary(): ProviderIdentityBoundary {
  const [snap, setSnap] = useState<ProviderIdentitySnapshot>({ key: 'anon', email: null, uid: null });
  const snapRef = useRef<ProviderIdentitySnapshot>(snap);
  snapRef.current = snap;

  useEffect(() => {
    if (!isSupabaseConfigured() || !supabase) return;
    let active = true;
    const sync = (session: any) => {
      if (!active) return;
      const uid = session?.user?.id ?? null;
      const email = session?.user?.email ? String(session.user.email).toLowerCase() : null;
      const key = uid ? `${uid}:${email || ''}` : 'anon';
      const next = { key, email, uid };
      snapRef.current = next;
      setSnap(next);
    };
    void supabase.auth.getSession().then(({ data }) => sync(data.session)).catch(() => {});
    const { data } = supabase.auth.onAuthStateChange((_event, session) => sync(session));
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  const capture = useCallback(() => snapRef.current.key, []);
  const isCurrent = useCallback((proof: string) => snapRef.current.key === proof, []);
  const current = useCallback(() => snapRef.current, []);

  return {
    key: snap.key,
    capture,
    isCurrent,
    current,
  };
}
