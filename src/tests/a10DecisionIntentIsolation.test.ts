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

const interrupted = (code: string) => Object.assign(new Error('history unavailable'), { code });

test('A10 rechecks access before retrying a preflight transaction and detects existing decisions', async () => {
  for (const code of ['40001', '40P01']) {
    const events: string[] = [];
    const result = await persistA10Decision({
      listAdvisoryDecisions: async () => {
        events.push('read');
        if (events.length === 1) throw interrupted(code);
        return [fixture()];
      },
      recordDecisionAtomic: async () => { events.push('write'); return fixture(); },
    }, fixture(), async () => { events.push('authorize'); });
    assert.equal(result.replay, true);
    assert.deepEqual(events, ['read', 'authorize', 'read', 'authorize']);
  }
});

test('A10 stops on lost access or repeated transaction failure', async () => {
  for (const revoked of [true, false]) {
    let reads = 0, writes = 0;
    await assert.rejects(persistA10Decision({
      listAdvisoryDecisions: async () => { reads++; throw interrupted('40001'); },
      recordDecisionAtomic: async () => { writes++; return fixture(); },
    }, fixture(), async () => { if (revoked) throw new Error('revoked'); }));
    assert.equal(reads, revoked ? 1 : 2);
    assert.equal(writes, 0);
  }
});

test('A10 reconciles a lost acknowledgement after a disconnected confirmation without rewriting', async () => {
  for (const code of ['08006', 'EPIPE']) {
    let reads = 0, writes = 0;
    const result = await persistA10Decision({
      listAdvisoryDecisions: async () => {
        if (++reads === 1) return [];
        if (reads === 2) throw interrupted(code);
        return [fixture()];
      },
      recordDecisionAtomic: async () => { writes++; throw interrupted('ECONNRESET'); },
    }, fixture(), async () => {});
    assert.equal(result.replay, true);
    assert.equal(reads, 3);
    assert.equal(writes, 1);
  }
});
