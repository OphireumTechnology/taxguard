import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA57HallucinationVerification as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const pin = { source_id: 'doc', document_version: 2, source_hash: 'digest' };
const doc = { ...scope, ...pin, document_record_id: 'record', document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const ctx = { scope, caseRecord: scope, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [doc] };
const claim = { claim_id: 'c1', text: 'private_text', evidence_source_ids: ['doc'], evidence_pins: [pin] };
const input = { claims: [claim] };
const dispatch = (payload: unknown, actorRole = 'ea') => dispatchSpecializedAgent({
  agentId: 'A57', tenantId: 'firm', actorRole, payload,
} as any);

test('matching versions require semantic review and omit claim text', () => {
  const result = review(ctx as any, input);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.references_matched, 1);
  assert.equal(result.structured_data.supported_count, 0);
  assert.doesNotMatch(JSON.stringify(result), /private_text/);
});
test('stale, duplicate, foreign and quarantined documents cannot qualify', () => {
  for (const evidence of [[doc, doc], [{ ...doc, source_hash: 'new' }], [{ ...doc, document_version: 3 }],
    [{ ...doc, tenant_id: 'other' }], [{ ...doc, quarantine_status: 'PENDING' }]]) {
    const result = review({ ...ctx, evidence } as any, input);
    assert.equal(result.status, 'EVIDENCE_REQUIRED');
    assert.deepEqual(result.findings[0]?.evidence_source_ids, []);
  }
});
test('dispatcher cannot trust payload documents or arbitrary citations', () => {
  const result = dispatch({ evidence: [doc], claims: [claim, { text: 'other', authority_citations: ['unsupported'] }] });
  assert.equal(result.structuredResult.unsupportedCount, 2);
});
test('reject empty, malformed and duplicate claims', () => {
  for (const claims of [[], [null], [claim, claim], [{ ...claim, evidence_source_ids: [1] }]])
    assert.throws(() => dispatch({ claims }));
});
test('deny unauthorized actors and mismatched cases', () => {
  assert.throws(() => dispatch(input, 'client'));
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, client_id: 'other' } } as any, input));
});

test('record-bound references cannot transfer to another record with identical content', () => {
  const payload = { claims: [{ ...claim, evidence_pins: [{ ...pin, document_record_id: 'record' }] }] };
  assert.equal(review(ctx as any, payload).structured_data.references_matched, 1);
  for (const document_record_id of ['replacement', '', undefined]) {
    const result = review({ ...ctx, evidence: [{ ...doc, document_record_id }] } as any, payload);
    assert.equal(result.status, 'EVIDENCE_REQUIRED');
    assert.deepEqual(result.findings[0]?.evidence_source_ids, []);
    assert.doesNotMatch(JSON.stringify(result), /replacement/);
  }
});

test('reject malformed record pins before looking up evidence', () => {
  for (const document_record_id of [null, '', ' ', 12])
    assert.throws(() => dispatch({ claims: [{ ...claim, evidence_pins: [{ ...pin, document_record_id }] }] }));
});

test('deny revoked and unidentified claim reviewers', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, input), /CLAIM_SCOPE_DENIED/);
});
