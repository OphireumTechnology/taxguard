import { expect, it } from 'vitest';
import { a10DecisionReceipt, a10DecisionId, persistA10Decision } from '../server/ai/workforce/a10DuplicateWorkflow';
import { WorkforceError, type WorkforceHumanDecisionRecord } from '../server/ai/workforce/contracts';

const key = a10DecisionId('tenant', 'advisory', 'reviewer', 'request');
const record = {
  decision_id: key, advisory_id: 'advisory', tenant_id: 'tenant', reviewer_uid: 'reviewer',
  decision: 'ACKNOWLEDGE', rationale: 'Reviewed duplicate records', recorded_at: '2026-01-01T00:00:00Z',
  bound_evidence_fingerprint: 'a'.repeat(64), bound_evidence_versions: [] as never[], client_id: 'client', tax_case_id: 'case', tax_year: 2026, agent_id: 'A10', reviewer_role: 'reviewer',
  synthetic_staging_gate_used: true, authoritative_mutation: false,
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
  // The answer was lost but the decision was saved: it is found by reading, never by writing again.
  expect(await persistA10Decision(store, record)).toMatchObject({ replay: true, recorded: { decision_id: key } });
  expect(history.length).toBe(1);
  const retry = await persistA10Decision(store, { ...record, recorded_at: '2026-01-02T00:00:00Z' });
  expect(retry.replay).toBe(true);
  expect(retry.recorded.recorded_at).toBe(record.recorded_at);
  expect(history.length).toBe(1);
});
it('refuses a changed disposition for the same request', async () => {
  const store = { listAdvisoryDecisions: async () => [record], recordDecisionAtomic: async () => record };
  await expect(persistA10Decision(store, { ...record, decision: 'DISMISS' })).rejects.toThrow();
});

function race(winner: WorkforceHumanDecisionRecord[]) {
  let reads = 0;
  let writes = 0;
  const store = {
    listAdvisoryDecisions: async () => ++reads === 1 ? [] : winner,
    recordDecisionAtomic: async () => {
      writes++;
      throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
    },
  };
  return { result: persistA10Decision(store, record), writes: () => writes };
}

it('recovers the matching winner after a concurrent insert', async () => {
  const attempt = race([record]);
  expect((await attempt.result).replay).toBe(true);
  expect(attempt.writes()).toBe(1);
});
it('rejects another reviewer even with the same receipt ID', async () => {
  await expect(race([{ ...record, reviewer_uid: 'other' }]).result).rejects.toThrow();
});
it('rejects a conflicting winner', async () => {
  await expect(race([{ ...record, decision: 'DISMISS' }]).result).rejects.toThrow();
});
it('rejects ambiguous history', async () => {
  await expect(race([record, record]).result).rejects.toThrow();
});
it('does not repeat an unconfirmed write', async () => {
  const attempt = race([]);
  await expect(attempt.result).rejects.toThrow();
  expect(attempt.writes()).toBe(1);
});

it('keeps internal storage columns out of receipts and evidence', () => {
  const pin = { source_id: 'a', document_record_id: 'b', document_version: 1,
    source_hash: 'a'.repeat(64), private_note: 'internal' };
  const stored = { ...record, internal_column: 'internal', bound_evidence_versions: [pin] };
  const receipt = a10DecisionReceipt(stored);
  expect('internal_column' in receipt).toBe(false);
  expect('private_note' in receipt.bound_evidence_versions[0]).toBe(false);
  expect(receipt.decision_id).toBe(record.decision_id);
  expect(receipt.recorded_at).toBe(record.recorded_at);
  pin.document_version = 2;
  expect(receipt.bound_evidence_versions[0].document_version).toBe(1);
  expect(Object.isFrozen(receipt)).toBe(true);
  expect(Object.isFrozen(receipt.bound_evidence_versions)).toBe(true);
  expect(Object.isFrozen(receipt.bound_evidence_versions[0])).toBe(true);
});
