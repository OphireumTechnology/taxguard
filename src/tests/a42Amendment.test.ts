import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA42Amendment as review } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const item = { line: '1a', original_cents: 20, corrected_cents: 15, source_id: 'doc', document_version: 2 };
const payload = { original_tax_cents: 40, corrected_tax_cents: 40, amendment_reason: 'Revised wages', amendment_items: [item] };
const doc = { ...scope, source_id: 'doc', document_version: 2, document_record_id: 'doc-record', source_hash: 'a'.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const ctx = { scope, caseRecord: { ...scope, status: 'ACTIVE', client_uid: 'client-user' }, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [doc] };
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

test('bind original version to a distinct scoped evidence reference when provided', () => {
  const input = { ...payload, original_filing_version: 1 };
  assert.ok((review(ctx as any, input).structured_data as any).steps.includes('OBTAIN_ORIGINAL_FILING_SOURCE'));
  const linked = { ...input, original_filing_source_id: 'filed' };
  const filed = { ...doc, source_id: 'filed', document_version: 1, document_record_id: 'filed-record', source_hash: 'b'.repeat(64) };
  const invoke = (evidence: object[]) => review({ ...ctx, evidence } as any, linked);
  const result = invoke([doc, filed]);
  assert.deepEqual(result.findings[0]?.evidence_source_ids, ['filed', 'doc']);
  assert.equal(result.structured_data.original_version_matched, true);
  assert.equal(result.structured_data.amendment_review_ready, false);
  for (const patch of [{ document_version: 3 }, { tenant_id: 'foreign' }, { quarantine_status: 'BLOCKED' }])
    assert.throws(() => invoke([doc, { ...filed, ...patch }]), { code: 'AMENDMENT_SOURCE_UNAVAILABLE' });
});
test('reject revoked sessions and conflicting versions of changed evidence', () => {
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, session_revoked: true } } as any, payload),
    { code: 'AMENDMENT_SCOPE_DENIED' });
  assert.throws(() => review({ ...ctx, evidence: [doc, { ...doc, document_version: 3 }] } as any, payload),
    { code: 'AMENDMENT_SOURCE_UNAVAILABLE' });
});
