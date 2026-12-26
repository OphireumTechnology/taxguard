import { test } from 'vitest';
import assert from 'node:assert/strict';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';

async function save(change = {}, policy = {}, retry = false) {
  const input = {
    agent_id: 'A09', advisory_id: 'a', decision_id: 'd', tenant_id: 't', client_id: 'c',
    tax_case_id: 'case', tax_year: 2026, bound_evidence_fingerprint: 'snapshot',
    bound_evidence_versions: [{ source_id: 's', document_record_id: 'r', document_version: 1, source_hash: 'a'.repeat(64) }],
    reviewer_uid: 'reviewer', reviewer_role: 'reviewer', decision: 'ACKNOWLEDGE',
    rationale: 'Reviewed collection', synthetic_staging_gate_used: false,
    authoritative_mutation: false, recorded_at: '2026-12-26T01:00:00.000Z',
  } as const;
  const original = structuredClone(input);
  let attempts = 0;
  const db = { transaction: async (run: any) => run({ query: async (sql: string, args: unknown[]) => {
    if (sql.includes('FOR UPDATE')) {
      if (retry && ++attempts === 1) {
        Object.assign(input.bound_evidence_versions[0], { document_version: 2 });
        throw Object.assign(new Error('serialization'), { code: '40001' });
      }
      assert.deepEqual(JSON.parse(String(args[6])), original.bound_evidence_versions);
      return { rows: [{ evidence_fingerprint: 'snapshot', pins_match: true, requested_by: 'maker',
        decision_permitted: true, required_reviewer_role: 'REVIEWER', ...policy }] };
    }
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
