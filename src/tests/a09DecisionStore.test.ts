import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';

async function save(change = {}, policy = {}, retry = false, rationale = 'Reviewed collection',
  onInsert?: (lockedReads: number) => void, role = 'reviewer') {
  const input = {
    agent_id: 'A09', advisory_id: 'a', decision_id: 'd', tenant_id: 't', client_id: 'c',
    tax_case_id: 'case', tax_year: 2026, bound_evidence_fingerprint: 'snapshot',
    bound_evidence_versions: [{ source_id: 's', document_record_id: 'r', document_version: 1, source_hash: 'a'.repeat(64) }],
    reviewer_uid: 'reviewer', reviewer_role: role as 'reviewer', decision: 'ACKNOWLEDGE',
    rationale, synthetic_staging_gate_used: false,
    authoritative_mutation: false, recorded_at: '2026-12-26T01:00:00.000Z',
  } as const;
  const original = structuredClone(input);
  let attempts = 0;
  const db = { transaction: async (run: any) => run({ query: async (sql: string, args: unknown[]) => {
    if (sql.includes('FOR UPDATE')) {
      attempts++;
      if (retry && attempts === 1) {
        Object.assign(input.bound_evidence_versions[0], { document_version: 2 });
        throw Object.assign(new Error('serialization'), { code: '40001' });
      }
      assert.deepEqual(JSON.parse(String(args[6])), original.bound_evidence_versions);
      return { rows: [{ evidence_fingerprint: 'snapshot', pins_match: true, requested_by: 'maker',
        advisory_created_at: '2026-12-26T01:00:00.000000Z',
        permitted_decisions: ['ACKNOWLEDGE'], decision_permitted: true, required_reviewer_role: 'REVIEWER', ...policy }] };
    }
    if (sql.includes('taxguard_audit_log')) return { rows: [] };
    onInsert?.(attempts);
    return { rows: [{ ...original, ...change }] };
  } }) };
  return new SqlWorkforceStore(db as any).recordDecisionAtomic(input);
}
test('A09 keeps the original evidence across serialization retry', async () => {
  assert.equal((await save({}, {}, true)).decision_id, 'd');
});
test('A09 rejects changed locked policy or synthetic permission', async () => {
  await assert.rejects(save({}, { required_reviewer_role: 'PREPARER' }));
  await assert.rejects(save({}, { decision_permitted: 'true' }));
});
test('A09 rejects mismatched receipt before transaction completion', async () => {
  for (const patch of [{ tenant_id: 'other' }, { reviewer_uid: 'other' }, { decision: 'DISMISS' },
    { bound_evidence_versions: [] }, { synthetic_staging_gate_used: true }, { recorded_at: '2026-12-26T01:00:00.000001Z' }]) {
    await assert.rejects(save(patch), /WORKFORCE_DECISION_UNCONFIRMED/);
  }
});

test('A09 checks independent authorship and visible rationale before insert', async () => {
  for (const requested_by of ['REVIEWER', '', null]) {
    await assert.rejects(save({}, { requested_by }), { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
  }
  await assert.rejects(save({}, {}, false, '\u200B'), { code: 'WORKFORCE_INVALID_DECISION_REQUEST' });
});
test('A09 rechecks advisory chronology after serialization failure', async () => {
  for (const advisory_created_at of [null, '2026-12-26T01:00:00.000001Z']) {
    await assert.rejects(save({}, { advisory_created_at }, true), { code: 'WORKFORCE_DECISION_UNCONFIRMED' });
  }
});

test('A09 reacquires the advisory lock after an insert deadlock', async () => {
  const reads: number[] = [];
  const receipt = await save({}, {}, false, undefined, count => {
    reads.push(count);
    if (reads.length === 1) throw Object.assign(new Error('aborted'), { code: '40P01' });
  });
  assert.deepEqual(reads, [1, 2]);
  assert.equal(receipt.decision_id, 'd');
});

test('A09 limits deadlock attempts and never replays a lost connection', async () => {
  for (const code of ['40P01', '08006']) {
    let inserts = 0;
    await assert.rejects(save({}, {}, false, undefined, () => {
      inserts++;
      throw Object.assign(new Error('insert failure'), { code });
    }), { code: code === '40P01' ? 'WORKFORCE_DECISION_UNCONFIRMED' : code });
    assert.equal(inserts, code === '40P01' ? 3 : 1);
  }
});

test('A09 enforces reviewer permissions at the locked write', async () => {
  for (const role of ['accountant', 'bookkeeper', 'client', 'unknown']) {
    await assert.rejects(save({}, {}, true, undefined, undefined, role),
      { code: 'WORKFORCE_REVIEWER_ROLE_DENIED' });
  }
  for (const role of ['senior_reviewer', 'cpa', 'ea', 'compliance', 'admin', 'super_admin', 'practice_manager']) {
    assert.equal((await save({}, {}, false, undefined, undefined, role)).reviewer_role, role);
  }
});
test('A09 rejects revoked or malformed locked choices after retry', async () => {
  for (const permitted_decisions of [[], null, 'ACKNOWLEDGE', ['RETURN_FOR_CORRECTION']]) {
    await assert.rejects(save({}, { permitted_decisions }, true),
      { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
  }
});
