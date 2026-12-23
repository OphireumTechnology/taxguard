import { test } from 'vitest';
import assert from 'node:assert/strict';
import { persistA10Decision } from '../server/ai/workforce/a10DuplicateWorkflow';

function fixture() {
  return { tenant_id: 'tenant', advisory_id: 'advisory', decision_id: 'decision', agent_id: 'A10',
    reviewer_uid: 'reviewer', decision: 'ACKNOWLEDGE', recorded_at: '2026-12-23T12:00:00.000Z',
    bound_evidence_versions: [{ source_id: 'source', document_version: 1 }] } as any;
}

test('A10 preserves submitted evidence while refreshing authorization', async () => {
  const input = fixture();
  const rows: any[] = [];
  const result = await persistA10Decision({
    listAdvisoryDecisions: async () => rows,
    recordDecisionAtomic: async row => { rows.push(row); return row; },
  }, input, async () => { input.bound_evidence_versions[0].document_version = 2; });
  assert.equal(result.recorded.bound_evidence_versions[0].document_version, 1);
  assert.equal(rows.length, 1);
});

test('A10 rejects matching receipt and history when storage changed the decision', async () => {
  const rows: any[] = [];
  await assert.rejects(persistA10Decision({
    listAdvisoryDecisions: async () => rows,
    recordDecisionAtomic: async (row: any) => {
      row.decision = 'ESCALATE';
      rows.push(row);
      return row;
    },
  }, fixture()), { code: 'CONCURRENT_DECISION_CONFLICT' });
  assert.equal(rows.length, 1);
});

test('A10 replay returns only receipt fields without rewriting history', async () => {
  const result = await persistA10Decision({
    listAdvisoryDecisions: async () => [{ ...fixture(), internal_note: 'private' }],
    recordDecisionAtomic: async () => { throw new Error('unexpected write'); },
  }, fixture());
  assert.equal(result.replay, true);
  assert.ok(!('internal_note' in result.recorded));
});
