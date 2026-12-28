import { snapshotA10Selection } from '../shared/a10Selection';
import { it } from 'vitest';
import { strictEqual, deepStrictEqual } from 'node:assert';

it('keeps the initial selection across authorization awaits', async () => {
  const ids = ['one'];
  const selected = snapshotA10Selection(ids);
  await Promise.resolve();
  ids[0] = 'two';
  deepStrictEqual(selected, ['one']);
  strictEqual(Object.isFrozen(selected), true);
});

it('rejects substituted selections without invoking accessors or iterators', () => {
  const fail = () => { throw new Error('unexpected selection read'); };
  strictEqual(snapshotA10Selection(Object.defineProperty(['one'], 0, { get: fail })), null);
  strictEqual(snapshotA10Selection(Object.defineProperty(['one'], Symbol.iterator, { value: fail })), null);
});

it('enforces dense string selections and the ten-document limit', () => {
  for (const ids of [[], Array(2), [1], Array(11).fill('x')]) strictEqual(snapshotA10Selection(ids), null);
  const ten = Object.freeze(Array.from({ length: 10 }, (_, i) => String(i)));
  deepStrictEqual(snapshotA10Selection(ten), ten);
});

it('rejects repeated and ambiguous source identities before authorization', () => {
  for (const ids of [['a', 'a'], ['A', 'a'], ['é', 'e\u0301'], [''], [' a'], ['a\u200b']])
    strictEqual(snapshotA10Selection(ids), null);
});

it('preserves original spelling and order for distinct sources', () => {
  const ids = ['Z', 'e\u0301', 'a'];
  deepStrictEqual(snapshotA10Selection(ids), ids);
});
