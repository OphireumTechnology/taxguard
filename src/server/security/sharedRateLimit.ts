import { createHmac, randomBytes } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Shared rate limits (MR34 Phase 4).
 *
 * The counting happens in a store. The database store calls the proposed SQL function
 * `taxguard_rate_limit_hit` (docs/proposed-migrations/20261221090000_taxguard_shared_rate_limits.sql), so every
 * server instance shares one count. The memory store keeps today's per-process behaviour and is the default until
 * that migration is approved and applied.
 *
 * Keys are HMAC-SHA-256 of the policy and the request dimensions, so the store never holds a raw IP address, e-mail
 * address, tenant or user id, and a leaked table cannot be reversed by hashing every IPv4 address.
 */

export type RateDecision = { allowed: boolean; remaining: number; retryAfterSeconds: number; unavailable?: boolean };

export interface RateLimitStore {
  hit(policy: string, keyHash: string, limit: number, windowSeconds: number): Promise<RateDecision>;
}

export type RateDimensions = { ip?: string; account?: string; tenant?: string; user?: string; endpoint?: string };

export type RatePolicy = {
  limit: number;
  windowSeconds: number;
  /** Which request dimensions form the key. */
  by: Array<keyof RateDimensions>;
  /**
   * What to do when the shared store cannot answer: `local` counts in this process instead (availability first),
   * `refuse` answers 503 (used where one more attempt is worth less than an outage, such as account recovery).
   */
  onStoreFailure: 'local' | 'refuse';
};

export const RATE_LIMIT_POLICIES = {
  'auth.login.ip': { limit: 30, windowSeconds: 60, by: ['ip'], onStoreFailure: 'local' },
  'auth.login.account': { limit: 10, windowSeconds: 900, by: ['account'], onStoreFailure: 'local' },
  'auth.register.ip': { limit: 8, windowSeconds: 60, by: ['ip'], onStoreFailure: 'refuse' },
  'auth.register.tenant': { limit: 200, windowSeconds: 3600, by: ['tenant'], onStoreFailure: 'local' },
  'auth.recovery.ip': { limit: 5, windowSeconds: 900, by: ['ip'], onStoreFailure: 'refuse' },
  'auth.recovery.account': { limit: 3, windowSeconds: 3600, by: ['account'], onStoreFailure: 'refuse' },
  'staff.access.ip': { limit: 20, windowSeconds: 60, by: ['ip'], onStoreFailure: 'refuse' },
  'public.consultation.ip': { limit: 5, windowSeconds: 600, by: ['ip'], onStoreFailure: 'local' },
  'public.contact.ip': { limit: 5, windowSeconds: 600, by: ['ip'], onStoreFailure: 'local' },
  'api.user.endpoint': { limit: 120, windowSeconds: 60, by: ['user', 'endpoint'], onStoreFailure: 'local' },
  'api.user': { limit: 600, windowSeconds: 60, by: ['user'], onStoreFailure: 'local' },
  'api.tenant': { limit: 3000, windowSeconds: 60, by: ['tenant'], onStoreFailure: 'local' },
} as const satisfies Record<string, RatePolicy>;

export type RatePolicyName = keyof typeof RATE_LIMIT_POLICIES;

const POLICY_NAME = /^[a-z][a-z0-9_.:-]{1,63}$/;

/** Per-process fixed-window counter with a bounded number of keys. */
export class MemoryRateLimitStore implements RateLimitStore {
  private readonly windows = new Map<string, { start: number; hits: number }>();
  constructor(private readonly capacity = 20_000, private readonly now = () => Date.now()) {}
  async hit(policy: string, keyHash: string, limit: number, windowSeconds: number): Promise<RateDecision> {
    const windowMs = windowSeconds * 1000, now = this.now(), start = Math.floor(now / windowMs) * windowMs;
    const key = `${policy}\u0000${keyHash}`;
    let entry = this.windows.get(key);
    if (!entry || entry.start !== start) {
      if (!entry && this.windows.size >= this.capacity) {
        for (const [k, v] of this.windows) if (v.start + windowMs <= now) this.windows.delete(k);
        // Still full: refuse rather than forget other keys' counts.
        if (this.windows.size >= this.capacity) return { allowed: false, remaining: 0, retryAfterSeconds: 1 };
      }
      entry = { start, hits: 0 };
      this.windows.set(key, entry);
    }
    if (entry.hits >= limit) return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, Math.ceil((start + windowMs - now) / 1000)) };
    entry.hits += 1;
    return { allowed: true, remaining: limit - entry.hits, retryAfterSeconds: 0 };
  }
}

type Row = { allowed: boolean; remaining: number; retry_after_seconds: number };
const fromRow = (row: Row | undefined): RateDecision => {
  if (!row || typeof row.allowed !== 'boolean') throw new Error('RATE_LIMIT_STORE_MALFORMED');
  return { allowed: row.allowed, remaining: Number(row.remaining), retryAfterSeconds: Number(row.retry_after_seconds) };
};

/** Direct SQL, for a server that holds a PostgreSQL connection pool. */
export class SqlRateLimitStore implements RateLimitStore {
  constructor(private readonly query: (sql: string, params: unknown[]) => Promise<{ rows: Row[] }>) {}
  async hit(policy: string, keyHash: string, limit: number, windowSeconds: number) {
    const r = await this.query('SELECT allowed, remaining, retry_after_seconds FROM public.taxguard_rate_limit_hit($1, $2, $3, $4)', [policy, keyHash, limit, windowSeconds]);
    return fromRow(r.rows[0]);
  }
}

/** Through Supabase RPC with the service-role client (the production boundary). */
export class RpcRateLimitStore implements RateLimitStore {
  constructor(private readonly client: { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> }) {}
  async hit(policy: string, keyHash: string, limit: number, windowSeconds: number) {
    const { data, error } = await this.client.rpc('taxguard_rate_limit_hit', { p_policy: policy, p_key_hash: keyHash, p_limit: limit, p_window_seconds: windowSeconds });
    if (error) throw new Error('RATE_LIMIT_STORE_UNAVAILABLE');
    return fromRow((Array.isArray(data) ? data[0] : data) as Row | undefined);
  }
}

export type SharedRateLimiterOptions = {
  store: RateLimitStore;
  /** At least 32 characters. */
  keySecret: string;
  policies?: Record<string, RatePolicy>;
  fallback?: RateLimitStore;
  /** Told only the policy name and the error code, never the key or the request. */
  onStoreFailure?: (policy: string, code: string) => void;
};

export class SharedRateLimiter {
  private readonly policies: Record<string, RatePolicy>;
  private readonly fallback: RateLimitStore;
  constructor(private readonly options: SharedRateLimiterOptions) {
    if (!options.keySecret || options.keySecret.length < 32) throw new Error('RATE_LIMIT_KEY_SECRET_REQUIRED');
    this.policies = options.policies ?? RATE_LIMIT_POLICIES;
    for (const [name, p] of Object.entries(this.policies)) {
      if (!POLICY_NAME.test(name) || !(p.limit >= 1 && p.limit <= 100_000) || !(p.windowSeconds >= 1 && p.windowSeconds <= 86_400) || !p.by.length) {
        throw new Error(`RATE_LIMIT_POLICY_INVALID:${name}`);
      }
    }
    this.fallback = options.fallback ?? new MemoryRateLimitStore();
  }

  keyHash(policy: string, dims: RateDimensions): string {
    const p = this.policies[policy];
    if (!p) throw new Error(`RATE_LIMIT_POLICY_UNKNOWN:${policy}`);
    const parts = p.by.map((d) => `${d}=${String(dims[d] ?? '').trim().toLowerCase()}`);
    return createHmac('sha256', this.options.keySecret).update(`${policy}\u0000${parts.join('\u0000')}`).digest('hex');
  }

  async check(policy: string, dims: RateDimensions): Promise<RateDecision> {
    const p = this.policies[policy];
    if (!p) throw new Error(`RATE_LIMIT_POLICY_UNKNOWN:${policy}`);
    // A dimension the policy needs but the request lacks still counts, under one shared "unknown" key.
    const key = this.keyHash(policy, dims);
    try {
      return await this.options.store.hit(policy, key, p.limit, p.windowSeconds);
    } catch (error) {
      this.options.onStoreFailure?.(policy, error instanceof Error && /^RATE_LIMIT_[A-Z_]+$/.test(error.message) ? error.message : 'RATE_LIMIT_STORE_ERROR');
      if (p.onStoreFailure === 'refuse') return { allowed: false, remaining: 0, retryAfterSeconds: 30, unavailable: true };
      return this.fallback.hit(policy, key, p.limit, p.windowSeconds);
    }
  }

  /** Checks every policy in order and returns the first refusal; every policy is counted. */
  async checkAll(policies: string[], dims: RateDimensions): Promise<RateDecision & { policy?: string }> {
    let first: (RateDecision & { policy?: string }) | undefined, least: RateDecision = { allowed: true, remaining: Number.MAX_SAFE_INTEGER, retryAfterSeconds: 0 };
    for (const policy of policies) {
      const d = await this.check(policy, dims);
      if (!d.allowed && !first) first = { ...d, policy };
      if (d.remaining < least.remaining) least = d;
    }
    return first ?? least;
  }
}

/** Express middleware: 429 RATE_LIMITED with Retry-After, or 503 RATE_LIMIT_UNAVAILABLE when a refuse-policy store is down. */
export function rateLimit(limiter: SharedRateLimiter, policies: string[], dims: (req: Request) => RateDimensions): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    limiter.checkAll(policies, dims(req)).then((d) => {
      if (d.allowed) return next();
      res.setHeader('Retry-After', String(d.retryAfterSeconds));
      if (d.unavailable) return res.status(503).json({ error: 'Please try again shortly.', code: 'RATE_LIMIT_UNAVAILABLE' });
      return res.status(429).json({ error: 'Too many requests. Please wait and try again.', code: 'RATE_LIMITED', retryAfterSeconds: d.retryAfterSeconds });
    }).catch(() => res.status(503).json({ error: 'Please try again shortly.', code: 'RATE_LIMIT_UNAVAILABLE' }));
  };
}

/**
 * Chooses the store from the environment. `TAXGUARD_RATE_LIMIT_STORE=database` needs the approved migration and
 * `TAXGUARD_RATE_LIMIT_KEY_SECRET`; anything else keeps the per-process store. In production a configured database
 * store without a secret refuses to start rather than silently using unkeyed hashes.
 */
export function createRateLimiterFromEnv(env: NodeJS.ProcessEnv, databaseStore?: () => RateLimitStore): { limiter: SharedRateLimiter; shared: boolean } {
  const wantsShared = env.TAXGUARD_RATE_LIMIT_STORE === 'database';
  const secret = env.TAXGUARD_RATE_LIMIT_KEY_SECRET || '';
  if (wantsShared) {
    if (secret.length < 32) throw new Error('RATE_LIMIT_KEY_SECRET_REQUIRED');
    if (!databaseStore) throw new Error('RATE_LIMIT_DATABASE_STORE_UNAVAILABLE');
    return { limiter: new SharedRateLimiter({ store: databaseStore(), keySecret: secret }), shared: true };
  }
  // Per-process keys need no stable secret; a random one per process is enough.
  const ephemeral = secret.length >= 32 ? secret : randomBytes(32).toString('hex');
  return { limiter: new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: ephemeral }), shared: false };
}
