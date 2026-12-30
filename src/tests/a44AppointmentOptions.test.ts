import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA44Appointment as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: scope, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [] };
const dispatch = (payload: unknown) => dispatchSpecializedAgent({ agentId: 'A44', payload } as any);
const at = (time: string) => '2099-01-02T' + time + 'Z';
const payload = {
  preferred_slots_iso: [at('10:00'), '2099-01-02T11:00+01:00', at('10:15'), at('11:45'), '2000-01-01T10:00Z'],
  free_windows: [{ start: at('10:00'), end: at('12:00') }],
  busy_windows: [{ start: at('10:30'), end: at('11:00') }],
};
test('deduplicate offsets, allow adjacent boundaries and exclude partial overlaps', () => {
  const result = review(ctx as any, payload);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.candidate_slots, [at('10:00:00.000')]);
  assert.equal(result.structured_data.calendar_booked, false);
  const data = dispatch(payload).structuredResult as any;
  assert.deepEqual(data.slots, result.structured_data.candidate_slots);
  assert.equal(data.availabilityVerified, false);
});
test('empty availability requests new preferences', () => {
  const data = dispatch({ ...payload, free_windows: [] }).structuredResult as any;
  assert.equal(data.proposedSlot, null);
  assert.equal(data.next, 'REQUEST_NEW_PREFERENCES');
});
test('reject invalid dates, missing offsets, inverted windows and invalid duration', () => {
  for (const patch of [{ preferred_slots_iso: ['2099-02-29T10:00Z'] }, { preferred_slots_iso: ['2099-01-01T10:00'] },
    { busy_windows: [{ start: at('11:00'), end: at('10:00') }] }, { duration_minutes: -1 }])
    assert.throws(() => dispatch({ ...payload, ...patch }));
});
test('deny foreign case and inactive staff', () => {
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, tenant_id: 'other' } } as any, payload));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, payload));
});

test('reserve setup and follow-up inside free windows without crossing busy time', () => {
  const input = { ...payload, preferred_slots_iso: ['10:00', '10:25', '11:00', '11:10', '11:20'].map(at),
    buffer_before_minutes: 10, buffer_after_minutes: 20 };
  const data = review(ctx as any, input).structured_data;
  assert.deepEqual(data.candidate_slots, [at('11:10:00.000')]);
  const proposal = dispatch(input).structuredResult;
  assert.deepEqual(proposal.slots, data.candidate_slots);
  assert.equal(proposal.bufferAfterMinutes, 20);
  assert.equal(data.buffer_before_minutes, 10);
  assert.deepEqual(dispatch({ ...payload, buffer_after_minutes: 1 }).structuredResult.slots, []);
});
test('reject malformed buffers and revoked staff', () => {
  for (const value of [-1, 481, 0.1, null, '10'])
    assert.throws(() => dispatch({ ...payload, buffer_before_minutes: value }));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, session_revoked: true } } as any, payload),
    { code: 'APPOINTMENT_SCOPE_DENIED' });
});
