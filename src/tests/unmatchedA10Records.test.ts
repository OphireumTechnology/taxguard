import { it } from 'vitest';
import { deepStrictEqual } from 'node:assert';
import { unmatchedA10Records } from '../shared/unmatchedA10Records';

const pin = (document_record_id: string, source_id: string, source_hash = 'a'.repeat(64)) =>
  ({ document_record_id, source_id, source_hash, document_version: 3 });

it('keeps source aliases together without counting them as a match', () => {
  deepStrictEqual(unmatchedA10Records([pin('ABC', 'one'), pin('abc', 'two')]),
    [{ id: 'abc', version: 3, sources: ['one', 'two'] }]);
});

it('excludes every record of a three-way match and retains the unrelated version', () => {
  const matches = [pin('a', '1'), pin('b', '2'), pin('c', '3'), pin('A', '4')];
  deepStrictEqual(unmatchedA10Records(matches), []);
  deepStrictEqual(unmatchedA10Records([...matches, pin('d', '5', 'b'.repeat(64))]),
    [{ id: 'd', version: 3, sources: ['5'] }]);
});
