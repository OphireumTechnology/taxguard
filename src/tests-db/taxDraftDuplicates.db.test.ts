import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { TaxEngineStore } from '../server/taxguard/taxEngine/taxEngineStore';
import { syntheticRuleSet, SYNTHETIC_SOURCE_ID } from '../server/taxguard/taxEngine/syntheticFixtures';

// Proposal 20261224140000: identical drafts sent at the same moment are stored once. Synthetic content, not tax law.
const T = 'tenantDrafts', N = 10;
const common = { jurisdiction: 'federal', jurisdictionCode: 'US', returnFamily: '1040', taxYear: 2025, effectiveFrom: '2025-01-01', sourceId: SYNTHETIC_SOURCE_ID };
const form = (version: string) => ({ ...common, formId: 'SYN-1040', formVersion: version, lines: [{ schedule: 'MAIN', line: '1a', field: 'f1', valueType: 'MONEY', required: true, aggregate: 'SINGLE', source: { conclusionType: 'INCOME_INCLUSION', value: 'AMOUNT' } }] });
const template = (id: string) => ({ ...common, templateId: id, forms: [{ formId: 'SYN-1040', formVersion: '2025.0', required: true }] });
let db: TestDatabase, connections: pg.Client[] = [];
beforeAll(async () => {
  db = await startDatabase();
  connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic drafts'); INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'dr-prep', 'accountant', 'active')`);
  await new TaxEngineStore(pgRpc(db.pool)).registerSource(T, 'dr-prep', { sourceId: SYNTHETIC_SOURCE_ID, jurisdiction: 'state', jurisdictionCode: 'ZZ', authorityType: 'synthetic_test',
    title: 'Synthetic fixture source (not tax law)', issuer: 'Synthetic test issuer', citation: 'Synthetic fixture', taxYears: [2025] } as any);
}, 240_000);
afterAll(async () => { await Promise.all(connections.map(c => c.end())); await db?.stop(); });

describe('identical drafts at the same moment', () => {
  it.each([
    ['rule sets', 'taxguard_tax_rule_sets', 'TAX_RULE_SET_DUPLICATE', (s: TaxEngineStore) => s.draftRuleSet(T, 'dr-prep', syntheticRuleSet())],
    ['form rules', 'taxguard_tax_form_rules', 'TAX_FORM_RULE_DUPLICATE', (s: TaxEngineStore) => s.draftFormRule(T, 'dr-prep', form('2025.0') as any)],
    ['return templates', 'taxguard_tax_return_templates', 'TAX_RETURN_TEMPLATE_DUPLICATE', (s: TaxEngineStore) => s.draftReturnTemplate(T, 'dr-prep', template('SYN-A') as any)],
  ])('stores one of %s and refuses the rest by name', async (_name, table, refusal, draft) => {
    const r = await Promise.allSettled(connections.map(c => draft(new TaxEngineStore(pgRpc(c)))));
    expect(r.filter(x => x.status === 'fulfilled')).toHaveLength(1);
    expect(new Set(r.flatMap(x => x.status === 'rejected' ? [x.reason.code] : []))).toEqual(new Set([refusal]));
    expect((await db.pool.query(`SELECT count(*)::int n FROM ${table} WHERE tenant_id = '${T}'`)).rows[0].n).toBe(1);
  });
  it('still numbers different drafts of one kind in order', async () => {
    const r = await Promise.all(connections.map((c, i) => new TaxEngineStore(pgRpc(c)).draftReturnTemplate(T, 'dr-prep', { ...template('SYN-B'), effectiveTo: `2025-12-${10 + i}` } as any))) as any[];
    expect(r.map(x => x.version).sort((a, b) => a - b)).toEqual(Array.from({ length: N }, (_, i) => i + 1));
  });
});
