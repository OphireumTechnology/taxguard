import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA49Archive as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const doc = { ...scope, source_id: 'return', document_type: 'FINAL_RETURN', document_record_id: 'record',
  source_hash: 'digest', document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const ctx = { scope, caseRecord: scope, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [doc] };
const payload = { signed_engagement_letter: true, signed_return_pdf: true, form_8879: true,
  workpapers_bundle: true, workpaper_index_complete: true, audit_log_export: true, audit_trail_sealed: true,
  retention_category: 'RETURN' };
const dispatch = (input: unknown, actorRole = 'ea') => dispatchSpecializedAgent({ agentId: 'A49', actorRole, payload: input } as any);

test('pin the scoped return without locking the case', () => {
  const result = review(ctx as any, payload);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.case_archived, false);
  assert.deepEqual(result.structured_data.final_return_pin, { source_id: 'return', document_record_id: 'record',
    document_version: 2, source_hash: 'digest' });
});
test('missing, ambiguous, foreign and quarantined returns cannot qualify', () => {
  for (const evidence of [[], [doc, doc], [{ ...doc, tenant_id: 'other' }], [{ ...doc, quarantine_status: 'PENDING' }]]) {
    const result = review({ ...ctx, evidence } as any, payload);
    assert.equal(result.status, 'EVIDENCE_REQUIRED');
    assert.equal(result.structured_data.final_return_pin, null);
  }
});
test('dispatcher cannot certify caller claims or accept string flags', () => {
  assert.equal(dispatch(payload).structuredResult.readyForArchive, false);
  assert.throws(() => dispatch({ ...payload, form_8879: 'false' }));
  assert.throws(() => dispatch({ ...payload, final_return_copy: false }));
});
test('audit export cannot stand in for sealing or policy classification', () => {
  const result = review(ctx as any, { ...payload, audit_trail_sealed: false, retention_category: undefined });
  assert.deepEqual(result.structured_data.missing_artifacts, ['audit_trail_sealed', 'retention_category']);
});
test('deny client dispatch and mismatched cases', () => {
  assert.throws(() => dispatch(payload, 'client'));
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, client_id: 'other' } } as any, payload));
});

test('archive retry requires fresh review after a pin changes', () => {
  const expected_final_return_pin = review(ctx as any, payload).structured_data.final_return_pin;
  const input = { ...payload, expected_final_return_pin };
  assert.equal(review(ctx as any, input).structured_data.prior_pin_matched, true);
  for (const patch of [{ document_version: 3 }, { source_hash: 'replacement' }, { source_id: 'new' }, { document_record_id: 'new' }]) {
    const result = review({ ...ctx, evidence: [{ ...doc, ...patch }] } as any, input);
    assert.equal(result.status, 'EVIDENCE_REQUIRED');
    assert.equal(result.structured_data.final_return_pin, null);
    assert.deepEqual(result.findings[0]?.evidence_source_ids, []);
  }
  assert.throws(() => dispatch({ ...payload, expected_final_return_pin: {} }));
});
test('reject revoked staff and withhold pins on conflicting aliases', () => {
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, session_revoked: true } } as any, payload));
  const alias = { ...doc, document_type: 'OTHER', source_id: 'RETURN', document_record_id: 'other' };
  assert.equal(review({ ...ctx, evidence: [doc, alias] } as any, payload).structured_data.final_return_pin, null);
});
