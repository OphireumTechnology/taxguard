import { MemoryRateLimitStore, RATE_LIMIT_POLICIES, type SharedRateLimiter } from './sharedRateLimit';
import { defaultSharedRateLimiter } from './sharedRateLimitDefault';

/**
 * One signed-in person may send 600 requests a minute: far above any page, low enough that a stolen session or a
 * runaway script cannot occupy the database. Counted after the session was verified, so invented tokens cannot fill
 * the table. When TAXGUARD_RATE_LIMIT_STORE=database is enabled (R20), uses the shared durable RPC limiter
 * (`taxguard_rate_limit_hit`) across all server instances and falls back cleanly to this bounded per-process store
 * if the shared store is unreachable (`onStoreFailure: 'local'`).
 */
let store = new MemoryRateLimitStore();
let sharedOverride: SharedRateLimiter | null | undefined;

export async function userRequestWait(userId: string): Promise<number> {
  if (process.env.NODE_ENV !== 'production') return 0;
  const shared = sharedOverride !== undefined ? sharedOverride : defaultSharedRateLimiter();
  if (shared) {
    const decision = await shared.check('api.user', { user: userId });
    return decision.allowed ? 0 : decision.retryAfterSeconds;
  }
  const { limit, windowSeconds } = RATE_LIMIT_POLICIES['api.user'];
  const decision = await store.hit('api.user', userId, limit, windowSeconds);
  return decision.allowed ? 0 : decision.retryAfterSeconds;
}

export function resetUserRequestLimit(next = new MemoryRateLimitStore(), shared: SharedRateLimiter | null | undefined = undefined) {
  store = next;
  sharedOverride = shared;
}
