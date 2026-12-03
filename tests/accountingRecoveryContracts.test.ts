import { afterEach, expect, it, vi } from 'vitest';
import { clearStoredToken, setStoredToken } from '../src/services/api';
import { bookkeepingService } from '../src/services/bookkeepingService';
import { AccountingSyncService } from '../src/server/taxguard/bookkeeping/accountingSync.service';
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
it('refuses concurrent external writes while the provider is unavailable', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  const transport = vi.fn();
  vi.stubGlobal('fetch', transport);
  const service = new AccountingSyncService();

  const submit = (key: string) => service.executeWriteBack(
    'XERO', 'synthetic-tenant', 'synthetic-client', key, ['synthetic-entry'], 'synthetic-staff',
  );
  for (const result of await Promise.allSettled([
    submit('synthetic-retry'), submit('synthetic-retry'), submit(''),
  ])) {
    expect(result).toMatchObject({
      status: 'rejected',
      reason: { message: expect.stringContaining('ACCOUNTING_PROVIDER_NOT_AVAILABLE') },
    });
  }
  expect(globalDurableIdempotencyService.acquire).not.toHaveBeenCalled();
  expect(transport).not.toHaveBeenCalled();
});
