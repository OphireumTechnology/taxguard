import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, DOC_2, SCOPE, REVIEWER_UID } from './helpers/workforcePerAgentHarness';

const spec = getWorkforceAgentSpec('A35');
const payload = { second_level_review_signed: true, reconciliations_tied: true, citations_verified: true,
  critical_diagnostics: 0, open_exceptions: 0, reviewed_version: 1, return_source_id: DOC_2 };
const facts = (points = 0, serious = 0) => ({ open_points: points, serious_diagnostics: serious,
  approved_calculations: 1, returns: { current: 1, approved: 1, quality_passed: 0, authorized: 0, released: 0, signed: null } });
function harness() {
  const h = createPerAgentHarness(spec);
  h.env.loadPreparationFacts = async () => facts();
  return h;
}
const input = (h: ReturnType<typeof harness>) => h.input({ payload, evidence_source_ids: [DOC_2], idempotency_key: 'a35-check' });
const decision = (a: WorkforceAdvisoryOutput) => ({
  request_id: 'a35-review', advisory_id: a.advisory_id, scope: SCOPE, expected_evidence_fingerprint: a.evidence_fingerprint,
  rationale: 'Independently reviewed the QC checklist and evidence.', decision: 'ACKNOWLEDGE' as const,
});

test('scoped QC persists a pinned advisory and requires independent disposition, never release approval', async () => {
  const h = harness(), req = input(h);
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', req), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', req), { status: 403 });
  const a = await h.dispatcher.executeAgent('executor', req);
  assert.equal(a.status, 'ADVISORY');
  assert.equal(a.structured_data.recorded_qc_counts_complete, true);
  assert.deepEqual(a.structured_data.return_evidence_pin, a.evidence_pins[0]);
  assert.equal((await h.dispatcher.executeAgent('executor', req)).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision(a)), { status: 403 });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', { ...decision(a), decision: 'APPROVE_PROPOSAL' }), { code: 'WORKFORCE_DECISION_NOT_PERMITTED' });
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer', decision(a))).authoritative_mutation, false);
  assert.equal(a.structured_data.release_authorized, false);
});

test('same-byte return verification downgrade invalidates replay and ACK but permits correction', async () => {
  const h = harness(), req = input(h);
  const a = await h.dispatcher.executeAgent('executor', req);
  const load = h.env.loadEvidence;
  h.env.loadEvidence = async (...args) => (await load(...args)).map(doc => ({ ...doc, document_status: 'RELEASED' as const }));
  await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision(a)), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(h.store.decisions.size, 0);
  const correction = await h.dispatcher.recordHumanDecision('reviewer', { ...decision(a), decision: 'RETURN_FOR_CORRECTION' });
  assert.equal(correction.authoritative_mutation, false);
});

test('unknown facts require remediation, and a new open point invalidates previous evidence', async () => {
  const h = harness(), req = input(h);
  let points: number | null = null;
  h.env.loadPreparationFacts = async () => ({ ...facts(), open_points: points });
  const missing = await h.dispatcher.executeAgent('executor', req);
  assert.equal(missing.status, 'REVIEW_REQUIRED');
  assert.equal(missing.structured_data.recorded_qc_counts_complete, false);
  points = 0;
  await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
  const ready = await h.dispatcher.executeAgent('executor', { ...req, idempotency_key: 'a35-fresh' });
  assert.equal(ready.status, 'ADVISORY');
  points = 1;
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision(ready)), { code: 'STALE_EVIDENCE_CONFLICT' });
});

test('fresh decision authority rejects client alias and stage movement without writing', async () => {
  for (const mode of ['client', 'stage'] as const) {
    const h = harness(), a = await h.dispatcher.executeAgent('executor', input(h));
    const original = h.env.loadCase;
    let reads = 0;
    h.env.loadCase = async (...args) => {
      const c = await original(...args);
      return c && ++reads === 2 ? { ...c, ...(mode === 'client' ? { client_uid: REVIEWER_UID } : { active_stage: 15 }) } : c;
    };
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision(a)), { code: 'WORKFORCE_AUTHORITY_CHANGED' });
    assert.equal(h.store.decisions.size, 0);
  }
});
