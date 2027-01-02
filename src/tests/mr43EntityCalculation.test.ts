import { beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { TaxCalculationEngine } from '../server/tax/taxCalculationEngine';

// Company returns had their own way into the table: also after approval, without an audit entry, keeping an old approval.
const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
const actor = { actorUid: 'usr-staff-01', actorRole: 'accountant' };
let db: DbClient; let tax: TaxCalculationEngine;
const calculate = (formType: any, businessIncome = 1000) => tax.calculateFromCertifiedRecords({ ...scope, ...actor, formType, businessIncome });
const stored = async (formType: string) => (await db.query<any>('SELECT calculation_id, payload_json, row_version FROM taxguard_tax_calculations WHERE client_id = $1 AND tax_year = 2025 AND form_type = $2', [scope.clientId, formType])).rows[0];
const stage = (n: number) => db.query('UPDATE taxguard_workflow_cases SET active_stage = $1 WHERE client_id = $2 AND tax_year = 2025', [n, scope.clientId]);

describe.each(['1120-S', '1065'])('company return %s', form => {
  beforeAll(async () => {
    db = await createPgAdapter({ pgliteDir: 'memory://' }); await ensureSchema(db); await seedDatabase(db);
    tax = new TaxCalculationEngine(db); await new LiveWorkflowRepository(db).getOrCreateCase(scope.tenantId, scope.clientId, scope.taxYear);
  });
  it('gives the identifier of the stored calculation, also the second time, and writes an audit entry each time', async () => {
    const first = await calculate(form), second = await calculate(form, 2000), row = await stored(form);
    expect([first.calculationId, second.calculationId]).toEqual([row.calculation_id, row.calculation_id]);
    expect([row.payload_json.ordinaryBusinessIncome, Number(row.row_version)]).toEqual([2000, 2]);
    const audit = await db.query<any>('SELECT target_id FROM taxguard_audit_log WHERE action = $1', [`FORM_${form.replace('-', '')}_CALCULATED`]);
    expect(audit.rows.map(r => r.target_id)).toEqual([row.calculation_id, row.calculation_id]);
  });
  it('refuses new figures once the return is approved, and changes nothing', async () => {
    const before = await stored(form); await stage(11);
    await expect(calculate(form, 9999)).rejects.toMatchObject({ code: 'RETURN_LOCKED', status: 409 });
    expect(await stored(form)).toEqual(before); await stage(9);
  });
});
it('refuses a form it has no rules for', async () => {
  for (const form of ['1120', '1041', 'x']) await expect(calculate(form)).rejects.toMatchObject({ code: 'FORM_TYPE_UNSUPPORTED', status: 422 });
});
