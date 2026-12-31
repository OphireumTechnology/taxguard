import { expect, it } from 'vitest';
import { digest } from '../server/ai/gateway/ModelPromptResolver';
import { createDocumentDuplicateHandler } from '../server/ai/documents/DocumentDuplicateAdvisory';

const id = (n: number) => 'aaaaaaaa-aaaa-4aaa-8aaa-' + String(n).padStart(12, '0');
const row = (n: number) => ({
  source_id: id(n), document_record_id: id(n+10), document_version: 1,
  source_hash: 'a'.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN'
});
const result = () => ({
  status: 'ADVISORY', human_review_required: true, authoritative_mutation: false,
  provider_export_allowed: false,
  output: { capability_id: 'document.read', evidence: [row(2), row(1)] },
  provenance: { capability_version: '1', input_hash: digest({ source_ids: [id(1), id(2)] }),
    output_hash: digest({ capability_id: 'document.read', evidence: [row(2), row(1)] }), root_id: id(20), operation_id: id(21), evidence: [row(1), row(2), row(3)] }
});
function run(response: ReturnType<typeof result>) {
  // Digests of what was asked and returned, so that each case below is refused for its own reason.
  response.provenance.input_hash ||= digest({ source_ids: [id(1), id(2)] });
  response.provenance.output_hash ||= digest(response.output);
  const handler = createDocumentDuplicateHandler({ execute: async () => response } as never, 'synthetic');
  return handler({
    root_id: id(20), operation_id: id(21), agent_id: 'A10', workflow_stage: 3,
    decision_id: id(23), attempt: 1,
    scope: { tenant_id: id(24), client_id: id(25), tax_case_id: id(26), tax_year: 2026 },
    purpose: 'DOCUMENT_DUPLICATE_CHECK', evidence_source_ids: [id(1), id(2)]
  } as never, new AbortController().signal);
}

it('allows reordered selected documents and excludes unrelated authorized evidence', async () => {
  await expect(run(result())).resolves.toEqual({
    operation_id: id(21), agent_id: 'A10', status: 'ADVISORY', human_review_required: true,
    action_executed: false, evidence_source_ids: [id(1), id(2)], finding_codes: ['EVIDENCE_REQUIRED']
  });
});

const failures: Record<string, (r: ReturnType<typeof result>) => void> = {
  receipt: r => { r.provenance.output_hash = '0'.repeat(64); },
  selection: r => { r.provenance.input_hash = digest({ source_ids: [id(3)] }); },
  substitution: r => { r.output.evidence[0] = row(3); },
  omission: r => { r.output.evidence.pop(); },
  stale: r => { r.provenance.evidence[0]!.document_version++; },
  replay: r => { r.provenance.operation_id = id(22); },
  ambiguous: r => { r.provenance.evidence.push(row(1)); },
  input: r => { r.provenance.input_hash = 'f'.repeat(64); },
  digest: r => { r.provenance.output_hash = 'f'.repeat(64); },
  export: r => { r.provider_export_allowed = true; }
};
for (const [name, change] of Object.entries(failures)) {
  it('refuses ' + name, async () => {
    const response = result();
    change(response);
    if (name === 'substitution' || name === 'omission') response.provenance.output_hash = digest(response.output);
    await expect(run(response)).rejects.toThrow('AI_INVALID_STRUCTURED_OUTPUT');
  });
}
