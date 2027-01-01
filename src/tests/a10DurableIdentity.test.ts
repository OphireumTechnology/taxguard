import { expect, it } from 'vitest';
import { inspectSelectedDocumentDuplicates as inspect } from '../server/ai/documents/DocumentDuplicateAdvisory';

const first = {
  source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  document_version: 1, document_status: 'VERIFIED', quarantine_status: 'CLEAN',
  source_hash: 'a'.repeat(64),
} as const;
const alias = { ...first, source_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  document_record_id: first.document_record_id.toUpperCase() };

it('counts case aliases once', () => {
  expect(inspect([first, alias]).duplicate_groups).toEqual([]);
});
it('rejects conflicting versions across aliases', () => {
  expect(() => inspect([first, { ...alias, document_version: 2 }])).toThrow();
});
it('rejects a repeated source UUID regardless of case', () => {
  expect(() => inspect([first, { ...alias, source_id: first.source_id.toUpperCase() }])).toThrow();
});
it('returns sorted canonical IDs for distinct records with equal bytes', () => {
  const id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  expect(inspect([alias, { ...first, document_record_id: id }]).duplicate_groups).toEqual([
    { source_hash: first.source_hash, document_record_ids: [first.document_record_id, id] },
  ]);
});
