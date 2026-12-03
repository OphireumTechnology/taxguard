import { afterEach, expect, it, vi } from 'vitest';
import { clearStoredToken, setStoredToken } from '../src/services/api';
import { bookkeepingService } from '../src/services/bookkeepingService';

afterEach(() => {
  clearStoredToken();
  vi.unstubAllGlobals();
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
