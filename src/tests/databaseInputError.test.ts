// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isDatabaseInputError } from '../server/databaseInputError';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';

describe('a refused value is not an outage', () => {
  it.each([['22P02', {}, true], ['22003', {}, true], ['PGRST202', { p_a: undefined }, true], ['42883', { p_a: undefined }, true],
    ['PGRST202', { p_a: 1, p_b: null }, false], ['42883', {}, false], ['08006', { p_a: undefined }, false], ['42501', {}, false], [undefined, {}, false]])('%s with %o: %s', (code, args, expected) => {
    expect(isDatabaseInputError({ code }, args as Record<string, unknown>)).toBe(expected);
  });
  it.each([['22P02', 400, 'INPUT_INVALID'], ['08006', 503, 'STORE_UNAVAILABLE']])('stores answer %s with %i', async (code, status, text) => {
    const client = { rpc: async () => ({ data: null, error: { code, message: 'synthetic' } }) } as any;
    for (const store of [new CaseStore(client), new PracticeStore(client)] as any[])
      await expect(store.call('synthetic', { p_a: 1 })).rejects.toMatchObject({ status, code: expect.stringContaining(text) });
  });
});
