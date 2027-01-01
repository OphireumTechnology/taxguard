import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA33RiskMateriality as run } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { AGENT_INPUT_FIELDS } from '../ai/agentInputFields';
import type { AuthorizedDocumentEvidence } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const doc: AuthorizedDocumentEvidence = {
  ...SCOPE, source_id: DOC_2, document_record_id: 'bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbbbb',
  document_status: 'VERIFIED', quarantine_status: 'CLEAN', document_version: 1, source_hash: '2'.repeat(64),
};
const pin = { source_id: DOC_2, document_version: 1, source_hash: doc.source_hash };
const risk_signal_evidence = { gross_income_cents: pin, disputed_position_cents: pin, has_foreign_reporting: pin, open_exceptions_by_severity: pin };
const input = { gross_income_cents: 1000000, disputed_position_cents: 50000, open_exceptions: 1,
  has_foreign_reporting: false, open_exceptions_by_severity: { LOW: 1 }, risk_signal_evidence };
function risk(payload: Record<string, unknown>, count: number | null = 1, evidence = [doc]) {
  return run({ scope: SCOPE, evidence, caseRecord: { preparationFacts: { open_points: count, approved_calculations: null } } } as unknown as Parameters<typeof run>[0], payload);
}
test('normalizes historical disagreement into conservative routing without inventing an approved policy', () => {
  const r = risk(input);
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.equal(r.structured_data.risk_score, 10);
  assert.equal(r.structured_data.risk_tier, 'HIGH');
  assert.equal(r.structured_data.score_provisional, true);
  assert.equal(r.structured_data.approved_thresholds_verified, false);
  assert.equal(r.structured_data.risk_signals_verified, false);
  assert.equal(r.structured_data.severity_inventory_verified, false);
  assert.equal(r.structured_data.auto_approval_permitted, false);
  assert.equal(r.structured_data.human_review_required, true);
  assert.deepEqual(r.structured_data.risk_signal_evidence, Object.fromEntries(Object.keys(risk_signal_evidence).map(k =>
    [k, { ...pin, document_record_id: doc.document_record_id }])));
  assert.deepEqual(r.findings[0].evidence_source_ids, [DOC_2]);
  // Absolute screen alone is CRITICAL; the relative screen alone is LOW.
  const other = { ...input, gross_income_cents: 1000000000, disputed_position_cents: 500000, open_exceptions: 0, open_exceptions_by_severity: {} };
  assert.equal(risk(other, 0).structured_data.risk_tier, 'CRITICAL');
  const legacy = dispatchSpecializedAgent({ agentId: 'A33', payload: other } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.equal(legacy.riskLevel, 'CRITICAL');
  assert.equal(legacy.structuredResult.score_provisional, true);
});

test('missing server counts, pins, severity inventory, or ratio never yields a complete risk review', () => {
  for (const [p, count, gap] of [
    [input, null, 'RECORDED_COUNT_UNAVAILABLE'],
    [{ ...input, risk_signal_evidence: {} }, 1, 'SIGNAL_EVIDENCE_MISSING'],
    [{ ...input, open_exceptions_by_severity: undefined }, 1, 'EXCEPTION_SEVERITY_BREAKDOWN_MISSING'],
    [{ ...input, gross_income_cents: 0 }, 1, 'MATERIALITY_RATIO_UNAVAILABLE'],
  ] as const) {
    const r = risk(p, count);
    assert.equal(r.status, 'EVIDENCE_REQUIRED');
    assert.ok((r.structured_data.evidence_gaps as string[]).includes(gap));
    assert.equal(r.structured_data.score_provisional, true);
  }
  const understated = risk(input, 2);
  assert.equal(understated.status, 'EVIDENCE_REQUIRED');
  assert.equal(Object.hasOwn(understated.structured_data, 'risk_score'), false);
  assert.equal(understated.structured_data.count_gap, 'FEWER_ENTERED_THAN_RECORDED');
});

test('invalid pin shape and stale versions/hashes are rejected, not marked verified', () => {
  for (const bad of [null, [], { invented_signal: pin }, { gross_income_cents: { ...pin, version: 1 } },
    { gross_income_cents: { ...pin, document_version: 0 } }, { gross_income_cents: { ...pin, source_hash: 'bad' } }])
    assert.throws(() => risk({ ...input, risk_signal_evidence: bad }), { code: 'INVALID_RISK_INPUT' });
  for (const bad of [{ ...pin, document_version: 2 }, { ...pin, source_hash: '3'.repeat(64) }])
    assert.throws(() => risk({ ...input, risk_signal_evidence: { ...risk_signal_evidence, gross_income_cents: bad } }), { code: 'STALE_EVIDENCE_CONFLICT' });
});

test('never accepts an ambiguous, foreign, quarantined or non-VERIFIED evidence source', () => {
  for (const evidence of [[], [doc, doc], [{ ...doc, tenant_id: 'foreign' }], [{ ...doc, client_id: 'foreign' }],
    [{ ...doc, tax_case_id: 'foreign' }], [{ ...doc, tax_year: 2024 }],
    [{ ...doc, quarantine_status: 'QUARANTINED' as const }], [{ ...doc, document_status: 'RELEASED' as const }]])
    assert.throws(() => risk(input, 1, evidence), { code: 'RISK_SIGNAL_SOURCE_UNAVAILABLE' });
});

test('generic API/UI contract includes the new bounded evidence field', () => {
  const spec = getWorkforceAgentSpec('A33');
  assert.ok(AGENT_INPUT_FIELDS.A33?.includes('risk_signal_evidence'));
  assert.ok(spec.authorized_inputs.includes('risk_signal_evidence'));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'ESCALATE', 'RETURN_FOR_CORRECTION']);
});

test('dispatcher persists scoped preview, rejects unauthorized staff, changed facts and approval, permits independent acknowledgement', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A33'));
  let count = 1;
  h.env.loadPreparationFacts = async () => ({ open_points: count, approved_calculations: null });
  const req = h.input({ payload: input, evidence_source_ids: [DOC_2], idempotency_key: 'a33-evidence-count-1' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', req), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', req), { status: 403 });
  const a = await h.dispatcher.executeAgent('executor', req);
  assert.equal(a.status, 'REVIEW_REQUIRED');
  assert.equal(h.store.advisories.size, 1);
  assert.equal((await h.dispatcher.executeAgent('executor', req)).advisory_id, a.advisory_id);
  const decision = { request_id: 'a33-review', advisory_id: a.advisory_id, scope: SCOPE,
    expected_evidence_fingerprint: a.evidence_fingerprint, rationale: 'Independently reviewed the provisional risk and evidence.', decision: 'ACKNOWLEDGE' as const };
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision), { status: 403 });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', { ...decision, decision: 'APPROVE_PROPOSAL' }), { code: 'WORKFORCE_DECISION_NOT_PERMITTED' });
  count = 2;
  await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision), { code: 'STALE_EVIDENCE_CONFLICT' });
  count = 1;
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer', decision)).decision, 'ACKNOWLEDGE');
  assert.equal(h.store.decisions.size, 1);
});

test('retry and acknowledgement fail after document verification downgrade or version change', async () => {
  for (const downgrade of [true, false]) {
    const h = createPerAgentHarness(getWorkforceAgentSpec('A33'));
    h.env.loadPreparationFacts = async () => ({ open_points: 1, approved_calculations: null });
    const req = h.input({ payload: input, evidence_source_ids: [DOC_2], idempotency_key: 'a33-stale-evidence-1' });
    const a = await h.dispatcher.executeAgent('executor', req);
    if (downgrade) {
      const load = h.env.loadEvidence;
      h.env.loadEvidence = async (...args) => (await load(...args)).map(e => ({ ...e, document_status: 'RELEASED' as const }));
    } else h.reviseEvidence(DOC_2);
    await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', {
      request_id: 'a33-stale', advisory_id: a.advisory_id, scope: SCOPE, expected_evidence_fingerprint: a.evidence_fingerprint,
      rationale: 'Independently reviewed the provisional risk and evidence.', decision: 'ACKNOWLEDGE',
    }), { code: 'STALE_EVIDENCE_CONFLICT' });
  }
});
