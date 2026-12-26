import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA43ClientCommunication as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: scope, actor: { tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [] };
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
test('both handlers prepare identical reminders with confirmation steps', () => {
  const payload = { ...update, requested_items: ['W2', ' W2 '] };
  const data = review(ctx as any, payload).structured_data as any;
  assert.equal(data.draft_message, (dispatch(payload).structuredResult as any).draftBody);
  assert.equal(data.draft_message.match(/W2/g).length, 1);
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
