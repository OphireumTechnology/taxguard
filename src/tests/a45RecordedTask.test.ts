import { test } from 'vitest';
import assert from 'node:assert/strict';
import { WorkforceDispatcher, getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { prepareTaskEvidence, taskFingerprint, type TaskFacts } from '../server/ai/workforce/taskEvidence';
import { createPerAgentHarness, PREPARER_UID, REVIEWER_UID, SCOPE } from './helpers/workforcePerAgentHarness';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';

const when = '2027-01-02T12:00:00.000Z', eventId = '11111111-1111-4111-8111-111111111111';
function fixture() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A45'));
  const facts: TaskFacts = { event: { event_id: eventId, action: 'CREATED', from_stage: null, to_stage: 1 },
    members: [{ uid: PREPARER_UID, case_role: 'preparer', role: 'accountant' },
      { uid: REVIEWER_UID, case_role: 'reviewer', role: 'senior_reviewer' }], duplicate_count: 0 };
  h.env.loadTaskFacts = async (record, query) => {
    assert.equal(record.tenant_id, SCOPE.tenant_id);
    assert.equal(record.client_id, SCOPE.client_id);
    assert.equal(record.tax_case_id, SCOPE.tax_case_id);
    assert.equal(query.title, 'Review records');
    return structuredClone(facts);
  };
  const d = new WorkforceDispatcher(h.env, h.store, () => when);
  const input = (payload: Record<string, unknown> = {}) => h.input({ idempotency_key: 'task-evidence-key-1',
    payload: { task_title: 'Review records', due_date: '2027-01-15', ...payload } });
  const judge = (a: WorkforceAdvisoryOutput, token = 'reviewer', decision: 'APPROVE_PROPOSAL' | 'REJECT_PROPOSAL' = 'APPROVE_PROPOSAL') =>
    d.recordHumanDecision(token, { scope: SCOPE, request_id: 'task-review-1', advisory_id: a.advisory_id, decision,
      rationale: 'Independent review of the task evidence.', expected_evidence_fingerprint: a.evidence_fingerprint });
  return { h, facts, d, input, judge };
}
test('A45 records current stage, assigned owner and duplicate screen; repeat returns the same advisory, not another task', async () => {
  const { h, d, input, judge } = fixture();
  const a = await d.executeAgent('executor', input());
  assert.equal(a.structured_data.recorded_source, 'CASE_EVENTS_AND_PRACTICE_TASKS');
  assert.deepEqual(a.structured_data.recorded_stage_event, { event_id: eventId, action: 'CREATED', from_stage: null, to_stage: 1 });
  assert.deepEqual(a.structured_data.proposed_assignee, { uid: PREPARER_UID, case_role: 'preparer', role: 'accountant' });
  assert.equal(a.structured_data.active_duplicate_count, 0);
  assert.equal(a.structured_data.task_persisted_authoritatively, false);
  assert.equal(a.authoritative_mutation, false);
  assert.deepEqual(a.structured_data.approval_blockers, []);
  assert.equal((await d.executeAgent('executor', input())).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  assert.equal([...h.store.jobs.values()][0].status, 'COMPLETED');
  await assert.rejects(judge(a, 'executor'), { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
  assert.equal((await judge(a)).decision, 'APPROVE_PROPOSAL');
  assert.equal(h.store.decisions.size, 1);
});
test('caller event references, duplicate tasks, absent facts, expired due dates and unassigned roles cannot authorize approval', async () => {
  for (const mode of ['forged-event', 'duplicate', 'unavailable', 'missing-owner', 'past', 'unsupported-role'] as const) {
    const { h, facts, d, input, judge } = fixture();
    const payload: Record<string, unknown> = {};
    if (mode === 'forged-event') payload.workflow_event_id = '22222222-2222-4222-8222-222222222222';
    if (mode === 'duplicate') facts.duplicate_count = 1;
    if (mode === 'unavailable') delete h.env.loadTaskFacts;
    if (mode === 'missing-owner') facts.members = [];
    if (mode === 'past') payload.due_date = '2027-01-01';
    if (mode === 'unsupported-role') payload.assignee_role = 'cpa';
    const a = await d.executeAgent('executor', input(payload));
    assert.deepEqual(a.permitted_decisions, ['REJECT_PROPOSAL'], mode);
    assert.ok((a.structured_data.approval_blockers as string[]).length > 0, mode);
    await assert.rejects(judge(a), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
    assert.equal((await judge(a, 'reviewer', 'REJECT_PROPOSAL')).decision, 'REJECT_PROPOSAL');
  }
});
test('changed duplicate evidence invalidates both retry and approval, but reviewer can reject', async () => {
  const { facts, d, input, judge } = fixture();
  const a = await d.executeAgent('executor', input());
  facts.duplicate_count++;
  await assert.rejects(d.executeAgent('executor', input()), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(judge(a), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal((await judge(a, 'reviewer', 'REJECT_PROPOSAL')).decision, 'REJECT_PROPOSAL');
});
test('changed stage facts before persistence fail the job with no advisory', async () => {
  const { h, facts, d, input } = fixture();
  let calls = 0;
  h.env.loadTaskFacts = async () => ({ ...structuredClone(facts), duplicate_count: calls++ });
  await assert.rejects(d.executeAgent('executor', input()), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(h.store.advisories.size, 0);
  assert.equal([...h.store.jobs.values()][0].status, 'FAILED');
});
test('modified stored output cannot be approved even with recomputed fingerprint', async () => {
  const { h, d, input, judge } = fixture();
  const a = await d.executeAgent('executor', input());
  const data = { ...a.structured_data, proposed_assignee: { uid: 'other', role: 'accountant', case_role: 'preparer' } };
  const fake = { ...a, structured_data: data, evidence_fingerprint: taskFingerprint(a.scope, a.evidence_pins, data, a.requested_by) };
  h.store.advisories.set(a.advisory_id, fake);
  await assert.rejects(judge(fake), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(h.store.decisions.size, 0);
});
test('foreign and unassigned actor cannot read facts; malformed sources fail closed', async () => {
  const { h, d, input } = fixture();
  let calls = 0;
  h.env.loadTaskFacts = async () => { calls++; return { event: null, members: [], duplicate_count: -1 }; };
  for (const who of ['other_tenant', 'unassigned']) await assert.rejects(d.executeAgent(who, input()));
  assert.equal(calls, 0);
  await assert.rejects(d.executeAgent('executor', input()), { code: 'TASK_EVIDENCE_SOURCE_INVALID' });
  assert.equal(h.store.advisories.size, 0);
});
test('catalog picks a current persisted stage event; CPA/EA ownership remains blocked until canonical assignment supports it', async () => {
  const { h, facts } = fixture();
  const r = (await h.env.loadCase(SCOPE.tenant_id, SCOPE))!;
  h.env.loadTaskFacts = async () => ({ ...facts, event: { event_id: eventId, action: 'ADVANCED', from_stage: 9, to_stage: 10 } });
  const a = await prepareTaskEvidence(h.env, { ...r, active_stage: 10 }, { task_title: 'Review records', task_kind: 'FINAL_QC' }, Date.parse(when));
  assert.equal(a.provenance.event_verified, true);
  assert.equal(a.assignee_role, 'cpa');
  assert.equal(a.proposed_assignee, null);
  assert.ok(a.approval_blockers.includes('ELIGIBLE_ASSIGNEE_NOT_RECORDED'));
});
