/**
 * TaxGuard accounting synchronization: conflict classification.
 *
 * The former process-local write pipeline (client authorization, accountant preparation, reviewer approval,
 * confirmation and write-back) and the read-only sync that reported invented account and transaction counts were
 * removed (DEF-014..DEF-018). Write authorization and idempotent execution are durable and database-enforced in
 * accountingSyncStore.ts (proposal 20261203000000); provider access goes through accountingProviders.ts, which
 * answers ACCOUNTING_PROVIDER_NOT_COMMISSIONED until an approved adapter is registered.
 */

import { SyncConflictState } from './types';

export class AccountingSyncService {
  // ============================================================
  // SYNC CONFLICT RESOLUTION
  // ============================================================

  detectConflict(
    taxguardRecordUpdatedAt: string,
    providerRecordUpdatedAt: string,
    lastSyncTimestamp?: string
  ): SyncConflictState {
    if (!lastSyncTimestamp) return 'NO_CONFLICT';

    const lastSyncTime = new Date(lastSyncTimestamp).getTime();
    const tgTime = new Date(taxguardRecordUpdatedAt).getTime();
    const provTime = new Date(providerRecordUpdatedAt).getTime();

    const tgChanged = tgTime > lastSyncTime;
    const provChanged = provTime > lastSyncTime;

    if (tgChanged && provChanged) return 'BOTH_CHANGED';
    if (tgChanged) return 'TAXGUARD_CHANGED';
    if (provChanged) return 'PROVIDER_CHANGED';
    return 'NO_CONFLICT';
  }
}

export const globalAccountingSyncService = new AccountingSyncService();
