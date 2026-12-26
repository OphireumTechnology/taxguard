/**
 * Stops calling an external provider that keeps failing, so that requests fail at once instead of each waiting for a
 * timeout. After `openMs` a single trial call decides whether the provider is used again. State is per process.
 *
 * It never repeats a call and never turns a failure into a success: the caller's own fail-closed answer still applies.
 */
export class CircuitOpenError extends Error {
  readonly code = 'PROVIDER_CIRCUIT_OPEN';
  readonly status = 503;
  constructor(readonly provider: string) { super('PROVIDER_CIRCUIT_OPEN'); }
}

export interface CircuitOptions { failures?: number; openMs?: number; now?: () => number }

export class CircuitBreaker {
  private failed = 0;
  private openedAt: number | null = null;
  private trial = false;
  private readonly limit: number;
  private readonly openMs: number;
  private readonly now: () => number;

  constructor(readonly provider: string, options: CircuitOptions = {}) {
    this.limit = options.failures ?? 5;
    this.openMs = options.openMs ?? 30_000;
    this.now = options.now ?? Date.now;
    if (!Number.isInteger(this.limit) || this.limit < 1 || !Number.isInteger(this.openMs) || this.openMs < 1) throw new Error('INVALID_CIRCUIT_OPTIONS');
  }

  get state(): 'CLOSED' | 'OPEN' | 'HALF_OPEN' {
    if (this.openedAt === null) return 'CLOSED';
    return this.now() - this.openedAt >= this.openMs ? 'HALF_OPEN' : 'OPEN';
  }

  /** `providerFailed` says whether an error is the provider's fault; a refused request of ours must not open the circuit. */
  async run<T>(call: () => Promise<T>, providerFailed: (error: unknown) => boolean = () => true): Promise<T> {
    const state = this.state;
    if (state === 'OPEN' || (state === 'HALF_OPEN' && this.trial)) throw new CircuitOpenError(this.provider);
    const isTrial = state === 'HALF_OPEN';
    if (isTrial) this.trial = true;
    try {
      const result = await call();
      this.close();
      return result;
    } catch (error) {
      if (!providerFailed(error)) this.close();
      else if (isTrial || ++this.failed >= this.limit) this.openedAt = this.now();
      throw error;
    } finally { if (isTrial) this.trial = false; }
  }

  private close() { this.failed = 0; this.openedAt = null; }
}

const breakers = new Map<string, WeakMap<object, CircuitBreaker>>();
/** The circuit of one provider reached through one transport (a client object or a fetch function). */
export function circuitFor(provider: string, transport: object, options?: CircuitOptions): CircuitBreaker {
  let byTransport = breakers.get(provider);
  if (!byTransport) breakers.set(provider, byTransport = new WeakMap());
  let breaker = byTransport.get(transport);
  if (!breaker) byTransport.set(transport, breaker = new CircuitBreaker(provider, options));
  return breaker;
}
