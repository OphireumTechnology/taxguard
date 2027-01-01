import { it } from 'vitest';
import { throws, strictEqual, rejects } from 'node:assert';
import { digest } from '../server/ai/gateway/ModelPromptResolver';
import { createDocumentDuplicateHandler, inspectSelectedDocumentDuplicates as inspect } from '../server/ai/documents/DocumentDuplicateAdvisory';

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

it('rejects accessor slots before reading evidence', () => {
  let reads = 0;
  const rows = Object.defineProperty([row], 0, { get() { reads++; return row; } });
  throws(() => inspect(rows));
  strictEqual(reads, 0);
});

it('rejects an iterator that substitutes a different evidence selection', () => {
  const rows = [row];
  Object.defineProperty(rows, Symbol.iterator, { value: function* () { yield row; } });
  throws(() => inspect(rows));
});

it('accepts frozen evidence arrays from the governed reader', () => {
  strictEqual(inspect(Object.freeze([row])).duplicate_groups.length, 0);
});

it('does not serialize unvalidated document fields in the governed handler', async () => {
  let reads = 0;
  const evidence = [{ ...row, get source_hash() { reads++; return row.source_hash; } }];
  const context = {
    agent_id: 'A10', purpose: 'DOCUMENT_DUPLICATE_CHECK', workflow_stage: 3,
    root_id: 'root', operation_id: 'operation', decision_id: 'decision', attempt: 1,
    scope: { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026 },
    evidence_source_ids: [row.source_id],
  };
  const executor = { async execute() {
    return {
      output: { capability_id: 'document.read', evidence },
      provenance: { root_id: 'root', operation_id: 'operation', capability_version: '1',
        input_hash: digest({ source_ids: context.evidence_source_ids }), output_hash: 'invalid' },
      status: 'ADVISORY', human_review_required: true, authoritative_mutation: false, provider_export_allowed: false,
    };
  } };
  const handler = createDocumentDuplicateHandler(executor as unknown as Parameters<typeof createDocumentDuplicateHandler>[0], 'synthetic');
  await rejects(handler(context as unknown as Parameters<typeof handler>[0], new AbortController().signal));
  strictEqual(reads, 0);
});
