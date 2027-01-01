import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA41TaxNotice } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { AGENT_INPUT_FIELDS } from '../ai/agentInputFields';
import { createPerAgentHarness, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const actor = { uid: 'tester', tenant_id: SCOPE.tenant_id, status: 'active', role: 'ea' };
const doc = { ...SCOPE, source_id: DOC_2, document_record_id: 'bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbbbb',
  source_hash: '2'.repeat(64), document_version: 1, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const payload = { notice_code: 'CP2000', notice_date: '2026-02-01', printed_due_date: '2026-03-01',
  notice_source_id: DOC_2, notice_document_version: 1, review_as_of_date: '2026-03-01' };
function run(extra: Record<string, unknown> = {}) {
  return runA41TaxNotice({ scope: SCOPE, actor, caseRecord: SCOPE, evidence: [doc] } as unknown as Parameters<typeof runA41TaxNotice>[0],
    { ...payload, ...extra });
}
test('version-bound timing flags upcoming, same-day and passed supplied dates, without confirming legal deadlines', () => {
  for (const [date, timing, days, urgent] of [
    ['2026-02-28', 'PRINTED_DATE_UPCOMING', 1, false],
    ['2026-03-01', 'PRINTED_DATE_TODAY', 0, true],
    ['2026-03-02', 'PRINTED_DATE_PASSED', -1, true],
  ] as const) {
    const a = run({ review_as_of_date: date });
    const r = a.structured_data;
    assert.equal(a.status, 'REVIEW_REQUIRED');
    assert.equal(r.next_action, urgent ? 'URGENT_CPA_EA_REVIEW' : 'CPA_EA_REVIEW');
    assert.equal(a.findings[0]?.severity, urgent ? 'CRITICAL' : 'HIGH');
    assert.equal(r.printed_date_timing, timing);
    assert.equal(r.days_to_printed_date, days);
    assert.equal(r.review_date_source, 'CALLER_SUPPLIED');
    assert.equal(r.notice_document_version_matched, true);
    assert.equal(r.notice_code_verified, false);
    assert.equal(r.printed_due_date_verified, false);
    assert.equal(r.deadline_confirmed, false);
    assert.equal(r.calculated_due_date, null);
    assert.equal(r.response_sent, false);
  }
});
test('missing, stale and unsupported metadata never yields a timing assessment', () => {
  for (const [extra, action] of [
    [{ notice_document_version: undefined }, 'VERIFY_NOTICE_VERSION'],
    [{ notice_document_version: 2 }, 'REFRESH_NOTICE_METADATA'],
    [{ notice_code: 'CP9999' }, 'CLASSIFY_NOTICE'],
    [{ printed_due_date: undefined }, 'VERIFY_PRINTED_DATE'],
    [{ notice_source_id: undefined }, 'OBTAIN_NOTICE'],
  ] as const) {
    const a = run(extra);
    assert.equal(a.status, 'EVIDENCE_REQUIRED');
    assert.equal(a.structured_data.next_action, action);
    assert.equal(a.structured_data.proposed_due_date, null);
    assert.equal(a.structured_data.printed_date_timing, 'NOT_ASSESSED');
    assert.equal(a.structured_data.days_to_printed_date, null);
  }
  for (const review_as_of_date of ['2026-02-29', '2026-01-31', '2026-03-01T00:00:00Z', 20260301, null])
    assert.throws(() => run({ review_as_of_date }), { code: 'TAX_NOTICE_INVALID_INPUT' });
  const legacy = run({ review_as_of_date: undefined, notice_document_version: undefined });
  assert.equal(legacy.structured_data.proposed_due_date, '2026-03-01');
  assert.equal(legacy.structured_data.printed_date_timing, 'NOT_ASSESSED');
  assert.equal(legacy.structured_data.notice_document_version_matched, false);
});
test('A41 generic input contract and experimental path keep unverified timing explicitly unavailable', () => {
  assert.ok(AGENT_INPUT_FIELDS.A41?.includes('review_as_of_date'));
  assert.ok(getWorkforceAgentSpec('A41').authorized_inputs.includes('review_as_of_date'));
  const a = dispatchSpecializedAgent({ agentId: 'A41', payload } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.equal(a.structuredResult.printedDateTiming, 'NOT_ASSESSED');
  assert.equal(a.structuredResult.responseDeadlineIso, null);
  assert.equal(a.structuredResult.evidenceVerified, false);
});
test('dispatcher persists exact notice metadata and rechecks pins and evidence classification on retries and human review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A41'));
  const req = h.input({ payload, evidence_source_ids: [DOC_2], idempotency_key: 'a41-printed-date-triage' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', req), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', req), { status: 403 });
  const a = await h.dispatcher.executeAgent('executor', req);
  assert.equal(a.structured_data.days_to_printed_date, 0);
  assert.deepEqual(a.structured_data.notice_source_evidence, { ...a.evidence_pins[0], document_status: 'VERIFIED' });
  assert.equal(a.authoritative_mutation, false);
  assert.equal(a.external_submission_allowed, false);
  assert.equal((await h.dispatcher.executeAgent('executor', req)).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...req, payload: { ...payload, review_as_of_date: '2026-03-02' } }),
    { code: 'WORKFORCE_IDEMPOTENCY_KEY_REUSED' });
  const decision = { request_id: 'a41-review', advisory_id: a.advisory_id, scope: SCOPE,
    expected_evidence_fingerprint: a.evidence_fingerprint, decision: 'ACKNOWLEDGE' as const,
    rationale: 'Reviewed the supplied dates and notice metadata independently.' };
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision), { status: 403 });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', { ...decision, decision: 'APPROVE_PROPOSAL' }),
    { code: 'WORKFORCE_DECISION_NOT_PERMITTED' });
  const load = h.env.loadEvidence;
  h.env.loadEvidence = async (...args) => (await load(...args)).map(item => ({ ...item, document_status: 'RELEASED' as const }));
  await assert.rejects(h.dispatcher.executeAgent('executor', req), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(h.store.decisions.size, 0);
  h.env.loadEvidence = load;
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer', decision)).authoritative_mutation, false);
  assert.equal(h.store.decisions.size, 1);
});
