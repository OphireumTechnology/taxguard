import { it } from 'vitest';
import { rejects, strictEqual } from 'node:assert';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';

for (const agent_id of ['A10', 'A11'] as const) {
  it(agent_id + ' rejects unsafe SQL policy before mapping individual and listed advisories', async () => {
    const valid = { agent_id, tenant_id: 'firm', tax_case_id: 'case', advisory_id: 'id',
      created_at: '2026-12-21T00:00:00Z', human_review_required: true,
      authoritative_mutation: false, external_submission_allowed: false, permitted_decisions: [] };
    let row: Record<string, unknown> = valid;
    const store = new SqlWorkforceStore({
      transaction: async (run: (sql: unknown) => Promise<unknown>) => run({ query: async () => ({ rows: [row] }) }),
    } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
    strictEqual((await store.getAdvisory('firm', 'id'))?.agent_id, agent_id);
    for (const patch of [{ human_review_required: false }, { authoritative_mutation: true },
      { external_submission_allowed: true }, { human_review_required: undefined },
      { permitted_decisions: null }]) {
      row = { ...valid, ...patch };
      const error = { code: 'WORKFORCE_ADVISORY_POLICY_MISMATCH' };
      await rejects(store.getAdvisory('firm', 'id'), error);
      await rejects(store.listCaseAdvisories('firm', 'case', agent_id), error);
    }
  });
}

it('checks advisory policy in the locked decision query before any insert', async () => {
  const queries: string[] = [];
  const store = new SqlWorkforceStore({
    transaction: async (run: (sql: unknown) => Promise<unknown>) => run({
      query: async (sql: string) => { queries.push(sql); return { rows: [] }; },
    }),
  } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
  await rejects(store.recordDecisionAtomic({
    agent_id: 'A11', tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026,
    advisory_id: 'id', decision_id: 'decision', reviewer_uid: 'staff', reviewer_role: 'accountant',
    decision: 'ACKNOWLEDGE', rationale: 'Reviewed evidence', bound_evidence_versions: [],
    bound_evidence_fingerprint: 'a'.repeat(64), synthetic_staging_gate_used: false,
    authoritative_mutation: false, recorded_at: '2026-12-21T00:00:00Z',
  }), { code: 'WORKFORCE_ADVISORY_NOT_FOUND' });
  strictEqual(queries.length, 1);
  const sql = queries[0]!.replace(/\s+/g, ' ');
  for (const clause of ["agent_id NOT IN ('A10', 'A11') OR (", 'human_review_required IS TRUE',
    'AND authoritative_mutation IS FALSE', 'AND external_submission_allowed IS FALSE',
    "AND jsonb_typeof(permitted_decisions) = 'array'", 'FOR UPDATE']) {
    strictEqual(sql.includes(clause), true, clause);
  }
});
