import { it } from 'vitest';
import { strictEqual, deepStrictEqual } from 'node:assert';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { validA10DecisionTime } from '../shared/a10ReviewTime';

it('rejects a decision one microsecond before advisory creation through SQL projections', async () => {
  const date = new Date('2026-01-01T00:00:00.123Z');
  const sql = {
    async query(statement: string, params: string[]) {
      deepStrictEqual(params, ['tenant', 'advisory']);
      const precise = statement.includes("AT TIME ZONE 'UTC'") && statement.includes('SS.US');
      if (statement.includes('FROM ai_workforce_advisories')) {
        return { rows: [{ created_at: date, precise_created_at: precise ? '2026-01-01T00:00:00.123002Z' : undefined }] };
      }
      return { rows: [{ recorded_at: precise ? '2026-01-01T00:00:00.123001Z' : date }] };
    },
  };
  const store = new SqlWorkforceStore({
    transaction: (run: (connection: typeof sql) => Promise<unknown>) => run(sql),
  } as unknown as ConstructorParameters<typeof SqlWorkforceStore>[0]);
  const advisory = await store.getAdvisory('tenant', 'advisory');
  const [decision] = await store.listAdvisoryDecisions('tenant', 'advisory');
  strictEqual(advisory?.created_at, '2026-01-01T00:00:00.123002Z');
  strictEqual(decision.recorded_at, '2026-01-01T00:00:00.123001Z');
  strictEqual(validA10DecisionTime(advisory?.created_at, decision.recorded_at), false);
});
