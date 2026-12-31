import { validateEvidenceSelection } from '../server/ai/workforce/authority';
import { throws } from 'node:assert';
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

const source = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
it('server rejects substituted evidence readers without invoking them', () => {
  let reads = 0;
  const iterator = Object.defineProperty(['invalid'], Symbol.iterator, {
    value: function* () { reads++; yield source; },
  });
  const getter = Object.defineProperty([source], 0, { get() { reads++; return source; } });
  for (const ids of [iterator, getter, Array(1), Object.defineProperty([source], 0, { enumerable: false })])
    throws(() => validateEvidenceSelection(ids, 10), { code: 'WORKFORCE_INVALID_EVIDENCE_SELECTION' });
  strictEqual(reads, 0);
});

it('server enforces a positive integral selection limit and preserves UUID diagnostics', () => {
  for (const limit of [NaN, Infinity, 1.5, 0])
    throws(() => validateEvidenceSelection([source], limit), { code: 'WORKFORCE_INVALID_EVIDENCE_SELECTION' });
  validateEvidenceSelection(Object.freeze([source]), 10);
  throws(() => validateEvidenceSelection(['invalid'], 10), { code: 'WORKFORCE_INVALID_EVIDENCE_ID' });
  throws(() => validateEvidenceSelection([source, source.toUpperCase()], 10), { code: 'WORKFORCE_DUPLICATE_EVIDENCE_IDS' });
});
