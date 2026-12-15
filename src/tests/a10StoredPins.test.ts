import { expect, it } from 'vitest';
import { hasValidA10EvidenceBinding, sha256Json } from '../server/ai/workforce/authority';

const first = {
  source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  document_version: 1, source_hash: 'a'.repeat(64),
};
const second = { ...first, source_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  document_record_id: first.document_record_id.toUpperCase() };
function valid(next: typeof first) {
  const pins = [first, next];
  return hasValidA10EvidenceBinding(pins, sha256Json(pins));
}

it('allows consistent document aliases from distinct sources', () => expect(valid(second)).toBe(true));
it('rejects source aliases', () => expect(valid({ ...second, source_id: first.source_id.toUpperCase() })).toBe(false));
it('rejects conflicting versions', () => expect(valid({ ...second, document_version: 2 })).toBe(false));
it('rejects conflicting hashes', () => expect(valid({ ...second, source_hash: 'b'.repeat(64) })).toBe(false));
it('rejects unsafe versions', () => expect(valid({ ...second, document_version: 2 ** 53 })).toBe(false));
it('rejects malformed document IDs', () => expect(valid({ ...second, document_record_id: 'invalid' })).toBe(false));
it('rejects a mismatched fingerprint', () => expect(hasValidA10EvidenceBinding([first], sha256Json([second]))).toBe(false));

it('accepts a JSONB key reorder without changing the original digest', () => {
  const reordered = { source_hash: first.source_hash, document_version: first.document_version,
    document_record_id: first.document_record_id, source_id: first.source_id };
  expect(hasValidA10EvidenceBinding([reordered], sha256Json([first]))).toBe(true);
});
it('rejects unrelated metadata even with a matching digest', () => {
  const pins = [{ ...first, storage_path: 'private' }];
  expect(hasValidA10EvidenceBinding(pins, sha256Json(pins))).toBe(false);
});
it('rejects fields omitted by the JSON encoder', () => {
  expect(hasValidA10EvidenceBinding([{ ...first, extra: undefined }], sha256Json([first]))).toBe(false);
});
