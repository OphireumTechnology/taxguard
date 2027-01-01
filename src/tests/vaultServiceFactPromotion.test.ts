import { afterEach, describe, expect, it, vi } from 'vitest';
import { vaultMessage, vaultService, VaultRequestError } from '../services/vaultService';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('vaultService.recordFactFromExtraction durable fallback (AG-D025)', () => {
  it('remaps unmounted API_ROUTE_NOT_FOUND / NOT_FOUND / bare 404 to FACT_PROMOTION_UNAVAILABLE with truthful text', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => 'tg_test_token',
      setItem: () => {},
      removeItem: () => {},
    });

    for (const payload of [{ code: 'API_ROUTE_NOT_FOUND' }, { code: 'NOT_FOUND' }, {}]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => payload,
      }));
      let caught: unknown;
      try {
        await vaultService.recordFactFromExtraction('cli_1', 'fld_1', {
          category: 'income',
          subcategory: 'w2.box1_wages',
          description: 'Synthetic W-2 wages',
        });
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(VaultRequestError);
      expect((caught as VaultRequestError).code).toBe('FACT_PROMOTION_UNAVAILABLE');
      expect(vaultMessage(caught)).toBe('Promoting extracted values to certified tax facts is not yet enabled on the durable vault backend.');
    }
  });

  it('preserves domain 404/409 errors verbatim without remapping', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => 'tg_test_token',
      setItem: () => {},
      removeItem: () => {},
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ code: 'EXTRACTION_ALREADY_RECORDED' }),
    }));
    await expect(vaultService.recordFactFromExtraction('cli_1', 'fld_1', {
      category: 'income',
      subcategory: 'w2.box1_wages',
      description: 'Duplicate test',
    })).rejects.toMatchObject({ status: 409, code: 'EXTRACTION_ALREADY_RECORDED' });
  });
});
