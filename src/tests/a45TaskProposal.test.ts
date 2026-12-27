import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA45TaskProposal as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: scope, workflow_stage: 4, actor: { tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [] };
const payload = { task_title: 'Review records', workflow_event_id: 'event-1' };
const dispatch = (patch = {}, tenantId = 'firm') => dispatchSpecializedAgent({
  agentId: 'A45', tenantId, clientId: 'client', taxCaseId: 'case', taxYear: 2025,
  workflowStage: 4, actorUid: 'staff', actorRole: 'ea', payload: { ...payload, ...patch },
}).structuredResult;

test('both handlers agree without inventing deadlines or committing tasks', () => {
  const result = review(ctx as any, payload);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.deduplication_key, dispatch().deduplicationKey);
  assert.equal(dispatch().dueDate, null);
  assert.equal(dispatch().committed, false);
  assert.deepEqual(result.structured_data.provenance, dispatch().provenance);
});
test('retry identity survives editing but separates tenants and events', () => {
  const key = dispatch().deduplicationKey;
  assert.equal(key, dispatch({ task_title: ' REVIEW   records ', assignee_role: 'ea', due_date: '2028-02-29' }).deduplicationKey);
  assert.notEqual(key, dispatch({}, 'other').deduplicationKey);
  assert.notEqual(key, dispatch({ workflow_event_id: 'event-2' }).deduplicationKey);
});
test('reject missing title, invalid dates, roles and event IDs', () => {
  for (const patch of [{ task_title: undefined }, { due_date: '2027-02-29' }, { assignee_role: 'client' }, { workflow_event_id: [] }])
    assert.throws(() => dispatch(patch));
});
test('deny foreign cases and inactive actors', () => {
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, client_id: 'other' } } as any, payload));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, payload));
});
