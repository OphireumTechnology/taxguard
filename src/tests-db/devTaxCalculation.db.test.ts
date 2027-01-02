import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { TaxCalculationEngine } from '../server/tax/taxCalculationEngine';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { startDatabase, type TestDatabase } from './harness';

// The calculation of the development server on real PostgreSQL, with several connections at the same time.
const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
const actor = { actorUid: 'usr-staff-01', actorRole: 'accountant' };
let server: TestDatabase; let db: DbClient; let pool: pg.Pool; let tax: TaxCalculationEngine; let workflow: LiveWorkflowRepository;
beforeAll(async () => {
  server = await startDatabase({ empty: true });
  const o = server.pool.options as pg.PoolConfig;
  await server.pool.query('CREATE DATABASE dev_tax');
  const url = `postgres://${o.user}:${encodeURIComponent(String(o.password))}@${o.host}:${o.port}/dev_tax`;
  db = await createPgAdapter({ databaseUrl: url }); await ensureSchema(db); await seedDatabase(db);
  pool = new pg.Pool({ connectionString: url, max: 3 });
  tax = new TaxCalculationEngine(db); workflow = new LiveWorkflowRepository(db);
  await workflow.getOrCreateCase(scope.tenantId, scope.clientId, scope.taxYear);
}, 240_000);
afterAll(async () => { await pool?.end(); await db?.close(); await server?.stop(); });

const calculate = (formType: '1040' | '1120-S' | '1065' = '1040', wagesSalariesTips?: number) => tax.calculateFromCertifiedRecords({ ...scope, ...actor, formType, filingStatus: 'SINGLE', ...(wagesSalariesTips === undefined ? {} : { wagesSalariesTips }) });
const fact = (amount: number) => workflow.addCertifiedTaxFact({ ...scope, ...actor, category: 'wages', subcategory: 'Synthetic', description: 'Synthetic W-2', amount });
const audits = async (action: string) => Number((await pool.query('SELECT count(*) AS n FROM taxguard_audit_log WHERE action = $1', [action])).rows[0].n);

it.each(['1040', '1120-S', '1065'] as const)('eight calculations of form %s at the same time: one stored row, one identifier, eight audit entries', async form => {
  const results = await Promise.all(Array.from({ length: 8 }, () => calculate(form)));
  expect(new Set(results.map(r => r.calculationId)).size).toBe(1);
  const { rows } = await pool.query('SELECT calculation_id, row_version FROM taxguard_tax_calculations WHERE client_id = $1 AND form_type = $2', [scope.clientId, form]);
  expect(rows).toEqual([{ calculation_id: results[0].calculationId, row_version: 8 }]);
  expect(await audits(`FORM_${form.replace('-', '')}_CALCULATED`)).toBe(8);
});

it('a fact certified during a calculation is either in it, or newer than it', async () => {
  for (let i = 0; i < 12; i++) {
    // Another connection holds the case, so that both wait for it; which of them started first alternates.
    const c = await pool.connect();
    await c.query('BEGIN'); await c.query('SELECT 1 FROM taxguard_workflow_cases WHERE client_id = $1 AND tax_year = 2025 FOR UPDATE', [scope.clientId]);
    const both = i % 2 ? [fact(100 + i), calculate()] : [calculate(), fact(100 + i)];
    await expect.poll(async () => Number((await pool.query("SELECT count(*) AS n FROM pg_stat_activity WHERE datname = 'dev_tax' AND wait_event_type = 'Lock'")).rows[0].n)).toBe(2);
    await c.query('COMMIT'); c.release(); await Promise.all(both);
    const { rows: [r] } = await pool.query(`SELECT (SELECT count(*)::int FROM taxguard_reviewed_facts f WHERE f.client_id = $1 AND f.certified_at <= t.calculated_at) AS older, jsonb_array_length(t.source_lineage) AS used
      FROM taxguard_tax_calculations t WHERE t.client_id = $1 AND t.form_type = '1040'`, [scope.clientId]);
    expect(r.used, `round ${i}`).toBe(r.older);
  }
});

it('a refused calculation leaves nothing behind: no figures, no audit entry, no withdrawn approval', async () => {
  const state = async () => (await pool.query(`SELECT (SELECT jsonb_agg(to_jsonb(t) ORDER BY calculation_id) FROM taxguard_tax_calculations t) AS calculations, (SELECT count(*) FROM taxguard_audit_log) AS audit,
    (SELECT jsonb_agg(to_jsonb(a) ORDER BY approval_id) FROM taxguard_approvals a) AS approvals`)).rows[0];
  const before = await state();
  await pool.query('UPDATE taxguard_workflow_cases SET active_stage = 11 WHERE client_id = $1 AND tax_year = 2025', [scope.clientId]);
  for (const form of ['1040', '1120-S', '1065'] as const) await expect(calculate(form, form === '1040' ? 5 : undefined)).rejects.toMatchObject({ code: 'RETURN_LOCKED', status: 409 });
  await pool.query('UPDATE taxguard_workflow_cases SET active_stage = 9 WHERE client_id = $1 AND tax_year = 2025', [scope.clientId]);
  // The audit entry cannot be written: the figures are not stored either.
  await pool.query(`CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$; CREATE TRIGGER refuse BEFORE INSERT ON taxguard_audit_log FOR EACH ROW EXECUTE FUNCTION refuse()`);
  for (const form of ['1040', '1120-S', '1065'] as const) await expect(calculate(form)).rejects.toThrow('synthetic audit failure');
  await pool.query('DROP TRIGGER refuse ON taxguard_audit_log; DROP FUNCTION refuse()');
  expect(await state()).toEqual(before);
});
