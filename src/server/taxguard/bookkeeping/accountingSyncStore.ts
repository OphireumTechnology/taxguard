/**
 * Durable accounting-sync write authorization and execution store over the proposal 20261203000000 service RPCs
 * (Supabase service client in deployment; PGlite or disposable PostgreSQL in isolated tests).
 *
 * Every RPC re-validates tenant, client and actor in the database before it reads or replays anything. The preparer
 * identity and the payload hash are recorded by the database; callers never supply them.
 *
 * Selection mirrors the durable ledger: production and development use the durable store only when
 * TAXGUARD_ACCOUNTING_SYNC_STORE=durable is set explicitly (after the proposal is applied); otherwise every write
 * pipeline request fails closed (503). There is no in-memory fallback for financial write authorization.
 */
import { isDatabaseInputError } from '../../databaseInputError';
import { getSupabaseAdmin, isSupabaseServerConfigured } from '../../supabase';
import type { LedgerRpcClient } from './sqlLedgerStore';
import { isDevelopmentSafeDestination } from '../../../supabase/protectedDestination';
import type { AccountingProviderName } from './accountingProviders';

export interface AccountingSyncScope { tenantId: string; clientId: string; provider: AccountingProviderName }
export type AuthorizationStatus = 'CLIENT_AUTHORIZED' | 'PREPARED' | 'APPROVED' | 'CONFIRMED' | 'EXECUTING' | 'COMMITTED' | 'FAILED' | 'OUTCOME_UNKNOWN' | 'CANCELLED';
export type ExecutionStatus = 'PENDING' | 'COMMITTED' | 'FAILED' | 'OUTCOME_UNKNOWN';

export interface WriteAuthorization {
  authorizationId: string; provider: AccountingProviderName; status: AuthorizationStatus;
  clientAuthorizedAt: string; preparedBy: string | null; preparedAt: string | null; entryIds: string[];
  payloadHash: string | null; evidenceVersion: number; approvedBy: string | null; approvedAt: string | null;
  confirmedBy: string | null; confirmedAt: string | null; cancelledAt: string | null; updatedAt: string; replayed?: boolean;
}
export interface SyncExecution {
  executionId: string; authorizationId: string; provider: AccountingProviderName; status: ExecutionStatus; idempotencyKey: string;
  providerReference: string | null; committedEntriesCount: number | null; errorCode: string | null; createdAt: string; completedAt: string | null;
  replayed?: boolean; entryIds?: string[];
}

export class AccountingSyncError extends Error {
  constructor(public readonly code: string, public readonly status: number) { super(code); }
}
const STATUS: Record<string, number> = {
  ACCOUNTING_SYNC_ACCESS_DENIED: 403, ACCOUNTING_SYNC_CLIENT_REQUIRED: 403, ACCOUNTING_SYNC_REVIEWER_REQUIRED: 403, MAKER_CHECKER_VIOLATION: 403,
  ACCOUNTING_IDEMPOTENCY_CONFLICT: 409, ACCOUNTING_WRITE_EVIDENCE_STALE: 409, ACCOUNTING_WRITE_AUTHORIZATION_CONSUMED: 409,
  ACCOUNTING_WRITE_PIPELINE_INCOMPLETE: 409, ACCOUNTING_WRITE_NOT_PENDING_APPROVAL: 409, ACCOUNTING_WRITE_NOT_PREPARABLE: 409,
  ACCOUNTING_WRITE_NOT_CANCELLABLE: 409, ACCOUNTING_WRITE_CLIENT_AUTHORIZATION_REQUIRED: 409, ACCOUNTING_SYNC_EXECUTION_NOT_PENDING: 409,
  ACCOUNTING_SYNC_EXECUTION_NOT_UNKNOWN: 409, ACCOUNTING_SYNC_BUSY: 409,
};
const statusOf = (code: string) => STATUS[code] ?? (code.endsWith('_NOT_FOUND') ? 404 : 400);

/** Lease after which a PENDING execution with no recorded outcome is treated as OUTCOME_UNKNOWN (never re-executed). */
export const EXECUTION_LEASE_SECONDS = 120;

export class SqlAccountingSyncStore {
  constructor(private readonly client: LedgerRpcClient) {}

  private async call<T>(name: string, args: Record<string, unknown>): Promise<T> {
    let response;
    try { response = await this.client.rpc(name, args); } catch { throw new AccountingSyncError('ACCOUNTING_SYNC_STORE_UNAVAILABLE', 503); }
    if (response?.error) {
      const { code, message } = response.error;
      if (code === '55P03' || code === '40001' || code === '40P01') throw new AccountingSyncError('ACCOUNTING_SYNC_BUSY', 409);
      // A unique-key race resolved by the database (the competing request committed first) is a concurrent duplicate.
      if (code === '23505') throw new AccountingSyncError('ACCOUNTING_SYNC_BUSY', 409);
      if (code === 'P0001' && typeof message === 'string' && /^[A-Z_]{3,64}$/.test(message)) throw new AccountingSyncError(message, statusOf(message));
      if (isDatabaseInputError(response.error, args)) throw new AccountingSyncError('INPUT_INVALID', 400);
      throw new AccountingSyncError('ACCOUNTING_SYNC_STORE_UNAVAILABLE', 503);
    }
    return response.data as T;
  }
  private base(s: AccountingSyncScope, actor: string) { return { p_tenant: s.tenantId, p_client: s.clientId, p_actor: actor, p_provider: s.provider }; }

  clientAuthorize(s: AccountingSyncScope, actor: string) {
    return this.call<WriteAuthorization>('taxguard_accounting_sync_client_authorize', this.base(s, actor));
  }
  prepare(s: AccountingSyncScope, actor: string, entryIds: string[]) {
    return this.call<WriteAuthorization>('taxguard_accounting_sync_prepare', { ...this.base(s, actor), p_entry_ids: entryIds });
  }
  approve(s: AccountingSyncScope, actor: string, input: { authorizationId: string; payloadHash: string; evidenceVersion: number }) {
    return this.call<WriteAuthorization>('taxguard_accounting_sync_approve', { ...this.base(s, actor), p_authorization: input.authorizationId,
      p_payload_hash: input.payloadHash, p_evidence_version: input.evidenceVersion });
  }
  confirm(s: AccountingSyncScope, actor: string, input: { authorizationId: string; confirmationPhrase: string }) {
    return this.call<WriteAuthorization>('taxguard_accounting_sync_confirm', { ...this.base(s, actor), p_authorization: input.authorizationId, p_phrase: input.confirmationPhrase });
  }
  cancel(s: AccountingSyncScope, actor: string, input: { authorizationId: string; reason: string }) {
    return this.call<WriteAuthorization>('taxguard_accounting_sync_cancel', { ...this.base(s, actor), p_authorization: input.authorizationId, p_reason: input.reason });
  }
  beginWrite(s: AccountingSyncScope, actor: string, input: { authorizationId: string; payloadHash: string; idempotencyKey: string }, leaseSeconds = EXECUTION_LEASE_SECONDS) {
    return this.call<SyncExecution>('taxguard_accounting_sync_begin_write', { ...this.base(s, actor), p_authorization: input.authorizationId,
      p_payload_hash: input.payloadHash, p_key: input.idempotencyKey, p_lease_seconds: leaseSeconds });
  }
  finishWrite(s: AccountingSyncScope, actor: string, input: { executionId: string; outcome: 'COMMITTED' | 'FAILED' | 'OUTCOME_UNKNOWN';
    providerReference?: string; committedCount?: number; errorCode?: string }) {
    return this.call<SyncExecution>('taxguard_accounting_sync_finish_write', { ...this.base(s, actor), p_execution: input.executionId, p_outcome: input.outcome,
      p_provider_reference: input.providerReference ?? null, p_committed_count: input.committedCount ?? null, p_error_code: input.errorCode ?? null });
  }
  reconcile(s: AccountingSyncScope, actor: string, input: { executionId: string; outcome: 'COMMITTED' | 'FAILED'; providerReference?: string; committedCount?: number }) {
    return this.call<SyncExecution>('taxguard_accounting_sync_reconcile', { ...this.base(s, actor), p_execution: input.executionId, p_outcome: input.outcome,
      p_provider_reference: input.providerReference ?? null, p_committed_count: input.committedCount ?? null });
  }
  readState(s: AccountingSyncScope, actor: string) {
    return this.call<{ provider: AccountingProviderName; authorization: WriteAuthorization | null; execution: SyncExecution | null }>(
      'taxguard_accounting_sync_read_state', this.base(s, actor));
  }
}

let injected: SqlAccountingSyncStore | null = null;
let cached: { key: string; store: SqlAccountingSyncStore } | null = null;

/** Test seam: route requests to an isolated store (for example PGlite). Pass null to clear. */
export function setAccountingSyncStoreForTesting(store: SqlAccountingSyncStore | null) { injected = store; }

/** The durable store, or null when durable storage is not configured (callers fail closed with 503). */
export function selectAccountingSyncStore(): SqlAccountingSyncStore | null {
  if (injected) return injected;
  if (process.env.TAXGUARD_ACCOUNTING_SYNC_STORE !== 'durable' || !isSupabaseServerConfigured()) return null;
  const url = process.env.SUPABASE_URL || '';
  // A protected project is never used outside production (same guard as the durable ledger).
  if (process.env.NODE_ENV !== 'production' && !isDevelopmentSafeDestination(url)) return null;
  if (!cached || cached.key !== url) cached = { key: url, store: new SqlAccountingSyncStore(getSupabaseAdmin() as any) };
  return cached.store;
}
