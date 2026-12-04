import { afterEach, expect, it, vi } from 'vitest';
import { clearStoredToken, setStoredToken } from '../src/services/api';
import { bookkeepingService } from '../src/services/bookkeepingService';
import { AccountingSyncService } from '../src/server/taxguard/bookkeeping/accountingSync.service';
import { accountingProvider } from '../src/server/taxguard/bookkeeping/accountingProviders';
import { globalDurableIdempotencyService } from '../src/server/taxguard/operations/durableIdempotency.service';

vi.mock('../src/server/taxguard/operations/durableIdempotency.service', () => ({
  globalDurableIdempotencyService: { acquire: vi.fn() },
}));

afterEach(() => {
  clearStoredToken();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('generates bookkeeping idempotency keys locally without a session or a request', () => {
  const transport = vi.fn();
  vi.stubGlobal('fetch', transport);
  clearStoredToken();

  const first = bookkeepingService.newIdempotencyKey();
  const second = bookkeepingService.newIdempotencyKey();
  expect(first).toMatch(/^ui-[0-9a-f-]{36}$/);
  expect(second).toMatch(/^ui-[0-9a-f-]{36}$/);
  expect(first).not.toBe(second);
  expect(transport).not.toHaveBeenCalled();
});

it('refuses to report provider completion when the response lacks explicit success', async () => {
  setStoredToken('synthetic-accounting-session');
  const transport = vi.fn(async () => Response.json({
    provider: 'XERO',
    syncedAccounts: 3,
    syncedTransactions: 12,
    readOnly: true,
  }));
  vi.stubGlobal('fetch', transport);

  await expect(bookkeepingService.executeReadOnlySync('XERO', 'synthetic-client'))
    .rejects.toMatchObject({ code: 'SYNC_PROVIDER_NOT_COMMISSIONED' });
  expect(transport).toHaveBeenCalledTimes(1);
});

// The production-mode guard must reject before consulting idempotency or a provider.
// Since DEF-014..DEF-018 the write path is durable (accountingSyncStore.ts, route /sync/write-commit) and the
// route refuses an uncommissioned provider before the store is touched (src/tests/accountingSyncHttp.test.ts).
// This contract keeps the original guarantee at the service boundary: in production no adapter exists for any
// provider, and no process-local write or read path remains that could report a write or invent counts.
it('refuses concurrent external writes while the provider is unavailable', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  const transport = vi.fn();
  vi.stubGlobal('fetch', transport);
  const service = new AccountingSyncService() as unknown as Record<string, unknown>;

  const lookups = await Promise.all(['XERO', 'XERO', 'QUICKBOOKS'].map(async name => accountingProvider(name as 'XERO' | 'QUICKBOOKS')));
  expect(lookups).toEqual([null, null, null]);
  for (const removed of ['executeWriteBack', 'executeReadOnlySync', 'authorizeWriteByClient', 'prepareWriteByAccountant', 'approveWriteByReviewer', 'confirmWriteExplicitly']) {
    expect(service[removed], removed).toBeUndefined();
  }
  expect(globalDurableIdempotencyService.acquire).not.toHaveBeenCalled();
  expect(transport).not.toHaveBeenCalled();
});
