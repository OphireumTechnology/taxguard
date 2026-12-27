import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PostgresTransactionRunner } from '../server/taxguard/durableTransactionContext';
import { DurableEngagementRepository } from '../server/taxguard/durableEngagementRepository';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';

// Master Development 17.1 Phase 03: the client-owned engagement repository writes the canonical authority
// (taxguard_engagements, taxguard_tax_years, taxguard_audit_log), not a parallel store. Real PostgreSQL with every
// migration and proposal applied; clients are registered through taxguard_register_client_with_onboarding.
// SYNTHETIC data only.
const T = 'tenantEngagementOwn', T2 = 'tenantEngagementOther';
let db: TestDatabase;
let repo: DurableEngagementRepository;
let ownerClient = '', otherClient = '', foreignClient = '', staffEngagement = '';
const scope = (actorId: string, tenantId = T) => ({ tenantId, actorId });
const failure = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.message ?? String(e));

async function register(tenant: string, uid: string): Promise<string> {
  const { data, error } = await pgRpc(db.pool).rpc('taxguard_register_client_with_onboarding', {
    p_tenant: tenant, p_uid: uid, p_email: `${uid}@example.test`, p_name: 'Synthetic Client',
  });
  if (error) throw new Error(`registration failed: ${JSON.stringify(error)}`);
  return data.clientId;
}

const auditRows = async (clientId: string) => (await db.pool.query(
  `SELECT action, actor_uid, actor_role, metadata FROM taxguard_audit_log WHERE tenant_id = $1 AND metadata->>'clientId' = $2 ORDER BY event_sequence`,
  [T, clientId])).rows;

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic engagement practice'), ('${T2}', 'Other synthetic practice')`);
  ownerClient = await register(T, 'eng-owner');
  otherClient = await register(T, 'eng-other');
  foreignClient = await register(T2, 'eng-foreign');
  repo = new DurableEngagementRepository(new PostgresTransactionRunner(db.pool));
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('client-owned engagements on the canonical authority', () => {
  it('creates a draft in taxguard_engagements with its audit row, and no parallel store exists', async () => {
    const draft = await repo.createDraft(scope('eng-owner'), ownerClient);
    expect(draft).toMatchObject({ status: 'draft', version: 1 });
    const row = (await db.pool.query(
      'SELECT type, status, created_by, version FROM taxguard_engagements WHERE tenant_id = $1 AND client_id = $2 AND engagement_id = $3',
      [T, ownerClient, draft.engagementId])).rows;
    expect(row).toEqual([{ type: 'tax_preparation', status: 'draft', created_by: 'eng-owner', version: 1 }]);
    expect(await auditRows(ownerClient)).toContainEqual({
      action: 'CLIENT_ENGAGEMENT_DRAFT_CREATED', actor_uid: 'eng-owner', actor_role: 'client',
      metadata: { clientId: ownerClient, engagementId: draft.engagementId, type: 'tax_preparation' },
    });
    const parallel = (await db.pool.query(
      "SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'taxguard_durable_%' AND tablename <> ALL ('{taxguard_durable_jobs,taxguard_durable_job_events}')")).rows[0].n;
    expect(parallel).toBe(0);
    expect(await repo.listOwnEngagements(scope('eng-owner'), ownerClient)).toContainEqual({ engagementId: draft.engagementId, status: 'draft', version: 1 });
  });

  it('shares rows with the practice staff authority: a staff engagement is visible to its client', async () => {
    await db.pool.query(`INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'eng-manager', 'practice_manager', 'active')`);
    // PracticeStore derives the engagement ID from the idempotency key; use the ID it returns.
    ({ engagementId: staffEngagement } = await new PracticeStore(pgRpc(db.pool)).createEngagement(T, ownerClient, 'eng-manager', 'eng-staff-0001',
      { title: 'Synthetic staff engagement', type: 'tax_preparation', taxYears: [2025] }));
    const own = await repo.listOwnEngagements(scope('eng-owner'), ownerClient);
    expect(own.map(e => e.engagementId)).toContain(staffEngagement);
    expect(await repo.listOwnTaxYears(scope('eng-owner'), ownerClient, staffEngagement)).toEqual([{ taxYear: 2025, status: 'active', activeStage: null }]);
  });

  it('adds a tax year once; concurrent and repeated additions cannot duplicate it', async () => {
    const { engagementId } = await repo.createDraft(scope('eng-owner'), ownerClient);
    const attempts = await Promise.all(Array.from({ length: 6 }, () => failure(repo.createTaxYear(scope('eng-owner'), ownerClient, engagementId, 2026))));
    expect(attempts.filter(a => a === 'OK')).toHaveLength(1);
    expect(attempts.filter(a => a !== 'OK')).toEqual(Array(5).fill('TAX_YEAR_ALREADY_EXISTS'));
    const years = (await db.pool.query(
      'SELECT count(*)::int AS n FROM taxguard_tax_years WHERE tenant_id = $1 AND client_id = $2 AND engagement_id = $3 AND tax_year = 2026',
      [T, ownerClient, engagementId])).rows[0].n;
    expect(years).toBe(1);
    const added = (await auditRows(ownerClient)).filter(r => r.action === 'CLIENT_TAX_YEAR_ADDED' && r.metadata.engagementId === engagementId);
    expect(added).toHaveLength(1);
  });

  it('MR38: many simultaneous additions never surface a raw database conflict', async () => {
    // Before the retry, some of these failed with "could not serialize access due to concurrent update".
    for (let round = 0; round < 6; round++) {
      const { engagementId } = await repo.createDraft(scope('eng-owner'), ownerClient);
      const outcome = await Promise.all(Array.from({ length: 10 }, (_, i) => failure(repo.createTaxYear(scope('eng-owner'), ownerClient, engagementId, 2027 + (i % 2)))));
      expect(outcome.filter(o => !['OK', 'TAX_YEAR_ALREADY_EXISTS', 'CONCURRENT_UPDATE'].includes(o))).toEqual([]);
      const rows = (await db.pool.query('SELECT tax_year FROM taxguard_tax_years WHERE engagement_id = $1', [engagementId])).rows;
      expect(rows.length).toBe(outcome.filter(o => o === 'OK').length);
      expect(new Set(rows.map(r => r.tax_year)).size).toBe(rows.length);
      expect(rows.length).toBeGreaterThan(0);
    }
  });

  it('concurrent draft creation gives distinct engagements, each with exactly one audit row', async () => {
    const before = (await auditRows(otherClient)).length;
    const drafts = await Promise.all(Array.from({ length: 5 }, () => repo.createDraft(scope('eng-other'), otherClient)));
    expect(new Set(drafts.map(d => d.engagementId)).size).toBe(5);
    expect((await auditRows(otherClient)).length - before).toBe(5);
  });

  it('only adds tax years to a draft engagement, and respects staff activation through the canonical lifecycle', async () => {
    // The staff engagement is still a draft, so the client may add a year; once a manager activates it, the client may not.
    expect(await failure(repo.createTaxYear(scope('eng-owner'), ownerClient, staffEngagement, 2024))).toBe('OK');
    const version = (await repo.listOwnEngagements(scope('eng-owner'), ownerClient)).find(e => e.engagementId === staffEngagement)!.version;
    await new PracticeStore(pgRpc(db.pool)).setEngagementStatus(T, ownerClient, 'eng-manager', staffEngagement, 'active', version);
    expect(await failure(repo.createTaxYear(scope('eng-owner'), ownerClient, staffEngagement, 2023))).toBe('DRAFT_ENGAGEMENT_REQUIRED');
    expect(await failure(repo.createTaxYear(scope('eng-owner'), ownerClient, 'no-such-engagement', 2023))).toBe('DRAFT_ENGAGEMENT_REQUIRED');
  });

  it('denies another client, another tenant and an unknown actor, without writing anything', async () => {
    const engagementsBefore = (await db.pool.query('SELECT count(*)::int AS n FROM taxguard_engagements')).rows[0].n;
    const auditBefore = (await db.pool.query('SELECT count(*)::int AS n FROM taxguard_audit_log')).rows[0].n;
    expect(await failure(repo.createDraft(scope('eng-other'), ownerClient))).toBe('CLIENT_ACCESS_DENIED');
    expect(await failure(repo.createDraft(scope('eng-foreign', T2), ownerClient))).toBe('CLIENT_ACCESS_DENIED');
    expect(await failure(repo.createDraft(scope('eng-owner'), foreignClient))).toBe('CLIENT_ACCESS_DENIED');
    expect(await failure(repo.createDraft(scope('nobody'), ownerClient))).toBe('CLIENT_ACCESS_DENIED');
    expect(await failure(repo.listOwnEngagements(scope('eng-other'), ownerClient))).toBe('CLIENT_ACCESS_DENIED');
    expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_engagements')).rows[0].n).toBe(engagementsBefore);
    expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_audit_log')).rows[0].n).toBe(auditBefore);
  });

  it('rolls back the engagement when its audit row cannot be written', async () => {
    const before = (await db.pool.query('SELECT count(*)::int AS n FROM taxguard_engagements WHERE tenant_id = $1 AND client_id = $2', [T, otherClient])).rows[0].n;
    await db.pool.query(`CREATE OR REPLACE FUNCTION pg_temp_block_client_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.action = 'CLIENT_ENGAGEMENT_DRAFT_CREATED' THEN RAISE EXCEPTION 'SYNTHETIC_AUDIT_FAILURE'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER zz_block_client_audit BEFORE INSERT ON taxguard_audit_log FOR EACH ROW EXECUTE FUNCTION pg_temp_block_client_audit();`);
    try {
      expect(await failure(repo.createDraft(scope('eng-other'), otherClient))).toMatch(/SYNTHETIC_AUDIT_FAILURE/);
    } finally {
      await db.pool.query('DROP TRIGGER zz_block_client_audit ON taxguard_audit_log; DROP FUNCTION pg_temp_block_client_audit()');
    }
    expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_engagements WHERE tenant_id = $1 AND client_id = $2', [T, otherClient])).rows[0].n).toBe(before);
  });
});
