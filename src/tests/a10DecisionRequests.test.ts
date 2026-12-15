import { it, expect } from 'vitest';
import { a10DraftKey, selectedA10Disposition, createA10DecisionRequests } from '../services/aiWorkforceService';

it('preserves a pending A10 request across retries and interleaved advisories', () => {
  let seq = 0;
  const requests = createA10DecisionRequests(() => String(++seq));
  const id = (a = 'a', f = 'v1', d = 'ESCALATE', r = 'Review both uploads') =>
    requests.requestId(a, f, d, r);
  expect(id()).toBe('a10-dec-1');
  expect(id('b')).toBe('a10-dec-2');
  expect(id('a', 'v1', 'ESCALATE', ' Review both uploads ')).toBe('a10-dec-1');
  expect(id('a', 'v2')).toBe('a10-dec-3');
  expect(id('a', 'v2', 'DISMISS')).toBe('a10-dec-4');
  expect(id('a', 'v2', 'DISMISS', 'Confirmed separate records')).toBe('a10-dec-5');
  requests.clear('b');
  expect(id('b')).toBe('a10-dec-6');
  expect(id('a', 'v2', 'DISMISS', 'Confirmed separate records')).toBe('a10-dec-5');
});

it('keeps drafts only for the same advisory, evidence, requester and decision set', () => {
  const review = { advisory_id: 'a', job_id: 'j', requested_by: 'staff', evidence_fingerprint: 'v1',
    permitted_decisions: ['ESCALATE', 'DISMISS'] };
  const key = a10DraftKey(review);
  expect(a10DraftKey({ ...review, permitted_decisions: ['DISMISS', 'ESCALATE'] })).toBe(key);
  for (const patch of [{ advisory_id: 'b' }, { job_id: 'k' }, { requested_by: 'other' },
    { evidence_fingerprint: 'v2' }, { permitted_decisions: ['DISMISS'] }]) {
    expect(a10DraftKey({ ...review, ...patch }) === key).toBe(false);
  }
  expect(selectedA10Disposition(review.permitted_decisions, undefined)).toBe(undefined);
  expect(selectedA10Disposition(['DISMISS'], 'ESCALATE')).toBe(undefined);
  expect(selectedA10Disposition(review.permitted_decisions, 'ESCALATE')).toBe('ESCALATE');
});
