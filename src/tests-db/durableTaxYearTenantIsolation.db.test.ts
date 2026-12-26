import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PostgresTransactionRunner } from '../server/taxguard/durableTransactionContext';
import { DurableEngagementRepository } from '../server/taxguard/durableEngagementRepository';

// Synthetic data in a disposable local database only. Exercise the real repository,
// including ownership checks and audit persistence, without enabling any route gate.
const tenant = 'tenantYearIsolation';
const foreignTenant = 'tenantYearIsolationForeign';
let db: TestDatabase;
let repo: DurableEngagementRepository;
let ownerClient: string;
let otherClient: string;
let foreignClient: string;

const scope = (actorId: string, tenantId = tenant) => ({ actorId, tenantId });

async function register(tenantId: string, uid: string): Promise<string> {
  const { data, error } = await pgRpc(db.pool).rpc('taxguard_register_client_with_onboarding', {
    p_tenant: tenantId, p_uid: uid, p_email: `${uid}@example.test`, p_name: 'Synthetic Client',
  });
  if (error) throw new Error(`registration failed: ${JSON.stringify(error)}`);
  return data.clientId;
}

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query('INSERT INTO taxguard_tenants(id, name) VALUES ($1, $2), ($3, $4)',
    [tenant, 'Synthetic practice', foreignTenant, 'Other synthetic practice']);
  ownerClient = await register(tenant, 'year-owner');
  otherClient = await register(tenant, 'year-other');
  foreignClient = await register(foreignTenant, 'year-foreign');
  repo = new DurableEngagementRepository(new PostgresTransactionRunner(db.pool));
}, 240_000);

afterAll(async () => { await db?.stop(); });

describe('durable tax-year tenant and ownership regression', () => {
  it('denies cross-client and cross-tenant additions and reads without modifying rows or audit evidence', async () => {
    const { engagementId } = await repo.createDraft(scope('year-owner'), ownerClient);
    await repo.createTaxYear(scope('year-owner'), ownerClient, engagementId, 2025);

    const years = async () => (await db.pool.query(
      'SELECT tenant_id, client_id, engagement_id, tax_year FROM taxguard_tax_years WHERE engagement_id = $1 ORDER BY tax_year',
      [engagementId])).rows;
    const audit = async () => (await db.pool.query(
      "SELECT action, actor_uid, metadata FROM taxguard_audit_log WHERE metadata->>'engagementId' = $1 ORDER BY event_sequence",
      [engagementId])).rows;
    const beforeYears = await years();
    const beforeAudit = await audit();
    expect(beforeYears).toHaveLength(1);
    expect(beforeAudit.filter(row => row.action === 'CLIENT_TAX_YEAR_ADDED')).toHaveLength(1);

    for (const unauthorized of [
      scope('year-other'),
      scope('year-foreign', foreignTenant),
      scope('year-owner', foreignTenant),
      scope('year-unknown'),
    ]) {
      await expect(repo.createTaxYear(unauthorized, ownerClient, engagementId, 2026))
        .rejects.toThrow('CLIENT_ACCESS_DENIED');
      await expect(repo.listOwnTaxYears(unauthorized, ownerClient, engagementId))
        .rejects.toThrow('CLIENT_ACCESS_DENIED');
    }

    // Even a valid owner of a different client record cannot transplant the engagement ID.
    for (const [actor, clientId] of [
      [scope('year-other'), otherClient],
      [scope('year-foreign', foreignTenant), foreignClient],
    ] as const) {
      await expect(repo.createTaxYear(actor, clientId, engagementId, 2026))
        .rejects.toThrow('DRAFT_ENGAGEMENT_REQUIRED');
      await expect(repo.listOwnTaxYears(actor, clientId, engagementId)).resolves.toEqual([]);
    }

    expect(await years()).toEqual(beforeYears);
    expect(await audit()).toEqual(beforeAudit);
    await expect(repo.createTaxYear(scope('year-owner'), ownerClient, engagementId, 2026))
      .resolves.toMatchObject({ engagementId, taxYear: 2026 });
    expect(await repo.listOwnTaxYears(scope('year-owner'), ownerClient, engagementId))
      .toEqual([
        { taxYear: 2025, status: 'active', activeStage: null },
        { taxYear: 2026, status: 'active', activeStage: null },
      ]);
    expect((await audit()).filter(row => row.action === 'CLIENT_TAX_YEAR_ADDED')).toHaveLength(2);
  });
});
