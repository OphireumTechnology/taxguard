import { test } from 'vitest';
import assert from 'node:assert/strict';
import { digest } from '../server/ai/gateway/ModelPromptResolver';
import { createDocumentDuplicateHandler } from '../server/ai/documents/DocumentDuplicateAdvisory';

const source_id = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa';
async function inspect(change: Record<string, unknown>, version = 1) {
  const row = { source_id, document_record_id: 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb',
    document_status: 'RELEASED', quarantine_status: 'CLEAN', document_version: 1, source_hash: 'a'.repeat(64) };
  const output = { capability_id: 'document.read', evidence: [row] };
  const provenance = { root_id: 'root', operation_id: 'op', capability_version: '1', evidence: [row],
    input_hash: digest({ source_ids: [source_id] }), output_hash: digest(output), ...change };
  row.document_version = version;
  const executor = { execute: async () => ({ output, provenance, status: 'ADVISORY', human_review_required: true,
    authoritative_mutation: false, provider_export_allowed: false }) };
  return createDocumentDuplicateHandler(executor as any, 'synthetic')({
    root_id: 'root', operation_id: 'op', agent_id: 'A10', purpose: 'DOCUMENT_DUPLICATE_CHECK',
    workflow_stage: 3, evidence_source_ids: [source_id], attempt: 1, decision_id: 'test', scope: {} as any,
  }, new AbortController().signal);
}
test('A10 accepts matching document read provenance', async () => {
  assert.equal((await inspect({}) as any).status, 'ADVISORY');
});
test('A10 rejects provenance for a different selection', async () => {
  await assert.rejects(inspect({ input_hash: digest({ source_ids: [] }) }));
});
test('A10 rejects a stale output digest despite matching evidence rows', async () => {
  await assert.rejects(inspect({}, 2));
});
test('A10 rejects a different read contract', async () => {
  await assert.rejects(inspect({ capability_version: '2' }));
});
