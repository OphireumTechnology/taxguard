import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { createPerAgentHarness, DOC_1, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const payload = { rejection_code: 'IND-031-04', rejection_source_id: DOC_1, return_source_id: DOC_2, rejected_return_version: 1 };
function setup() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A40'));
  let downgraded: string | null = null;
  const load = h.env.loadEvidence;
  h.env.loadEvidence = async (...args) => (await load(...args)).map(e => ({
    ...e, document_status: e.source_id === downgraded ? 'RELEASED' as const : 'VERIFIED' as const,
  }));
  const req = h.input({ payload, evidence_source_ids: [DOC_1, DOC_2], idempotency_key: 'a40-rejection-evidence' });
  return { h, req, downgrade: (id: string | null) => { downgraded = id; } };
}
test('A40 stores distinct exact source evidence and never asserts the typed code or snapshot approval was verified', async () => {
  const { h, req } = setup();
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', req), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', req), { status: 403 });
  const a = await h.dispatcher.executeAgent('executor', req);
  assert.equal(a.status, 'REVIEW_REQUIRED');
  assert.equal(a.structured_data.rejection_code_verified, false);
  assert.equal(a.structured_data.approved_return_snapshot_verified, false);
  assert.equal(a.structured_data.return_modified, false);
  assert.equal(a.structured_data.resubmission_authorized, false);
  assert.equal(a.authoritative_mutation, false);
  assert.equal(a.external_submission_allowed, false);
  const expected = Object.fromEntries(a.evidence_pins.map(p => [p.source_id, p]));
  assert.deepEqual(a.structured_data.source_evidence, { rejection_notice: expected[DOC_1], return_snapshot: expected[DOC_2] });
  assert.equal((await h.dispatcher.executeAgent('executor', req)).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
});
test('A40 retries and independent decisions reject unchanged-version evidence downgraded from VERIFIED', async () => {
  for (const id of [DOC_1, DOC_2]) {
    const { h, req, downgrade } = setup();
    const a = await h.dispatcher.executeAgent('executor', req);
    const decision = { request_id: 'a40-decision', advisory_id: a.advisory_id, scope: SCOPE,
      expected_evidence_fingerprint: a.evidence_fingerprint, decision: 'ACKNOWLEDGE' as const,
      rationale: 'Independently checked the draft rejection and return evidence.' };
    await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision), { status: 403 });
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', { ...decision, decision: 'APPROVE_PROPOSAL' }), { code: 'WORKFORCE_DECISION_NOT_PERMITTED' });
    downgrade(id);
    await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision), { code: 'STALE_EVIDENCE_CONFLICT' });
    assert.equal(h.store.decisions.size, 0);
    downgrade(null);
    const reviewed = await h.dispatcher.recordHumanDecision('reviewer', decision);
    assert.equal(reviewed.authoritative_mutation, false);
    assert.equal(reviewed.decision, 'ACKNOWLEDGE');
    assert.equal(h.store.decisions.size, 1);
  }
});
