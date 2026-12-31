import { it, expect } from 'vitest';
import { createA10ProcessingGuard, AiWorkforceRequestError, lostA10Access, shouldRecheckA10Decision, retainA10Drafts, a10DraftKey, selectedA10Disposition, createA10DecisionRequests } from '../services/aiWorkforceService';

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

it('retires closed and replaced review attempts while preserving unchanged retries', () => {
  let seq = 0;
  const requests = createA10DecisionRequests(() => String(++seq));
  const retry = (id: string) => requests.requestId(id, 'v1', 'ESCALATE', 'Check both uploads');
  const ids = ['open', 'closed', 'changed'].map(retry);
  requests.retainSnapshots(new Map([['open', 'v1'], ['changed', 'v2']]));
  expect(retry('open')).toBe(ids[0]);
  expect(retry('closed') === ids[1]).toBe(false);
  expect(retry('changed') === ids[2]).toBe(false);
});

it('removes retired reviewer notes and choices without mutating prior state', () => {
  const drafts = { open: 'Review both documents', closed: 'DISMISS' };
  const retained = retainA10Drafts(drafts, new Set(['open']));
  expect(retained.open).toBe(drafts.open);
  expect(retained.closed).toBe(undefined);
  expect(drafts.closed).toBe('DISMISS');
  expect(retainA10Drafts(retained, new Set(['open']))).toBe(retained);
  expect(Object.keys(retainA10Drafts(retained, new Set())).length).toBe(0);
});

it('stops decision reconciliation on access loss and keeps transient failures recoverable', () => {
  for (const error of [
    new AiWorkforceRequestError(401, 'WORKFORCE_AUTH_REQUIRED'),
    new AiWorkforceRequestError(403, 'FORBIDDEN'),
    new AiWorkforceRequestError(409, 'SESSION_CHANGED'),
    new AiWorkforceRequestError(503, 'SESSION_CHANGED'),
  ]) {
    expect(lostA10Access(error)).toBe(true);
    expect(shouldRecheckA10Decision(error, 'request')).toBe(false);
  }
  for (const error of [new TypeError('network'), new AiWorkforceRequestError(503, 'UNAVAILABLE')]) {
    expect(lostA10Access(error)).toBe(false);
    expect(shouldRecheckA10Decision(error, 'request')).toBe(true);
  }
});

it('skips delayed processing after leaving and returning to Stage Three', async () => {
  const guard = createA10ProcessingGuard();
  const old = guard.capture();
  guard.invalidate();
  guard.invalidate();
  let calls = 0;
  const process = async () => ++calls;
  expect(await old(process)).toBe(undefined);
  expect(calls).toBe(0);
  expect(await guard.capture()(process)).toBe(1);
});

it('discards a processing result when review access changes in flight', async () => {
  const guard = createA10ProcessingGuard();
  const pending = guard.capture()(async () => 'previous case');
  guard.invalidate();
  expect(await pending).toBe(undefined);
});

it('avoids retry lookups for obsolete failures while preserving access loss', async () => {
  const guard = createA10ProcessingGuard();
  const run = guard.capture();
  const failed = run(async () => { throw new TypeError('offline'); });
  const denied = run(async () => { throw new AiWorkforceRequestError(403, 'FORBIDDEN'); }).catch(lostA10Access);
  guard.invalidate();
  expect(await failed).toBe(undefined);
  expect(await denied).toBe(true);
});

it('blocks a follow-up read when the stage changes during receipt verification', async () => {
  const guard = createA10ProcessingGuard();
  let reads = 0;
  async function verify() {
    const current = guard.checkpoint();
    await Promise.resolve();
    if (current()) reads++;
  }
  const pending = verify();
  guard.invalidate();
  guard.invalidate();
  await pending;
  expect(reads).toBe(0);
  await verify();
  expect(reads).toBe(1);
});

it('invalidates all pending review checkpoints on loss of access', () => {
  const guard = createA10ProcessingGuard();
  const submission = guard.checkpoint();
  const decision = guard.checkpoint();
  guard.invalidate();
  expect(submission()).toBe(false);
  expect(decision()).toBe(false);
  expect(guard.checkpoint()()).toBe(true);
});

it('a stopped agent is not lost access: the page keeps its selection and says who stopped it, while every other refusal still clears it', () => {
  expect(lostA10Access(new AiWorkforceRequestError(403, 'WORKFORCE_KILL_SWITCH_ACTIVE'))).toBe(false);
  expect(shouldRecheckA10Decision(new AiWorkforceRequestError(403, 'WORKFORCE_KILL_SWITCH_ACTIVE'), 'request')).toBe(false);
  for (const [status, code] of [[403, 'FORBIDDEN'], [403, 'A10_SCOPE_DENIED'], [403, 'CROSS_TENANT_ATTEMPT'], [403, ''], [401, 'WORKFORCE_KILL_SWITCH_ACTIVE']] as const)
    expect(lostA10Access(new AiWorkforceRequestError(status, code)), code).toBe(true);
});
