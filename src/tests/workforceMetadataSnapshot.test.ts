import { it } from 'vitest';
import { deepStrictEqual, strictEqual, throws } from 'node:assert';
import { assertSafeMetadataPayload as validate } from '../server/ai/workforce/authority';

it('uses exactly one metadata snapshot for validation and dispatch', () => {
  let reads = 0;
  const result = validate({ get details() { return ++reads < 3 ? { count: 2 } : { raw_document: 'blocked' }; } });
  deepStrictEqual(result, { details: { count: 2 } });
  strictEqual(reads, 1);
});

it('freezes nested evidence metadata without freezing the caller', () => {
  const input = { items: [{ count: 2, ready: true, note: null }] };
  const result = validate(input);
  const items = result.items as typeof input.items;
  input.items[0]!.count++;
  strictEqual(items[0]!.count, 2);
  strictEqual(Object.isFrozen(items), true);
  strictEqual(Object.isFrozen(items[0]), true);
});

for (const invalid of [NaN, Infinity, new Map(), new Date(), Array(1), BigInt(1)]) {
  it('rejects non-JSON metadata ' + Object.prototype.toString.call(invalid), () => {
    throws(() => validate({ invalid }), { code: 'WORKFORCE_INVALID_PAYLOAD' });
  });
}

it('preserves nested raw content denial', () => {
  throws(() => validate({ items: [{ raw_document: 'blocked' }] }), { code: 'WORKFORCE_RAW_CONTENT_OR_SECRET_FORBIDDEN' });
});
