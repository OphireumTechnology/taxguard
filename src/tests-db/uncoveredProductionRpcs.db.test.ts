import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { CollectionStore } from '../server/taxguard/collectionStore';
import { SqlLedgerStore } from '../server/taxguard/bookkeeping/sqlLedgerStore';
import { SecurityEventRecorder } from '../server/securityEventRecorder';

// Production RPCs that no suite had executed on a real database (found with scripts/release/rpc-coverage.mjs in MR36).
// Each one is checked for the successful path, the refusal of a wrong role or tenant, stale or repeated requests,
// and the audit entry. Synthetic data only.
const T = 'tenantUncovered', T2 = 'tenantUncoveredOther', C = 'UNC1';
let db: TestDatabase; let practice: PracticeStore; let cases: CaseStore; let collection: CollectionStore; let ledger: SqlLedgerStore;
let E = ''; let caseId = '';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');
/** The RPC result, or the refusal code. */
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await pgRpc(db.pool).rpc(name, args);
  return r.error ? r.error.message : r.data;
};
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const audits = async (action: string, tenant = T) => (await db.pool.query(
  `SELECT count(*)::int AS n FROM taxguard_audit_log WHERE tenant_id = $1 AND action = $2`, [tenant, action])).rows[0].n as number;

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name, email) VALUES ('${T}', '${C}', 'un-client', 'Synthetic Client', 'client@example.test'),
      ('${T}', 'UNC2', 'un-client2', 'Second Synthetic Client', 'client2@example.test');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ('${T}', 'un-client', 'client', 'active', '${C}');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'un-admin', 'admin', 'active'), ('${T}', 'un-admin2', 'admin', 'active'),
      ('${T}', 'un-mgr', 'practice_manager', 'active'), ('${T}', 'un-prep', 'accountant', 'active'), ('${T}', 'un-rev', 'reviewer', 'active'),
      ('${T}', 'un-outsider', 'accountant', 'active'), ('${T2}', 'un-foreign', 'admin', 'active');
    INSERT INTO taxguard_identities(tenant_id, uid, user_data) SELECT tenant_id, uid, jsonb_build_object('id', uid, 'tenantId', tenant_id, 'role', role,
      'status', status, 'email', uid || '@example.test') FROM taxguard_members WHERE tenant_id IN ('${T}', '${T2}') AND role <> 'client';
    INSERT INTO taxguard_identities(tenant_id, uid, user_data) VALUES ('${T}', 'un-client', '{"id":"un-client","tenantId":"${T}","clientId":"${C}","role":"client",
      "status":"active","isVerified":true,"email":"client@example.test","name":"Synthetic Client","onboardingStatus":"approved"}');
    INSERT INTO taxguard_sessions(tenant_id, uid, session_token_hash, auth_time, expires_at, aal) SELECT s.t, s.u, encode(sha256(convert_to(s.token, 'UTF8')), 'hex'),
      floor(extract(epoch FROM now()))::bigint - s.age, floor(extract(epoch FROM now()) * 1000)::bigint + 3600000, s.aal
      FROM (VALUES ('${T}', 'un-admin', 'fresh', 5, 'aal2'), ('${T}', 'un-admin', 'no-mfa', 5, 'aal1'), ('${T}', 'un-admin', 'old', 86400, 'aal2'),
        ('${T}', 'un-admin2', 'fresh2', 5, 'aal2'), ('${T}', 'un-prep', 'prep', 5, 'aal2'), ('${T2}', 'un-foreign', 'foreign', 5, 'aal2')) AS s(t, u, token, age, aal);`);
  const client = pgRpc(db.pool);
  practice = new PracticeStore(client); cases = new CaseStore(client); collection = new CollectionStore(client); ledger = new SqlLedgerStore(client);
  E = (await practice.createEngagement(T, C, 'un-mgr', 'un-engagement', { title: 'Synthetic return', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'un-mgr', E, 'active', 1);
  await practice.assign(T, C, 'un-mgr', 'un-assign-preparer', { engagementId: E, taxYear: 2025, role: 'preparer', userId: 'un-prep', reason: 'Synthetic staffing' });
  await practice.assign(T, C, 'un-mgr', 'un-assign-reviewer', { engagementId: E, taxYear: 2025, role: 'reviewer', userId: 'un-rev', reason: 'Synthetic staffing' });
  caseId = (await cases.create(T, C, 'un-mgr', 'un-case-key-1', { engagementId: E, taxYear: 2025, returnFamily: '1040' }) as any).caseId;
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('staff invitation to activation, with a proven session', () => {
  const invite = (email: string, token: string, over: Record<string, unknown> = {}) => call('taxguard_create_staff_invitation_proven', {
    p_tenant: T, p_actor: 'un-admin', p_actor_session_hash: hash('fresh'), p_id: randomUUID(), p_email: email, p_role: 'accountant',
    p_first: 'Synthetic', p_last: 'Invitee', p_token_hash: hash(token), ...over });
  const list = (status: string | null, actor = 'un-admin', tenant = T) => call('taxguard_list_staff_invitations', {
    p_tenant: tenant, p_actor: actor, p_status: status, p_page_size: 50, p_after_created: null, p_after_id: null });

  it('refuses a session without MFA, a stale session, another person\'s session, staff and another tenant, and creates nothing', async () => {
    expect(await invite('x@example.test', 'x', { p_actor_session_hash: hash('no-mfa') })).toBe('STAFF_ADMIN_REQUIRED');
    expect(await invite('x@example.test', 'x', { p_actor_session_hash: hash('old') })).toBe('STAFF_RECENT_SIGN_IN_REQUIRED');
    expect(await invite('x@example.test', 'x', { p_actor_session_hash: hash('fresh2') })).toBe('STAFF_ADMIN_REQUIRED');
    expect(await invite('x@example.test', 'x', { p_actor: 'un-prep', p_actor_session_hash: hash('prep') })).toBe('STAFF_ADMIN_REQUIRED');
    expect(await invite('x@example.test', 'x', { p_actor: 'un-foreign', p_actor_session_hash: hash('foreign') })).toBe('STAFF_ADMIN_REQUIRED');
    expect(await list(null)).toEqual([]);
  });

  it('nobody can be invited as a super administrator', async () => {
    for (const role of ['super_admin', 'super_administrator']) expect(await invite('x@example.test', 'x', { p_role: role }), role).toBe('INVITATION_INPUT_INVALID');
  });

  it('an invited person becomes active only after a second administrator with a proven session approves', async () => {
    expect(await invite('new@example.test', 'token-new')).toMatchObject({ expiresAt: expect.any(String) });
    expect(await call('taxguard_accept_staff_invitation', { p_tenant: T, p_token_hash: hash('token-new'), p_uid: 'un-new', p_email: 'other@example.test' })).toBe('INVITATION_INVALID');
    expect(await call('taxguard_accept_staff_invitation', { p_tenant: T, p_token_hash: hash('token-new'), p_uid: 'un-new', p_email: 'new@example.test' })).toEqual({ status: 'pending_approval' });
    const approve = (actor: string, token: string) => call('taxguard_approve_staff_activation_proven', { p_tenant: T, p_actor: actor, p_actor_session_hash: hash(token), p_uid: 'un-new' });
    expect(await approve('un-admin', 'fresh')).toBe('INDEPENDENT_APPROVER_REQUIRED');
    expect(await approve('un-admin2', 'fresh')).toBe('STAFF_ADMIN_REQUIRED');
    expect(await approve('un-prep', 'prep')).toBe('STAFF_ADMIN_REQUIRED');
    expect(await approve('un-foreign', 'foreign')).toBe('STAFF_ADMIN_REQUIRED');
    expect(await approve('un-admin2', 'fresh2')).toEqual({ status: 'active' });
    expect(await approve('un-admin2', 'fresh2')).toBe('ACTIVATION_NOT_PENDING');
    expect(await audits('STAFF_ACTIVATION_APPROVED')).toBe(1);
  });

  it('a revoked invitation cannot be accepted, and the list shows it only to administrators of the tenant', async () => {
    const id = randomUUID();
    await invite('gone@example.test', 'token-gone', { p_id: id });
    const revoke = (token: string) => call('taxguard_revoke_staff_invitation_proven', { p_tenant: T, p_actor: 'un-admin', p_actor_session_hash: hash(token), p_id: id });
    expect(await revoke('no-mfa')).toBe('STAFF_ADMIN_REQUIRED');
    expect((await list('pending')).map((row: any) => row.id)).toEqual([id]);
    expect(typeof await revoke('fresh')).toBe('object');
    expect(await call('taxguard_accept_staff_invitation', { p_tenant: T, p_token_hash: hash('token-gone'), p_uid: 'un-gone', p_email: 'gone@example.test' })).toBe('INVITATION_INVALID');
    const revoked = await list('revoked');
    expect(revoked).toMatchObject([{ id, email: 'gone@example.test', status: 'revoked', revokedBy: 'un-admin' }]);
    expect(JSON.stringify(revoked)).not.toContain(hash('token-gone'));
    expect(await list('pending', 'un-prep')).toBe('STAFF_ADMIN_REQUIRED');
    expect(await list(null, 'un-admin', T2)).toBe('STAFF_ADMIN_REQUIRED');
    expect(await list(null, 'un-foreign', T2)).toEqual([]);
  });
});

describe('client records', () => {
  const update = (patch: Record<string, unknown>, uid = 'un-client', tenant = T) => call('taxguard_update_client_profile', { p_tenant: tenant, p_uid: uid, p_patch: patch });
  it('a client changes only their own phone and company name', async () => {
    expect(await update({ phone: '555-0100' })).toMatchObject({ user: { clientId: C, phone: '555-0100', role: 'client' } });
    for (const patch of [{ role: 'admin' }, { phone: '555-0101', status: 'active' }, { email: 'a@example.test' }, {}, { phone: 5 }])
      expect(await update(patch), JSON.stringify(patch)).toBe('CLIENT_PROFILE_INPUT_INVALID');
    expect(await update({ phone: '555-0102' }, 'un-prep')).toBe('CLIENT_PROFILE_DENIED');
    expect(await update({ phone: '555-0102' }, 'un-client', T2)).toBe('CLIENT_PROFILE_DENIED');
    expect((await db.pool.query(`SELECT phone FROM taxguard_clients WHERE tenant_id = $1 AND client_id = $2`, [T, C])).rows[0].phone).toBe('555-0100');
    expect(await audits('CLIENT_PROFILE_UPDATED')).toBe(1);
  });

  it('only a manager of the tenant sets the client type, from the allowed values', async () => {
    expect(await practice.setClientType(T, C, 'un-mgr', 'business')).toEqual({ clientId: C, clientType: 'business' });
    expect(await code(practice.setClientType(T, C, 'un-mgr', 'not-a-type'))).toBe('PRACTICE_INPUT_INVALID');
    expect(await code(practice.setClientType(T, C, 'un-prep', 'individual'))).toBe('PRACTICE_MANAGER_REQUIRED');
    expect(await code(practice.setClientType(T, C, 'un-foreign', 'individual'))).not.toBe('OK');
    expect(await audits('PRACTICE_CLIENT_TYPE_SET')).toBe(1);
  });

  it('archives and reactivates with a reason, but never a client with open work', async () => {
    const set = (client: string, actor: string, status: string, reason = 'Synthetic reason') => code(practice.setClientStatus(T, client, actor, status, reason));
    expect(await set(C, 'un-mgr', 'archived')).toBe('CLIENT_HAS_OPEN_ENGAGEMENTS');
    expect(await set('UNC2', 'un-mgr', 'archived', 'no')).toBe('STATUS_REASON_REQUIRED');
    expect(await set('UNC2', 'un-outsider', 'archived')).toBe('CLIENT_NOT_FOUND');
    expect(await set('UNC2', 'un-mgr', 'archived')).toBe('OK');
    expect(await set('UNC2', 'un-mgr', 'archived')).toBe('CLIENT_STATUS_UNCHANGED');
    expect(await set('UNC2', 'un-mgr', 'active')).toBe('OK');
    expect([await audits('PRACTICE_CLIENT_ARCHIVED'), await audits('PRACTICE_CLIENT_REACTIVATED')]).toEqual([1, 1]);
  });
});

describe('case hold', () => {
  it('holds and resumes with a version check, for the case team only, and records both events', async () => {
    const version = async () => (await db.pool.query(`SELECT version FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2`, [T, caseId])).rows[0].version as number;
    const v = await version();
    expect(await code(cases.setHold(T, caseId, 'un-outsider', true, v, 'Synthetic hold'))).toBe('CASE_NOT_FOUND');
    expect(await code(cases.setHold(T2, caseId, 'un-foreign', true, v, 'Synthetic hold'))).toBe('CASE_NOT_FOUND');
    expect(await code(cases.setHold(T, caseId, 'un-mgr', false, v, 'Synthetic resume'))).toBe('CASE_STATUS_TRANSITION_INVALID');
    // Two people at once: the version check lets exactly one through.
    const both = await Promise.all(['un-mgr', 'un-prep'].map(actor => code(cases.setHold(T, caseId, actor, true, v, 'Synthetic hold'))));
    expect(both.sort()).toEqual(['CASE_VERSION_CONFLICT', 'OK']);
    expect(await cases.setHold(T, caseId, 'un-mgr', false, v + 1, 'Synthetic resume')).toMatchObject({ status: 'ACTIVE', version: v + 2 });
    expect([await audits('CASE_HELD'), await audits('CASE_RESUMED')]).toEqual([1, 1]);
  });
});

const REQUIRED_ANSWERS = ['hasDependents', 'hasW2Employment', 'hasSelfEmployment', 'hasInterestIncome', 'hasDividendIncome', 'hasSecuritiesTrades', 'hasCapitalGainsOrLosses',
  'hasDigitalAssetsOrCrypto', 'hasRetirementDistributions', 'hasSocialSecurityBenefits', 'hasMarketplaceInsurance', 'hasHSA', 'hasEducationExpenses', 'hasMortgageOrRealEstateTaxes',
  'hasItemizedDeductions', 'hasEstimatedTaxPayments', 'hasPriorYearFederalReturn', 'hasPriorYearStateReturn', 'hasForeignIncomeOrAssets', 'hasForeignBankAccounts',
  'hasMultiStateIncome', 'hasPartYearResidency'];
describe('collection waiver claim', () => {
  it('records one pending claim per requirement and never waives it by itself', async () => {
    const saved = await collection.save(T, C, 'un-client', 2025, { engagementId: E, revision: 0, requestId: randomUUID(),
      answers: { filingStatus: 'single', stateOfResidency: 'TX', ...Object.fromEntries(REQUIRED_ANSWERS.map(key => [key, key === 'hasW2Employment'])) } as any }) as any;
    const row = (await db.pool.query(`SELECT revision, requirements FROM taxguard_collection_questionnaires WHERE tenant_id = $1 AND client_id = $2`, [T, C])).rows[0];
    expect(saved, 'questionnaire saved').toBeTruthy();
    const input = { engagementId: E, revision: row.revision as number, code: row.requirements[0].requirementCode as string, reason: 'Synthetic: not applicable this year' };
    const claim = (actor: string, over: Partial<typeof input> = {}, tenant = T) => collection.claim(tenant, C, actor, 2025, { ...input, ...over });
    expect(await claim('un-client')).toMatchObject({ status: 'CLAIM_PENDING', requiresProfessionalReview: true });
    expect(await claim('un-client')).toMatchObject({ status: 'CLAIM_PENDING' });
    expect(await audits('COLLECTION_WAIVER_CLAIMED')).toBe(1);
    expect(await code(claim('un-client', { reason: 'A different reason' }))).toBe('COLLECTION_IDEMPOTENCY_CONFLICT');
    expect(await code(claim('un-client', { revision: input.revision + 1 }))).toBe('COLLECTION_VERSION_CONFLICT');
    expect(await code(claim('un-client', { code: 'NO_SUCH_CODE' }))).toBe('COLLECTION_REQUIREMENT_NOT_FOUND');
    expect(await code(claim('un-outsider'))).not.toBe('OK');
    expect(await code(claim('un-foreign', {}, T2))).not.toBe('OK');
    expect((await db.pool.query(`SELECT requirements FROM taxguard_collection_questionnaires WHERE tenant_id = $1 AND client_id = $2`, [T, C])).rows[0].requirements).toEqual(row.requirements);
  });
});

describe('ledger account status', () => {
  it('assigned staff deactivate and reactivate an account; others cannot', async () => {
    const id = '00000000-0000-4000-8000-00000000d010', scope = { tenantId: T, clientId: C };
    await ledger.createAccounts(scope, 'un-admin', [{ id, accountNumber: '1010', accountName: 'Cash', accountType: 'ASSET', accountSubtype: 'BANK' } as any]);
    expect(await ledger.setAccountActive(scope, 'un-prep', id, false)).toEqual({ accountId: id, isActive: false });
    expect(await code(ledger.setAccountActive(scope, 'un-outsider', id, true))).toBe('LEDGER_ACCESS_DENIED');
    expect(await code(ledger.setAccountActive(scope, 'un-client', id, true))).toBe('LEDGER_ACCESS_DENIED');
    expect(await code(ledger.setAccountActive({ tenantId: T2, clientId: C }, 'un-foreign', id, true))).toBe('LEDGER_ACCESS_DENIED');
    expect((await db.pool.query(`SELECT is_active FROM taxguard_ledger_accounts WHERE tenant_id = $1 AND account_id = $2`, [T, id])).rows[0].is_active).toBe(false);
    expect(await code(ledger.setAccountActive(scope, 'un-admin', '00000000-0000-4000-8000-00000000dead', true))).toBe('ACCOUNT_NOT_FOUND');
    expect(await audits('LEDGER_ACCOUNT_STATUS_CHANGED')).toBe(1);
  });
});

describe('legacy staff assignment', () => {
  const assign = (user: string, over: Record<string, unknown> = {}) => call('taxguard_assign_staff', { p_tenant_id: T, p_client_id: 'UNC2', p_engagement_id: null,
    p_tax_year: 2025, p_role: 'preparer', p_user_id: user, p_assigned_by: 'un-admin', p_reason: 'Synthetic assignment', ...over });
  it('keeps one active person per client and role, with history, also under concurrent requests', async () => {
    expect(await assign('un-client')).toBe('STAFF_MEMBERSHIP_INVALID');
    expect(await assign('un-foreign')).toBe('STAFF_MEMBERSHIP_INVALID');
    expect(await assign('un-prep', { p_tenant_id: T2 })).toBe('ASSIGNMENT_AUTHORITY_REQUIRED');
    expect(await assign('un-prep', { p_tenant_id: T2, p_assigned_by: 'un-foreign' })).toBe('CLIENT_SCOPE_INVALID');
    expect(await assign('un-prep', { p_role: 'owner' })).toBe('INVALID_ASSIGNMENT_ROLE');
    await Promise.all([assign('un-prep'), assign('un-outsider'), assign('un-prep'), assign('un-outsider')]);
    const rows = (await db.pool.query(`SELECT status, count(*)::int AS n FROM taxguard_staff_assignments WHERE tenant_id = $1 AND client_id = 'UNC2' GROUP BY 1`, [T])).rows;
    const n = (status: string) => rows.find(row => row.status === status)?.n ?? 0;
    expect(n('ACTIVE')).toBe(1);
    expect(n('REASSIGNED')).toBeGreaterThan(0);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_assignment_history WHERE tenant_id = $1 AND client_id = 'UNC2'`, [T])).rows[0].n).toBe(n('REASSIGNED'));
  });
  it('refuses an assigner without authority and records each new assignment once', async () => {
    const audits = async () => (await db.pool.query(`SELECT actor_uid, actor_role, metadata FROM taxguard_audit_log WHERE tenant_id = $1 AND action = 'STAFF_ASSIGNED' ORDER BY timestamp`, [T])).rows;
    const assignments = async () => (await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_staff_assignments WHERE tenant_id = $1`, [T])).rows[0].n;
    const before = (await audits()).length, rows = await assignments();
    for (const assigner of ['un-prep', 'un-client', 'un-foreign', 'nobody', '']) {
      expect(await assign('un-prep', { p_role: 'reviewer', p_assigned_by: assigner }), assigner).toBe('ASSIGNMENT_AUTHORITY_REQUIRED');
    }
    expect(await assignments()).toBe(rows);
    expect((await audits()).length).toBe(before);
    await assign('un-prep', { p_role: 'reviewer' });
    await assign('un-prep', { p_role: 'reviewer' });
    const after = await audits();
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)).toMatchObject({ actor_uid: 'un-admin', actor_role: 'admin', metadata: { clientId: 'UNC2', role: 'reviewer', staffUid: 'un-prep', previousStaffUid: null, reason: 'Synthetic assignment' } });
  });
  it('is not callable by a browser role', async () => {
    const session = await db.connect();
    try {
      for (const role of ['anon', 'authenticated']) {
        await session.query(`SET ROLE ${role}`);
        await expect(session.query(`SELECT public.taxguard_assign_staff($1,'UNC2',NULL,2025,'preparer','un-prep','un-admin','x')`, [T]), role).rejects.toThrow('permission denied');
        await session.query('RESET ROLE');
      }
    } finally { await session.end(); }
  });
});

describe('security outbox metrics', () => {
  it('counts only the tenant\'s own events', async () => {
    const recorder = (tenant: string) => new SecurityEventRecorder(pgRpc(db.pool), tenant, 100, 'outbox');
    await recorder(T).recordDurably({ eventType: 'INVALID_CREDENTIALS', severity: 'warning' }, randomUUID());
    expect(await recorder(T).durableStatus()).toMatchObject({ pending: 1, blocked: 0, delivered: 0, oldestPendingAt: expect.any(String) });
    expect(await recorder(T2).durableStatus()).toEqual({ pending: 0, blocked: 0, delivered: 0, oldestPendingAt: null });
    await recorder(T).dispatch();
    expect(await recorder(T).durableStatus()).toEqual({ pending: 0, blocked: 0, delivered: 1, oldestPendingAt: null });
  });
});

describe('own security history', () => {
  it('returns the caller\'s own events without proof fields, only for the caller\'s own live session', async () => {
    await db.pool.query(`INSERT INTO taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata) VALUES
      ('${T}', 'SESSION_REVOKED', 'un-prep', 'accountant', '{"reason":"synthetic","tokenHash":"must-not-appear","secret":"must-not-appear"}'),
      ('${T}', 'SESSION_REVOKED', 'un-admin', 'admin', '{"targetUid":"un-prep"}'), ('${T}', 'SESSION_REVOKED', 'un-rev', 'reviewer', '{"reason":"someone-else"}'),
      ('${T2}', 'SESSION_REVOKED', 'un-foreign', 'admin', '{"targetUid":"un-prep","reason":"other-tenant"}')`);
    const own = (uid: string, token: string, limit = 50, tenant = T) => call('taxguard_list_own_security_events', { p_tenant: tenant, p_uid: uid, p_hash: hash(token), p_limit: limit });
    const events = (await own('un-prep', 'prep')) as any[];
    expect(events.map(e => [e.actorUid, e.byAdministrator]).sort()).toEqual([['un-admin', true], ['un-prep', false]]);
    expect(JSON.stringify(events)).not.toMatch(/must-not-appear|someone-else|other-tenant/);
    expect(await own('un-prep', 'prep', 1)).toHaveLength(1);
    expect(await own('un-prep', 'prep', 101)).toBe('SESSION_INPUT_INVALID');
    expect(typeof await own('un-prep', 'fresh'), 'another person\'s session').toBe('string');
    expect(typeof await own('un-prep', 'prep', 50, T2), 'another tenant').toBe('string');
  });

  it('lets a super administrator sign out their own other sessions, keeping the current one', async () => {
    await db.pool.query(`INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'un-super', 'super_admin', 'active');
      INSERT INTO taxguard_identities(tenant_id, uid, user_data) VALUES ('${T}', 'un-super', '{"id":"un-super","tenantId":"${T}","role":"super_admin","status":"active","email":"un-super@example.test"}');`);
    for (const token of ['super-1', 'super-2', 'super-3']) await db.pool.query(`INSERT INTO taxguard_sessions(tenant_id, uid, session_token_hash, auth_time, expires_at, aal)
      VALUES ('${T}', 'un-super', $1, floor(extract(epoch FROM now()))::bigint - 5, floor(extract(epoch FROM now()) * 1000)::bigint + 3600000, 'aal2')`, [hash(token)]);
    const args = (token: string) => ({ p_tenant: T, p_uid: 'un-super', p_hash: hash(token) });
    expect(await call('taxguard_list_own_sessions', args('super-1'))).toHaveLength(3);
    await call('taxguard_revoke_other_own_sessions', args('super-1'));
    expect(await call('taxguard_list_own_sessions', args('super-1'))).toHaveLength(1);
    expect(await call('taxguard_list_own_sessions', args('super-2'))).toBe('SESSION_AUTHORITY_DENIED');
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_sessions WHERE uid = 'un-prep' AND NOT revoked`)).rows[0].n).toBe(1);
  });
});

describe('directories, shared lists and sessions: who is answered', () => {
  const directory = (actor: string, tenant = T) => call('taxguard_list_staff_members', { p_tenant: tenant, p_actor: actor, p_status: null, p_page_size: 50, p_after_created: null, p_after_id: null });
  it('only an administrator of the practice reads the staff directory', async () => {
    const uids = (await directory('un-admin') as Array<{ uid: string }>).map(m => m.uid);
    expect(uids).toEqual(expect.arrayContaining(['un-admin', 'un-prep', 'un-rev']));
    expect(uids).not.toContain('un-foreign');
    for (const [actor, tenant] of [['un-prep', T], ['un-client', T], ['un-foreign', T], ['un-admin', T2], ['nobody', T]]) expect(await directory(actor, tenant), actor).toBe('STAFF_ADMIN_REQUIRED');
  });

  it('clients and other practices do not read the firm lists', async () => {
    const lists: Array<[string, Record<string, unknown>]> = [['taxguard_bill_catalog', {}], ['taxguard_docreq_template_list', {}], ['taxguard_tax_source_list', {}]];
    for (const [name, extra] of lists) {
      expect(Array.isArray(await call(name, { p_tenant: T, p_actor: 'un-mgr', ...extra })), name).toBe(true);
      for (const actor of ['un-client', 'un-foreign', 'nobody']) expect(await call(name, { p_tenant: T, p_actor: actor, ...extra }), `${name} ${actor}`).toMatch(/^[A-Z_]+$/);
    }
  });

  it('the invoice page of a client answers its own client and the practice, not an unassigned accountant or another client', async () => {
    const page = (actor: string, client = C) => call('taxguard_bill_page', { p_tenant: T, p_client: client, p_actor: actor });
    for (const actor of ['un-mgr', 'un-prep', 'un-client']) expect(typeof await page(actor), actor).toBe('object');
    for (const actor of ['un-outsider', 'un-foreign', 'nobody']) expect(await page(actor), actor).toMatch(/^[A-Z_]+$/);
    expect(await page('un-client', 'UNC2')).toMatch(/^[A-Z_]+$/);
  });

  it('a session is ended by its owner or by an administrator with a recent sign-in, and by nobody else', async () => {
    const open = async (uid: string, token: string) => (await db.pool.query(`INSERT INTO taxguard_sessions(tenant_id, uid, session_token_hash, auth_time, expires_at, aal)
      VALUES ($1, $2, $3, floor(extract(epoch FROM now()))::bigint - 5, floor(extract(epoch FROM now()) * 1000)::bigint + 3600000, 'aal2') RETURNING id`, [T, uid, hash(token)])).rows[0].id as string;
    const live = async (id: string) => (await db.pool.query('SELECT NOT revoked AS live FROM taxguard_sessions WHERE id = $1', [id])).rows[0].live as boolean;
    await open('un-rev', 'rev-current'); await open('un-admin', 'admin-now');
    const other = await open('un-rev', 'rev-other'), third = await open('un-rev', 'rev-third');
    const own = (uid: string, token: string) => call('taxguard_revoke_own_session', { p_tenant: T, p_uid: uid, p_hash: hash(token), p_session_id: other });
    const byAdmin = (actor: string, token: string) => call('taxguard_admin_revoke_member_sessions', { p_tenant: T, p_actor: actor, p_hash: hash(token), p_target: 'un-rev', p_reason_category: 'security_incident' });
    await own('un-prep', 'prep'); await own('un-prep', 'rev-current'); await own('un-rev', 'never-issued');
    expect(await live(other)).toBe(true);
    await own('un-rev', 'rev-current');
    expect(await live(other)).toBe(false);
    // Exact codes: a session without MFA, or one that belongs to someone else, is not a session of this person at all.
    for (const [actor, token, code] of [['un-prep', 'prep', 'STAFF_ADMIN_REQUIRED'], ['un-admin', 'no-mfa', 'SESSION_AUTHORITY_DENIED'], ['un-admin', 'old', 'STAFF_REAUTHENTICATION_REQUIRED'],
      ['un-admin', 'fresh2', 'SESSION_AUTHORITY_DENIED'], ['un-foreign', 'foreign', 'SESSION_AUTHORITY_DENIED']]) expect(await byAdmin(actor, token), `${actor} ${token}`).toBe(code);
    expect(await live(third)).toBe(true);
    await byAdmin('un-admin', 'admin-now');
    expect(await live(third)).toBe(false);
  });

  it('signing out ends exactly that session once, records it, and accepts neither another practice nor a malformed token', async () => {
    const live = async (token: string) => (await db.pool.query('SELECT NOT revoked AS live FROM taxguard_sessions WHERE session_token_hash = $1', [hash(token)])).rows[0].live as boolean;
    for (const token of ['out-here', 'out-stays']) await db.pool.query(`INSERT INTO taxguard_sessions(tenant_id, uid, session_token_hash, auth_time, expires_at, aal)
      VALUES ($1, 'un-rev', $2, floor(extract(epoch FROM now()))::bigint - 5, floor(extract(epoch FROM now()) * 1000)::bigint + 3600000, 'aal2')`, [T, hash(token)]);
    const out = (tenant: string, value: string) => call('taxguard_revoke_session', { p_tenant: tenant, p_token_hash: value });
    const before = await audits('SESSION_REVOKED');
    expect(await out(T2, hash('out-here'))).toEqual({ revoked: false });
    expect(await out(T, hash('never-issued'))).toEqual({ revoked: false });
    expect(await out(T, 'out-here')).toBe('SESSION_INPUT_INVALID');
    expect([await live('out-here'), await audits('SESSION_REVOKED')]).toEqual([true, before]);
    // Two sign-outs at once: one ends the session, the other finds nothing to end.
    const both = await Promise.all([out(T, hash('out-here')), out(T, hash('out-here'))]);
    expect(both.map(r => (r as { revoked: boolean }).revoked).sort()).toEqual([false, true]);
    expect([await live('out-here'), await live('out-stays'), await audits('SESSION_REVOKED')]).toEqual([false, true, before + 1]);
  });
});
