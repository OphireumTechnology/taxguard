import { expect, it } from 'vitest';
import { runA33RiskMateriality, runA35QualityControl, runA36SignatureReadiness } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';

// Counting on the real schema is tested in tests-db/caseExceptions. Here: a database that lacks the tables. Synthetic data only.
const environment = (there: { points: boolean; runs: boolean }, asked: string[] = []) => new PgWorkforceEnvironment({
  transaction: async (work: (sql: unknown) => unknown) => work({ query: async (text: string) => { asked.push(text); return { rows: [text.includes('to_regclass') ? there : { n: 3 }] }; } }),
} as never, async () => null);
const record = { tenant_id: 't', tax_case_id: 'k' } as never;

it('answers null, not zero, for a table that does not exist, and does not ask for it', async () => {
  const asked: string[] = [];
  expect(await environment({ points: false, runs: false }, asked).loadPreparationFacts(record)).toEqual({ open_points: null, approved_calculations: null });
  expect(asked).toHaveLength(1);
  expect(await environment({ points: true, runs: false }).loadPreparationFacts(record)).toEqual({ open_points: 3, approved_calculations: null });
});

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'k', tax_year: 2025 };
const context = (open_points: number | null) => ({ scope, evidence: [], actor: { uid: 'rev-1', tenant_id: 't', role: 'reviewer', status: 'active' },
  caseRecord: { ...scope, status: 'ACTIVE', active_stage: 14, preparer_uid: 'prep-1', reviewer_uid: 'rev-1', client_uid: 'c', preparationFacts: { open_points, approved_calculations: 1 } } }) as never;
it.each([['A35', runA35QualityControl], ['A36', runA36SignatureReadiness]])('%s does not accept a typed zero while the case has open points', (_id, run) => {
  const zero = (open: number | null) => run(context(open), { open_exceptions: 0 }).structured_data as { checks: Record<string, boolean>; recorded_case_facts: unknown };
  expect(zero(2)).toMatchObject({ checks: { zero_open_exceptions: false }, recorded_case_facts: { open_points: 2 } });
  for (const open of [0, null]) expect(zero(open).checks.zero_open_exceptions).toBe(true);
  expect((run(context(0), { open_exceptions: 1 }).structured_data as { checks: Record<string, boolean> }).checks.zero_open_exceptions).toBe(false);
});
it('A33 gives no score from fewer open points than the case has', () => {
  const run = (open: number | null, open_exceptions: number) => runA33RiskMateriality(context(open), { gross_income_cents: 1000, disputed_position_cents: 0, open_exceptions, has_foreign_reporting: false });
  expect(run(2, 0)).toMatchObject({ status: 'EVIDENCE_REQUIRED', findings: [{ code: 'RISK_OPEN_POINTS_DIFFER' }] }); expect(run(2, 0).structured_data).toMatchObject({ risk_score: null }); expect(run(2, 0).structured_data).not.toHaveProperty('risk_tier');
  for (const [open, entered] of [[2, 2], [2, 3], [0, 0], [null, 0]] as const) expect(run(open, entered).structured_data.risk_score).toEqual(expect.any(Number));
});
