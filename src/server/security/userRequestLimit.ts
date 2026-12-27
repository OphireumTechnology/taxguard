import { MemoryRateLimitStore, RATE_LIMIT_POLICIES } from './sharedRateLimit';

/**
 * One signed-in person may send 600 requests a minute to one server: far above any page, low enough that a stolen
 * session or a runaway script cannot occupy the database. Counted after the session was verified, so invented tokens
 * cannot fill the table, and in this process only, so it adds no database call.
 */
let store = new MemoryRateLimitStore();
export async function userRequestWait(userId: string): Promise<number> {
  if (process.env.NODE_ENV !== 'production') return 0;
  const { limit, windowSeconds } = RATE_LIMIT_POLICIES['api.user'];
  const decision = await store.hit('api.user', userId, limit, windowSeconds);
  return decision.allowed ? 0 : decision.retryAfterSeconds;
}
export function resetUserRequestLimit(next = new MemoryRateLimitStore()) { store = next; }
