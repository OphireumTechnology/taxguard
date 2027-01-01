import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA43ClientCommunication as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: { ...scope, case_record_id: 'case-row', engagement_id: 'engagement', client_uid: 'client-user', preparer_uid: 'staff', reviewer_uid: 'reviewer', active_stage: 3, status: 'ACTIVE' }, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [] };
const dispatch = (payload: unknown) => dispatchSpecializedAgent({ agentId: 'A43', taxYear: 2025, payload } as any);
const update = { topic: 'Case review' };

test('case updates do not invent document requests', () => {
  const result = dispatch(update);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  const data = result.structuredResult as any;
  assert.equal(data.autoSent, false);
  assert.doesNotMatch(data.draftBody, /upload/i);
  assert.equal(data.template, 'CASE_UPDATE');
});
test('stateless preview is unsent and scoped draft keeps unverified labels out of the message', () => {
  const payload = { ...update, requested_items: ['W2', ' W2 '] };
  const data = review(ctx as any, payload).structured_data as any;
  assert.match((dispatch(payload).structuredResult as any).draftBody, /W2/);
  assert.doesNotMatch(data.draft_message, /W2/);
  assert.deepEqual(data.requested_items, ['W2']);
  assert.equal(data.communication_review_ready, false);
  assert.equal(data.recipient_checklist.length, 5);
  assert.equal(data.external_submission_allowed, false);
});
test('reject invalid recipient, header injection and malformed items', () => {
  for (const invalid of [{ recipient_role: 'staff' }, { topic: 'Case\nBcc: test' }, { requested_items: [4] }, { requested_items: Array(26).fill('W2') }])
    assert.throws(() => dispatch({ ...update, ...invalid }));
});
test('deny foreign case and inactive staff', () => {
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, client_id: 'other' } } as any, update));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, update));
});

test('both paths reject disguised links and deduplicate equivalent reminders', () => {
  for (const topic of ['ｈｔｔｐｓ：//example.org', 'name＠example.org', '\ufe0f']) {
    assert.throws(() => dispatch({ topic }));
    assert.throws(() => review(ctx as any, { topic }));
  }
  const input = { ...update, requested_items: ['Form  W2', 'form W2', 'Ｆorm W2'] };
  const body = (dispatch(input).structuredResult as any).draftBody;
  const scoped = review(ctx as any, input).structured_data;
  assert.doesNotMatch(String(scoped.draft_message), /W2/);
  assert.deepEqual(scoped.requested_items, ['Form W2']);
  assert.deepEqual(String(body).match(/^- .+$/gm), ['- Form W2']);
});
test('deny revoked staff and mismatched client selection', () => {
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, session_revoked: true } } as any, update),
    { code: 'COMMUNICATION_SCOPE_DENIED' });
  assert.throws(() => review(ctx as any, { ...update, recipient_client_id: 'other' }),
    { code: 'COMMUNICATION_SCOPE_DENIED' });
});
