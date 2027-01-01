import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { createPerAgentHarness, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const spec = getWorkforceAgentSpec('A34');
const payload = { workpapers_complete: true, unresolved_diagnostics: 0 };
const facts = (serious: number | null, open: number | null) =>
  ({ serious_diagnostics: serious, open_points: open, approved_calculations: null });

test('A34 cannot report a complete review when server facts are missing or invalid', async () => {
  for (const [serious, open] of [[null, 0], [0, null], [-1, 0], [0, 1.5]] as const) {
    const h = createPerAgentHarness(spec);
    h.env.loadPreparationFacts = async () => facts(serious, open);
    const a = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_2] }));
    assert.equal(a.status, 'REVIEW_REQUIRED');
    assert.equal(a.structured_data.recorded_facts_complete, false);
    assert.equal(a.structured_data.attestation_recorded, false);
    assert.equal(a.structured_data.workflow_advanced, false);
  }
});

test('A34 preserves entered count, recorded minimum and open points as separate evidence', async () => {
  const h = createPerAgentHarness(spec);
  h.env.loadPreparationFacts = async () => facts(3, 2);
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_2] }));
  assert.equal(a.status, 'REVIEW_REQUIRED');
  assert.equal(a.structured_data.entered_unresolved_diagnostics, 0);
  assert.equal(a.structured_data.unresolved_diagnostics, 3);
  assert.equal(a.structured_data.recorded_serious_diagnostics, 3);
  assert.equal(a.structured_data.recorded_open_points, 2);
  assert.equal(a.structured_data.diagnostic_count_disagreement, true);
  assert.match(a.findings[0].summary, /Reconcile the 0 entered diagnostics with the 3 serious diagnostics/);
  const missing = await h.dispatcher.executeAgent('executor', h.input({ payload: { workpapers_complete: true }, evidence_source_ids: [DOC_2] }));
  assert.equal(missing.structured_data.entered_unresolved_diagnostics, null);
  assert.equal(missing.structured_data.unresolved_diagnostics, null);
  assert.equal(missing.status, 'REVIEW_REQUIRED');
});

test('stable verified state permits replay and independent acknowledgement only', async () => {
  const h = createPerAgentHarness(spec);
  h.env.loadPreparationFacts = async () => facts(0, 0);
  const req = h.input({ payload, evidence_source_ids: [DOC_2], idempotency_key: 'a34-stable' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', req), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', req), { status: 403 });
  const a = await h.dispatcher.executeAgent('executor', req);
  assert.equal(a.status, 'ADVISORY');
  assert.equal(a.structured_data.recorded_facts_complete, true);
  assert.equal((await h.dispatcher.executeAgent('executor', req)).advisory_id, a.advisory_id);
  const decision = { request_id: 'a34-review', advisory_id: a.advisory_id, scope: SCOPE,
    expected_evidence_fingerprint: a.evidence_fingerprint, rationale: 'Independently read the review checklist.',
    decision: 'ACKNOWLEDGE' as const };
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision), { status: 403 });
  h.reassignReviewer();
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', { ...decision, decision: 'APPROVE_PROPOSAL' }), { code: 'WORKFORCE_DECISION_NOT_PERMITTED' });
  const receipt = await h.dispatcher.recordHumanDecision('reviewer', decision);
  assert.equal(receipt.authoritative_mutation, false);
  assert.equal(h.store.decisions.size, 1);
});

test('verification-only changes invalidate retries and acknowledgement but allow correction', async () => {
  for (const upgraded of [false, true]) {
    const h = createPerAgentHarness(spec);
    h.env.loadPreparationFacts = async () => facts(0, 0);
    let verified = !upgraded;
    const original = h.env.loadEvidence;
    h.env.loadEvidence = async (...args) => (await original(...args)).map(e =>
      ({ ...e, document_status: verified ? 'VERIFIED' as const : 'RELEASED' as const }));
    const req = h.input({ payload, evidence_source_ids: [DOC_2], idempotency_key: 'a34-state' });
    const a = await h.dispatcher.executeAgent('executor', req);
    verified = !verified;
    await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
    h.reassignReviewer();
    const decision = { request_id: 'a34-stale', advisory_id: a.advisory_id, scope: SCOPE,
      expected_evidence_fingerprint: a.evidence_fingerprint, rationale: 'Verification state changed.',
      decision: 'ACKNOWLEDGE' as const };
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision), { code: 'STALE_EVIDENCE_CONFLICT' });
    assert.equal(h.store.decisions.size, 0);
    const receipt = await h.dispatcher.recordHumanDecision('reviewer', { ...decision, decision: 'RETURN_FOR_CORRECTION' });
    assert.equal(receipt.authoritative_mutation, false);
  }
});

test('changed recorded facts invalidate retries and acknowledgement', async () => {
  const h = createPerAgentHarness(spec);
  let serious = 0;
  h.env.loadPreparationFacts = async () => facts(serious, 0);
  const req = h.input({ payload, evidence_source_ids: [DOC_2], idempotency_key: 'a34-facts' });
  const a = await h.dispatcher.executeAgent('executor', req);
  serious = 1;
  await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
  h.reassignReviewer();
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', {
    request_id: 'a34-facts', advisory_id: a.advisory_id, scope: SCOPE,
    expected_evidence_fingerprint: a.evidence_fingerprint, rationale: 'Reviewed the prior checklist.',
    decision: 'ACKNOWLEDGE',
  }), { code: 'STALE_EVIDENCE_CONFLICT' });
});
