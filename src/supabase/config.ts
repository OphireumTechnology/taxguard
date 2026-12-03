export function isSupabaseConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
}

export function isStaffIdentityDevelopmentConfigured(): boolean {
  return true;
}

export const supabase = {
  auth: {
    onAuthStateChange: (_cb: (event: string, session: { access_token?: string } | null) => void) => ({
      data: { subscription: { unsubscribe: () => {} } },
    }),
    getSession: async () => ({
      data: { session: null as { access_token?: string } | null },
      error: null,
    }),
    getUser: async () => ({
      data: { user: null as { id?: string; email?: string } | null },
      error: null,
    }),
    exchangeCodeForSession: async (_code: string) => ({
      data: { session: null as { access_token?: string } | null },
      error: { message: 'Recovery provider is offline in local mode.' },
    }),
    verifyOtp: async (_params: { token_hash: string; type: 'recovery' }) => ({
      data: { session: null as { access_token?: string } | null, user: null as { id?: string } | null },
      error: { message: 'Recovery OTP verification is offline in local mode.' },
    }),
    updateUser: async (_attributes: { password: string }) => ({
      error: { message: 'Password update requires a connected identity provider.' },
    }),
    signOut: async () => ({ error: null }),
  },
};
