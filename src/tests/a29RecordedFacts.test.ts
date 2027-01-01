import { expect, it } from 'vitest';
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
