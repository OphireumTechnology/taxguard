import { expect, it } from 'vitest';
import { a10DecisionId, persistA10Decision } from '../server/ai/workforce/a10DuplicateWorkflow';
import type { WorkforceHumanDecisionRecord } from '../server/ai/workforce/contracts';

const key = a10DecisionId('tenant', 'advisory', 'reviewer', 'request');
const record = {
  decision_id: key, advisory_id: 'advisory', tenant_id: 'tenant', reviewer_uid: 'reviewer',
  decision: 'ACKNOWLEDGE', rationale: 'Reviewed duplicate records', recorded_at: '2026-01-01T00:00:00Z',
  bound_evidence_fingerprint: 'a'.repeat(64),
} as WorkforceHumanDecisionRecord;

it('separates request and tenant identities', () => {
  expect(key === a10DecisionId('other', 'advisory', 'reviewer', 'request')).toBe(false);
  expect(key === a10DecisionId('tenant', 'advisory', 'reviewer', 'next')).toBe(false);
});
it('recovers the original receipt after an ambiguous write without writing twice', async () => {
  const history: WorkforceHumanDecisionRecord[] = [];
  const store = {
    listAdvisoryDecisions: async () => history,
    recordDecisionAtomic: async () => { history.push(record); throw new Error('lost response'); },
  };
  await expect(persistA10Decision(store, record)).rejects.toThrow();
  const retry = await persistA10Decision(store, { ...record, recorded_at: '2026-01-02T00:00:00Z' });
  expect(retry.replay).toBe(true);
  expect(retry.recorded.recorded_at).toBe(record.recorded_at);
  expect(history.length).toBe(1);
});
it('refuses a changed disposition for the same request', async () => {
  const store = { listAdvisoryDecisions: async () => [record], recordDecisionAtomic: async () => record };
  await expect(persistA10Decision(store, { ...record, decision: 'DISMISS' })).rejects.toThrow();
});
