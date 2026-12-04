import { describe, it, expect, vi, beforeEach } from 'vitest';
const auth = vi.hoisted(() => ({ resend: undefined as any }));
vi.mock('../supabase/config', () => ({ supabase: { auth } }));
import { resendVerificationEmail } from '../supabase/auth';

describe('verification email dispatch truthfulness', () => {
  beforeEach(() => { auth.resend = undefined; });
  it('fails closed when the provider has no resend operation', async () => {
    expect(await resendVerificationEmail('synthetic@example.com')).toMatchObject({ success: false, message: '' });
  });
  it('does not report success on provider rejection', async () => {
    auth.resend = vi.fn().mockResolvedValue({ error: { message: 'provider unavailable' } });
    expect(await resendVerificationEmail('synthetic@example.com')).toMatchObject({ success: false, message: '' });
  });
  it('reports success only after provider accepts the request', async () => {
    auth.resend = vi.fn().mockResolvedValue({ error: null });
    expect(await resendVerificationEmail('synthetic@example.com')).toMatchObject({ success: true });
    expect(auth.resend).toHaveBeenCalledTimes(1);
  });
});
