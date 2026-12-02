import { useMemo } from 'react';
import { getSupabaseClient } from '../supabase/config';

export interface ProviderIdentityBoundary {
  key: string;
  capture(): string;
  isCurrent(proof: string): boolean;
  current(): { email?: string | null; uid?: string | null };
}

export function useProviderIdentityBoundary(): ProviderIdentityBoundary {
  return useMemo(() => {
    const capture = () => {
      try {
        const client = getSupabaseClient();
        return client ? 'supabase-configured' : 'local-boundary';
      } catch {
        return 'local-boundary';
      }
    };
    const key = capture();
    return {
      key,
      capture,
      isCurrent: (proof: string) => proof === capture(),
      current: () => ({ email: null, uid: null }),
    };
  }, []);
}
