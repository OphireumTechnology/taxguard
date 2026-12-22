import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA42Amendment as review } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const item = { line: '1a', original_cents: 20, corrected_cents: 15, source_id: 'doc', document_version: 2 };
const payload = { original_tax_cents: 40, corrected_tax_cents: 40, amendment_reason: 'Revised wages', amendment_items: [item] };
const doc = { ...scope, source_id: 'doc', document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const ctx = { scope, caseRecord: scope, actor: { tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [doc] };
const dispatch = (input: unknown) => dispatchSpecializedAgent({ agentId: 'A42', payload: input } as any);

test('unchanged tax still requires review of revised wages', () => {
  const result = review(ctx as any, payload);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.findings?.[0]?.evidence_source_ids, ['doc']);
  const data = result.structured_data as any;
  assert.equal(data.changes[0].delta, -5);
  assert.equal(data.amendment_filed, false);
  assert.ok(data.steps.includes('REQUEST_APPROVED_PROCEDURE'));
  const proposal = dispatch(payload).structuredResult as any;
  assert.equal(proposal.evidenceVerified, false);
  assert.deepEqual(proposal.changes, data.changes);
});
test('reject missing, fractional, unsafe or duplicate inputs', () => {
  for (const value of [undefined, '40', 0.1, -1, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => dispatch({ ...payload, original_tax_cents: value }), /AMENDMENT_INVALID_INPUT/);
  assert.throws(() => dispatch({ ...payload, amendment_items: [item, { ...item, line: '1A' }] }));
});
test('reject mismatched actor and unavailable evidence', () => {
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, tenant_id: 'other' } } as any, payload));
  for (const evidence of [[], [doc, doc], [{ ...doc, client_id: 'other' }], [{ ...doc, document_version: 1 }], [{ ...doc, quarantine_status: 'PENDING' }]])
    assert.throws(() => review({ ...ctx, evidence } as any, payload));
});
