/**
 * Accounting provider boundary for QuickBooks / Xero synchronization.
 *
 * No accounting provider is commissioned. Until an approved adapter is registered, every synchronization answers
 * ACCOUNTING_PROVIDER_NOT_COMMISSIONED: nothing is read, nothing is written, and no counts are reported.
 *
 * Adapters must classify every write outcome:
 *   COMMITTED  — the provider confirmed the write (with its reference);
 *   REJECTED   — the provider definitively refused the write (nothing was written);
 *   and throw AmbiguousProviderOutcomeError when the outcome is unknown (timeout, connection reset, 5xx after send).
 * An ambiguous outcome is recorded as OUTCOME_UNKNOWN and resolved by reconciliation (lookupWrite), never by
 * re-sending the write.
 *
 * Synthetic adapters (synthetic: true) exist for isolated tests only; they are refused in production.
 */
export type AccountingProviderName = 'QUICKBOOKS' | 'XERO';
export const ACCOUNTING_PROVIDERS: readonly AccountingProviderName[] = ['QUICKBOOKS', 'XERO'];

export interface AccountingProviderScope { tenantId: string; clientId: string }

export type ProviderWriteResult =
  | { outcome: 'COMMITTED'; providerReference: string; committedCount: number }
  | { outcome: 'REJECTED'; code: string };

export interface AccountingProviderAdapter {
  readonly provider: AccountingProviderName;
  /** True for development or test fixtures. Synthetic results are always labelled and never used in production. */
  readonly synthetic: boolean;
  /** True when the provider deduplicates writes by the idempotency key passed to writeEntries. */
  readonly supportsIdempotency: boolean;
  readOnlySync(scope: AccountingProviderScope): Promise<{ accounts: number; transactions: number }>;
  writeEntries(scope: AccountingProviderScope, input: { providerIdempotencyKey: string; entryIds: readonly string[] }): Promise<ProviderWriteResult>;
  /** Looks up an earlier write by its provider idempotency key; required for reconciliation of unknown outcomes. */
  lookupWrite?(scope: AccountingProviderScope, providerIdempotencyKey: string): Promise<{ found: false } | { found: true; providerReference: string; committedCount: number }>;
}

/** The provider may or may not have applied the write. Record OUTCOME_UNKNOWN and reconcile. */
export class AmbiguousProviderOutcomeError extends Error {
  constructor(public readonly reason = 'PROVIDER_OUTCOME_UNKNOWN') { super(reason); }
}

const registered = new Map<AccountingProviderName, AccountingProviderAdapter>();

/** Test seam: register (or with null, remove) an adapter for one provider. */
export function setAccountingProviderForTesting(provider: AccountingProviderName, adapter: AccountingProviderAdapter | null) {
  if (adapter) registered.set(provider, adapter); else registered.delete(provider);
}

/** The commissioned adapter for a provider, or null. Synthetic adapters are never returned in production. */
export function accountingProvider(provider: AccountingProviderName): AccountingProviderAdapter | null {
  const adapter = registered.get(provider) ?? null;
  if (!adapter) return null;
  if (adapter.synthetic && process.env.NODE_ENV === 'production') return null;
  return adapter;
}

export function isAccountingProviderName(value: unknown): value is AccountingProviderName {
  return typeof value === 'string' && (ACCOUNTING_PROVIDERS as readonly string[]).includes(value);
}

/** Deterministic provider idempotency key for one execution, so a provider that supports it can deduplicate. */
export const providerIdempotencyKey = (executionId: string) => `taxguard-${executionId}`;
