import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, SCOPE } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { AuthorizedDocumentEvidence, WorkforceAdvisoryOutput, WorkforceCaseRecord } from '../server/ai/workforce/contracts';

async function setup() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A42'));
  const docs: AuthorizedDocumentEvidence[] = [1, 2, 3].map(i => ({
    ...SCOPE, source_id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${i}`,
    document_record_id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${i}`, document_version: 1,
    source_hash: String(i).repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN',
  }));
  let record = (await h.env.loadCase(SCOPE.tenant_id, SCOPE))!;
  h.env.loadCase = async () => record;
  h.env.loadEvidence = async (tenant, _scope, ids) => docs.filter(d => d.tenant_id === tenant && ids.includes(d.source_id));
  const full = {
    original_tax_cents: 400, corrected_tax_cents: 350, amendment_reason: 'Corrected documented wages and loss',
    original_filing_source_id: docs[0].source_id, original_filing_version: 1,
    procedure_id: 'procedure-review-v1', procedure_source_id: docs[2].source_id, procedure_document_version: 1,
    amendment_items: [
      { line: '1a', original_cents: 100, corrected_cents: 200, source_id: docs[1].source_id, document_version: 1 },
      { line: '8z', original_cents: 150, corrected_cents: 100, source_id: docs[1].source_id, document_version: 1 },
    ],
  };
  const run = (payload: Record<string, unknown> = full, key = 'a42-idempotent-one') =>
    h.dispatcher.executeAgent('executor', h.input({ payload, idempotency_key: key, evidence_source_ids: docs.map(d => d.source_id) }));
  const approve = (adv: WorkforceAdvisoryOutput, decision: 'APPROVE_PROPOSAL' | 'ESCALATE' = 'APPROVE_PROPOSAL', token = 'reviewer') =>
    h.dispatcher.recordHumanDecision(token, { request_id: 'review-a42', advisory_id: adv.advisory_id,
      scope: SCOPE, expected_evidence_fingerprint: adv.evidence_fingerprint, decision,
      rationale: 'Synthetic independent amendment workflow review.' });
  return { h, docs, full, run, approve, setCase: (patch: Partial<WorkforceCaseRecord>) => { record = { ...record, ...patch }; } };
}

test('missing original, changed items or procedure evidence cannot grant approval; escalation remains', async () => {
  const f = await setup();
  const draft = await f.h.dispatcher.executeAgent('executor', f.h.input());
  assert.equal(draft.structured_data.amendment_review_ready, false);
  assert.deepEqual(draft.structured_data.approval_blockers, [
    'ORIGINAL_FILING_EVIDENCE_REQUIRED', 'CHANGED_ITEMS_REQUIRED', 'APPROVED_PROCEDURE_EVIDENCE_REQUIRED',
  ]);
  assert.ok(!draft.permitted_decisions.includes('APPROVE_PROPOSAL'));
  await assert.rejects(() => f.approve(draft), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
  assert.equal((await f.approve(draft, 'ESCALATE')).authoritative_mutation, false);
});
test('verified separate references, line deltas and independent durable proposal decision', async () => {
  const f = await setup();
  const advice = await f.run();
  const data = advice.structured_data;
  assert.equal(data.amendment_review_ready, true);
  assert.equal(data.net_change_cents, -50);
  assert.deepEqual((data.changes as any[]).map(row => row.delta), [100, -50]);
  assert.equal(data.procedure_approved, false);
  assert.equal(data.amendment_authorized, false);
  assert.equal(data.amendment_filed, false);
  assert.equal(advice.evidence_pins.length, 3);
  assert.equal(advice.external_submission_allowed, false);
  assert.ok(advice.permitted_decisions.includes('APPROVE_PROPOSAL'));
  assert.equal((await f.run()).advisory_id, advice.advisory_id);
  await assert.rejects(() => f.approve(advice, 'APPROVE_PROPOSAL', 'executor'), { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
  const decision = await f.approve(advice);
  assert.equal(decision.authoritative_mutation, false);
  assert.equal(decision.bound_evidence_fingerprint, advice.evidence_fingerprint);
  assert.equal(f.h.store.decisions.get(advice.advisory_id)?.length, 1);
});
test('typed procedure code alone, even with original and changes, never clears evidence gate', async () => {
  const f = await setup();
  const { procedure_source_id: _source, procedure_document_version: _version, ...payload } = f.full;
  const draft = await f.run(payload);
  assert.deepEqual(draft.structured_data.approval_blockers, ['APPROVED_PROCEDURE_EVIDENCE_REQUIRED']);
  await assert.rejects(() => f.approve(draft), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
});
test('cannot reuse original or identical document bytes as new evidence or procedure', async () => {
  const f = await setup();
  await assert.rejects(() => f.run({ ...f.full, procedure_source_id: f.docs[0].source_id }), { code: 'AMENDMENT_SOURCE_UNAVAILABLE' });
  f.docs[1] = { ...f.docs[1], source_hash: f.docs[0].source_hash };
  await assert.rejects(() => f.run(), { code: 'AMENDMENT_SOURCE_UNAVAILABLE' });
});
test('downgraded procedure evidence and case-state change invalidate approval, and retries refuse stale case', async () => {
  const f = await setup();
  const advice = await f.run();
  f.docs[2] = { ...f.docs[2], document_status: 'RELEASED' };
  await assert.rejects(() => f.approve(advice), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(() => f.run(), { code: 'AMENDMENT_SOURCE_UNAVAILABLE' });
  f.docs[2] = { ...f.docs[2], document_status: 'VERIFIED' };
  f.setCase({ status: 'READY' });
  await assert.rejects(() => f.run(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(() => f.approve(advice), { code: 'STALE_EVIDENCE_CONFLICT' });
});
test('stored coherent amount tampering and legacy approval are refused', async () => {
  const f = await setup();
  const advice = await f.run();
  const altered = { ...advice, structured_data: { ...advice.structured_data, corrected_tax_cents: 300, net_change_cents: -100 } };
  f.h.store.advisories.set(advice.advisory_id, altered);
  await assert.rejects(() => f.approve(advice), { code: 'STALE_EVIDENCE_CONFLICT' });
  f.h.store.advisories.set(advice.advisory_id, { ...advice, structured_data: { ...advice.structured_data, amendment_schema: 'legacy' } });
  await assert.rejects(() => f.approve(advice), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
});
test('signed amendment line values are permitted without making tax totals negative', async () => {
  const f = await setup();
  const advice = await f.run({ ...f.full, amendment_items: [{ ...f.full.amendment_items[0],
    original_cents: -100, corrected_cents: -150 }] });
  assert.equal((advice.structured_data.changes as any[])[0].delta, -50);
});
test('unsafe signed change arithmetic cannot create an advisory', async () => {
  const f = await setup();
  await assert.rejects(() => f.run({ ...f.full, amendment_items: [{ ...f.full.amendment_items[0],
    original_cents: -Number.MAX_SAFE_INTEGER, corrected_cents: Number.MAX_SAFE_INTEGER }] }), { code: 'AMENDMENT_INVALID_INPUT' });
});
