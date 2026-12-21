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
