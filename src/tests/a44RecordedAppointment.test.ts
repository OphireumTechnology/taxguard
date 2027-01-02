import { test } from 'vitest';
import assert from 'node:assert/strict';
import { WorkforceDispatcher, getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { createPerAgentHarness, SCOPE } from './helpers/workforcePerAgentHarness';
import { appointmentFingerprint } from '../server/ai/workforce/appointmentEvidence';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';

const fixed = '2027-01-02T00:00:00.000Z', time = (hour: string) => '2027-01-04T' + hour + ':00.000Z';
const payload = {
  preferred_slots_iso: [time('10:00'), time('12:00'), time('14:00')],
  free_windows: [{ start: time('09:00'), end: time('16:00') }],
  duration_minutes: 30, buffer_before_minutes: 10, buffer_after_minutes: 5,
};
function fixture() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A44'));
  let flags: readonly boolean[] | null = [true, false, false], now = fixed, calls = 0;
  h.env.loadAppointmentConflicts = async (scope, windows) => {
    assert.equal(scope.client_id, SCOPE.client_id);
    assert.equal(scope.tenant_id, SCOPE.tenant_id);
    assert.equal(scope.preparer_uid, 'synthetic_preparer');
    assert.equal(windows[0].start, time('09:50'));
    assert.equal(windows[0].end, time('10:35'));
    calls++;
    return flags;
  };
  const dispatcher = new WorkforceDispatcher(h.env, h.store, () => now);
  const run = h.input({ payload, idempotency_key: 'appt-evidence-test' });
  const review = (a: WorkforceAdvisoryOutput, decision: 'APPROVE_PROPOSAL' | 'REJECT_PROPOSAL' = 'APPROVE_PROPOSAL', token = 'reviewer') =>
    dispatcher.recordHumanDecision(token, { request_id: 'appt-review', advisory_id: a.advisory_id, scope: SCOPE,
      expected_evidence_fingerprint: a.evidence_fingerprint, decision, rationale: 'Reviewed the conflict screened draft.' });
  return { ...h, dispatcher, run, review, flags: (next: readonly boolean[] | null) => { flags = next; }, now: (next: string) => { now = next; }, calls: () => calls };
}
test('durable draft excludes recorded conflicts, preserves exact UTC options and requires independent approval', async () => {
  const f = fixture(), a = await f.dispatcher.executeAgent('executor', f.run);
  assert.deepEqual(a.structured_data.candidate_slots, [time('12:00'), time('14:00')]);
  assert.equal(a.structured_data.conflict_source, 'RECORDED_APPOINTMENTS');
  assert.equal(a.structured_data.availability_verified, false);
  assert.equal(a.structured_data.calendar_booked, false);
  assert.equal(a.structured_data.approval_scope, 'CONFLICT_SCREENED_DRAFT_ONLY');
  assert.equal(f.store.jobs.values().next().value?.status, 'COMPLETED');
  assert.equal(f.store.advisories.size, 1);
  assert.equal((await f.dispatcher.executeAgent('executor', f.run)).advisory_id, a.advisory_id);
  assert.ok(f.calls() >= 4);
  const d = await f.review(a);
  assert.equal(d.authoritative_mutation, false);
  assert.equal(d.bound_evidence_fingerprint, a.evidence_fingerprint);
  assert.equal(f.store.decisions.size, 1);
});
test('unavailable conflict source never grants approval, even for plausible free windows', async () => {
  const f = fixture(); f.flags(null);
  const a = await f.dispatcher.executeAgent('executor', f.run);
  assert.deepEqual(a.structured_data.approval_blockers, ['RECORDED_CONFLICT_SCREEN_UNAVAILABLE']);
  assert.deepEqual(a.permitted_decisions, ['REJECT_PROPOSAL']);
  await assert.rejects(f.review(a), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
});
test('missing free windows and all-conflicted windows independently block draft approval', async () => {
  const f = fixture(), { free_windows: _, ...without } = payload;
  const a = await f.dispatcher.executeAgent('executor', { ...f.run, payload: without });
  assert.deepEqual(a.structured_data.approval_blockers, ['FREE_WINDOWS_NOT_SUPPLIED']);
  const g = fixture(); g.flags([true,true,true]);
  const b = await g.dispatcher.executeAgent('executor', g.run);
  assert.deepEqual(b.structured_data.candidate_slots, []);
  assert.deepEqual(b.structured_data.approval_blockers, ['NO_ELIGIBLE_CANDIDATE']);
  assert.deepEqual(b.permitted_decisions, ['REJECT_PROPOSAL']);
});
test('changed booking blocks replay and independent approval, and allows rejection', async () => {
  const f = fixture(), a = await f.dispatcher.executeAgent('executor', f.run);
  f.flags([true,true,false]);
  await assert.rejects(f.dispatcher.executeAgent('executor', f.run), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(f.review(a), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(f.store.decisions.size, 0);
  await f.review(a, 'REJECT_PROPOSAL');
});
test('conflict appearing during execution fails the job, saves no outdated advisory', async () => {
  const f = fixture(); let n = 0;
  f.env.loadAppointmentConflicts = async () => ++n === 1 ? [true,false,false] : [true,true,false];
  await assert.rejects(f.dispatcher.executeAgent('executor', f.run), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(f.store.advisories.size, 0);
  assert.equal(f.store.jobs.values().next().value?.status, 'FAILED');
});
test('forged durable output and legacy output cannot approve', async () => {
  const f = fixture(), a = await f.dispatcher.executeAgent('executor', f.run);
  f.store.advisories.set(a.advisory_id, { ...a, structured_data: { ...a.structured_data, candidate_slots: [time('10:00')] } });
  await assert.rejects(f.review(a), { code: 'STALE_EVIDENCE_CONFLICT' });
  const corrupt = { ...a.structured_data, calendar_booked: true };
  const b = { ...a, structured_data: corrupt, evidence_fingerprint: appointmentFingerprint(a.scope, a.evidence_pins, corrupt, a.requested_by) };
  f.store.advisories.set(a.advisory_id, b);
  await assert.rejects(f.review(b), { code: 'STALE_EVIDENCE_CONFLICT' });
});
test('expired candidates and changed assignment cannot approve', async () => {
  const f = fixture(), a = await f.dispatcher.executeAgent('executor', f.run);
  f.now('2027-01-05T00:00:00.000Z');
  await assert.rejects(f.review(a), { code: 'STALE_EVIDENCE_CONFLICT' });
  const g = fixture(), b = await g.dispatcher.executeAgent('executor', g.run);
  const old = g.env.loadCase;
  g.env.loadCase = async (...args) => { const c = await old(...args); return c && { ...c, reviewer_uid: 'replacement_reviewer' }; };
  await assert.rejects(g.review(b), { code: 'WORKFORCE_REVIEWER_ROLE_DENIED' });
});
test('cross-tenant and unassigned execution cannot read scheduling data; maker cannot approve', async () => {
  const f = fixture();
  await assert.rejects(f.dispatcher.executeAgent('other_tenant', f.run));
  await assert.rejects(f.dispatcher.executeAgent('unassigned', f.run));
  assert.equal(f.calls(),0);
  const a = await f.dispatcher.executeAgent('executor', f.run);
  await assert.rejects(f.review(a, 'APPROVE_PROPOSAL', 'executor'));
  assert.equal(f.store.decisions.size,0);
});
test('malformed conflict result and caller spoofed availability never satisfy the source contract', async () => {
  const f = fixture(); f.flags([true]);
  await assert.rejects(f.dispatcher.executeAgent('executor', f.run), { code: 'APPOINTMENT_CONFLICT_SOURCE_INVALID' });
  const g = fixture(); delete g.env.loadAppointmentConflicts;
  const a = await g.dispatcher.executeAgent('executor', { ...g.run, payload: { ...payload, availability_verified: true, recorded_conflicts: [] } });
  assert.equal(a.structured_data.availability_verified, false);
  assert.deepEqual(a.permitted_decisions, ['REJECT_PROPOSAL']);
});
