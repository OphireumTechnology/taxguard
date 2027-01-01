import { test } from 'vitest';
import assert from 'node:assert/strict';
import { digest } from '../server/ai/gateway/ModelPromptResolver';
import { createDocumentDuplicateHandler } from '../server/ai/documents/DocumentDuplicateAdvisory';

const source_id = 'aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa';
async function inspect(change: Record<string, unknown>, version = 1, duringRead?: (caller: any, read: any) => void, extraOutput: Record<string, unknown> = {}) {
  const row = { source_id, document_record_id: 'bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb',
    document_status: 'RELEASED', quarantine_status: 'CLEAN', document_version: 1, source_hash: 'a'.repeat(64) };
  const output = { capability_id: 'document.read', evidence: [row], ...extraOutput };
  const provenance = { root_id: 'root', operation_id: 'op', capability_version: '1', evidence: [row],
    input_hash: digest({ source_ids: [source_id] }), output_hash: digest(output), ...change };
  row.document_version = version;
  const executor = { execute: async (_token: string, request: any) => {
    duringRead?.(caller, request.context);
    return { output, provenance, status: 'ADVISORY', human_review_required: true,
    authoritative_mutation: false, provider_export_allowed: false };
  } };
  const caller = {
    root_id: 'root', operation_id: 'op', agent_id: 'A10', purpose: 'DOCUMENT_DUPLICATE_CHECK',
    workflow_stage: 3, evidence_source_ids: [source_id], attempt: 1, decision_id: 'test', scope: { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026 },
  } as const;
  return createDocumentDuplicateHandler(executor as any, 'synthetic')(caller, new AbortController().signal);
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

test('A10 discards reads when the caller switches cases or attempts', async () => {
  await assert.rejects(inspect({}, 1, caller => { caller.scope.tax_case_id = 'other'; }));
  await assert.rejects(inspect({}, 1, caller => { caller.attempt++; }));
});
test('A10 isolates executor scope and rejects changed tenant', async () => {
  let original: any;
  await assert.rejects(inspect({}, 1, (caller, read) => {
    original = caller;
    read.scope.tenant_id = 'other';
  }));
  assert.equal(original.scope.tenant_id, 'tenant');
});
test('A10 rejects selection drift even with a matching output digest', async () => {
  await assert.rejects(inspect({}, 1, caller => { caller.evidence_source_ids.length = 0; }));
});

test('A10 rejects extra document content even when the digest matches', async () => {
  await assert.rejects(inspect({}, 1, undefined, { document_text: 'synthetic' }), /AI_INVALID_STRUCTURED_OUTPUT/);
});
test('A10 accepts direct read correlation and rejects foreign gateway identifiers', async () => {
  assert.equal((await inspect({ run_id: null, attempt_id: null }) as any).status, 'ADVISORY');
  for (const change of [{ run_id: 'foreign' }, { attempt_id: 'foreign' }, { run_id: '', attempt_id: '' }]) {
    await assert.rejects(inspect(change), /AI_INVALID_STRUCTURED_OUTPUT/);
  }
});
