import { getSupabaseAdmin } from '../supabase';
import { RpcRateLimitStore, SharedRateLimiter, createRateLimiterFromEnv } from './sharedRateLimit';

/**
 * The process-wide shared limiter, or null while TAXGUARD_RATE_LIMIT_STORE is not `database` (the routes then keep
 * only their per-process limits, as before). Enabling it needs the approved migration
 * 20261221090000_taxguard_shared_rate_limits and TAXGUARD_RATE_LIMIT_KEY_SECRET.
 */
let cached: SharedRateLimiter | null | undefined;
export function defaultSharedRateLimiter(env: NodeJS.ProcessEnv = process.env): SharedRateLimiter | null {
  if (cached !== undefined) return cached;
  if (env.TAXGUARD_RATE_LIMIT_STORE !== 'database') return (cached = null);
  return (cached = createRateLimiterFromEnv(env, () => new RpcRateLimitStore(getSupabaseAdmin() as never)).limiter);
}

/** Test/reset hook for the cached process-wide shared limiter. */
export function setDefaultSharedRateLimiter(next: SharedRateLimiter | null | undefined) {
  cached = next;
}

/** Startup check: a requested shared store with a weak or missing key secret stops the server. */
export function assertSharedRateLimitConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.TAXGUARD_RATE_LIMIT_STORE === undefined || env.TAXGUARD_RATE_LIMIT_STORE === '' || env.TAXGUARD_RATE_LIMIT_STORE === 'memory') return;
  if (env.TAXGUARD_RATE_LIMIT_STORE !== 'database') throw new Error('RATE_LIMIT_STORE_UNKNOWN');
  if ((env.TAXGUARD_RATE_LIMIT_KEY_SECRET || '').length < 32) throw new Error('RATE_LIMIT_KEY_SECRET_REQUIRED');
}

/** Second check after the route's own per-process limit. Answers true when the request may continue. */
export async function sharedAllows(limiter: SharedRateLimiter | null, policy: string, ip: string, res: { setHeader(n: string, v: string): unknown; status(c: number): { json(b: unknown): unknown } }, code: string) {
  if (!limiter) return true;
  const d = await limiter.check(policy, { ip });
  if (d.allowed) return true;
  res.setHeader('Retry-After', String(d.retryAfterSeconds));
  res.status(d.unavailable ? 503 : 429).json({ code: d.unavailable ? 'RATE_LIMIT_UNAVAILABLE' : code });
  return false;
}
