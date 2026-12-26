import { it } from 'vitest';
import { throws, strictEqual } from 'node:assert';
import { inspectSelectedDocumentDuplicates as inspect } from '../server/ai/documents/DocumentDuplicateAdvisory';

const id = (n: number) => 'aaaaaaaa-0000-4000-8000-' + String(n).padStart(12, '0');
const row = {
  source_id: id(1), document_record_id: id(2), document_status: 'VERIFIED',
  document_version: 1, quarantine_status: 'CLEAN', source_hash: 'a'.repeat(64),
} as const;

it('rejects inherited fields disguised by a combined key', () => {
  const { source_hash, source_id, ...rest } = row;
  const forged = Object.assign(Object.create({ source_hash, source_id }), rest, { 'source_hash,source_id': true });
  throws(() => inspect([forged]));
});

it('rejects accessor-backed evidence without reading the getter', () => {
  let reads = 0;
  const evidence = { ...row, get source_hash() { reads++; return row.source_hash; } };
  throws(() => inspect([evidence]));
  strictEqual(reads, 0);
});

it('rejects hidden fields on the document metadata', () => {
  throws(() => inspect([Object.defineProperty({ ...row }, 'extra', { value: true })]));
});

it('counts distinct records once across multiple sources', () => {
  const alias = { ...row, source_id: id(3) };
  strictEqual(inspect([row, alias]).duplicate_groups.length, 0);
  const other = { ...row, source_id: id(4), document_record_id: id(5) };
  strictEqual(inspect([row, alias, other]).duplicate_groups[0].document_record_ids.length, 2);
});

it('rejects inconsistent versions for one record', () => {
  throws(() => inspect([row, { ...row, source_id: id(3), document_version: 2 }]));
});
