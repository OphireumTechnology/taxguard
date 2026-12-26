import express from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStaffAccessRouter } from '../server/routes/staff-access.routes';
import { createSuperAdminConsoleRouter } from '../server/routes/superAdminConsole.routes';
import { StaffAccessRateLimit } from '../server/staffAccessRateLimit';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// Gaps R5 and R8 on real PostgreSQL over HTTP: the staff access API under simultaneous requests, and the durable super
// administrator console. Synthetic people; the identity provider is a stand-in that reads the person from the test token.
const T = 'race-t', N = 8;
let db: TestDatabase, server: Server, origin: string;
const token = (uid: string) => 'tg_live_' + createHash('sha256').update('synthetic-' + uid).digest('hex');
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const people: Record<string, string> = { adm1: 'admin', adm2: 'admin', adm3: 'admin', root: 'super_admin', prep: 'accountant' };
async function http(uid: string | null, method: string, path: string, body?: unknown, base = '/staff') {
  const r = await fetch(origin + base + path, { method, headers: { 'content-type': 'application/json', ...(uid ? { 'x-uid': uid } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, body: await r.json() as any };
}
const tally = (rs: Array<{ status: number; body: any }>) => rs.map(r => r.status < 300 ? 'ok' : r.body.code).sort();
const n = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0].n as number;
const invite = (uid: string, email: string) => http(uid, 'POST', '/invitations', { email, role: 'accountant', legalFirstName: 'Synthetic', legalLastName: 'Invitee' });

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id,name) VALUES('${T}','Synthetic practice')`);
  for (const [uid, role] of Object.entries(people)) {
    await db.pool.query(`INSERT INTO taxguard_members(tenant_id,uid,role,status) VALUES($1,$2,$3,'active')`, [T, uid, role]);
    await db.pool.query(`INSERT INTO taxguard_identities(tenant_id,uid,user_data) VALUES($1,$2,$3)`, [T, uid, { id: uid, tenantId: T, role, status: 'active', email: `${uid}@example.test` }]);
    await db.pool.query(`INSERT INTO taxguard_sessions(tenant_id,uid,session_token_hash,auth_time,expires_at,aal)
      VALUES($1,$2,$3,floor(extract(epoch FROM now()))::bigint - 5,floor(extract(epoch FROM now())*1000)::bigint + 3600000,'aal2')`, [T, uid, hash(token(uid))]);
  }
  const authenticate = (req: any, _res: any, next: any) => { const uid = req.get('x-uid'); if (uid) { req.user = { id: uid, tenantId: T, role: people[uid], status: 'active', sessionAssuranceLevel: 'aal2', email: `${uid}@example.test`, name: uid }; req.token = token(uid); } next(); };
  const app = express(); app.use(express.json());
  app.use('/staff', createStaffAccessRouter({ client: () => pgRpc(db.pool) as any, tenantId: () => T, limiter: new StaffAccessRateLimit(100_000, 60_000), sharedLimiter: null, authenticate,
    verifyIdentity: async t => { const [uid, email] = t.split('|'); return { uid, email, emailVerified: true, aal: 'aal2', verifiedFactorCount: 1, authTime: Math.floor(Date.now() / 1000), primaryAuthTime: Math.floor(Date.now() / 1000) } as any; } }));
  app.use('/root', createSuperAdminConsoleRouter({ client: () => pgRpc(db.pool) as any, authenticate }));
  server = createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 240_000);
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => server ? server.close(() => r()) : r()); await db?.stop(); });

describe('staff access under simultaneous requests', () => {
  it('one pending invitation per address, one acceptance per invitation and one activation per person', async () => {
    const invited = await Promise.all(Array.from({ length: N }, (_, i) => invite(i % 2 ? 'adm1' : 'adm2', 'new@example.test')));
    expect(tally(invited).filter(x => x === 'ok'), JSON.stringify(tally(invited))).toHaveLength(1);
    expect(await n(`SELECT count(*)::int n FROM taxguard_staff_invitations WHERE tenant_id=$1 AND email='new@example.test' AND status='pending'`, [T])).toBe(1);
    const winner = invited.findIndex(r => r.status < 300), secret = invited[winner].body.token;
    expect(typeof secret).toBe('string');
    const accept = (uid: string) => http(null, 'POST', '/invitation/accept', { token: secret, providerAccessToken: `${uid}|new@example.test` });
    const accepted = await Promise.all(Array.from({ length: N }, () => accept('new-person')));
    expect(accepted.some(r => r.status < 300), JSON.stringify(tally(accepted))).toBe(true);
    // The losers are told what happened, not that the service is down.
    for (const r of [...invited, ...accepted].filter(x => x.status >= 300)) expect(r.status, JSON.stringify(r.body)).toBeLessThan(500);
    expect((await accept('someone-else')).status).toBeGreaterThanOrEqual(400);
    expect(await n(`SELECT count(*)::int n FROM taxguard_members WHERE tenant_id=$1 AND uid IN ('new-person','someone-else')`, [T])).toBe(1);
    expect(await n(`SELECT count(*)::int n FROM taxguard_members WHERE uid='new-person' AND status='active'`)).toBe(0);
    const approved = await Promise.all(Array.from({ length: N }, () => http('adm3', 'POST', '/members/new-person/approve', {})));
    expect(tally(approved).filter(x => x === 'ok'), JSON.stringify(tally(approved))).toHaveLength(1);
    for (const r of approved.filter(x => x.status >= 300)) expect(r.status, JSON.stringify(r.body)).toBeLessThan(500);
    expect(await n(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action='STAFF_ACTIVATION_APPROVED' AND metadata::text LIKE '%new-person%'`)).toBe(1);
  });

  it('accepting and revoking the same invitation at once ends in one state, never both', async () => {
    for (let i = 0; i < 6; i++) {
      const email = `both${i}@example.test`, made = await invite('adm1', email);
      const id = (await db.pool.query(`SELECT id FROM taxguard_staff_invitations WHERE email=$1`, [email])).rows[0].id;
      await Promise.all([http(null, 'POST', '/invitation/accept', { token: made.body.token, providerAccessToken: `both-${i}|${email}` }), http('adm1', 'POST', `/invitations/${id}/revoke`, {})]);
      const status = (await db.pool.query(`SELECT status FROM taxguard_staff_invitations WHERE id=$1`, [id])).rows[0].status;
      const member = await n(`SELECT count(*)::int n FROM taxguard_members WHERE uid=$1`, [`both-${i}`]);
      expect([status, member], email).toEqual(status === 'revoked' ? ['revoked', 0] : ['accepted', 1]);
    }
  });

  it('nobody registers without an invitation, and staff cannot invite, approve or suspend', async () => {
    expect((await http(null, 'POST', '/invitation/accept', { token: randomUUID().replace(/-/g, '').padEnd(64, 'a'), providerAccessToken: 'stranger|stranger@example.test' })).status).toBeGreaterThanOrEqual(400);
    expect((await http(null, 'POST', '/invitation/accept', { token: 'x', providerAccessToken: 'stranger|stranger@example.test' })).status).toBeGreaterThanOrEqual(400);
    for (const [method, path, body] of [['POST', '/invitations', { email: 'q@example.test', role: 'admin', legalFirstName: 'Q', legalLastName: 'Q' }], ['POST', '/members/adm1/approve', {}],
      ['POST', '/members/adm1/status', { action: 'suspend', reason: 'Synthetic escalation' }], ['GET', '/members', undefined], ['GET', '/invitations', undefined]] as const)
      expect((await http('prep', method, path, body)).status, path).toBe(403);
    expect(await n(`SELECT count(*)::int n FROM taxguard_members WHERE uid='stranger'`)).toBe(0);
    expect(await n(`SELECT count(*)::int n FROM taxguard_members WHERE uid='adm1' AND status='active' AND role='admin'`)).toBe(1);
  });

  it('a suspended person loses every session, whatever they were doing at that moment', async () => {
    const race = await Promise.all([http('adm1', 'POST', '/members/prep/status', { action: 'suspend', reason: 'Synthetic suspension' }), ...Array.from({ length: 4 }, () => http('prep', 'GET', '/sessions'))]);
    expect(race[0].status, JSON.stringify(race[0].body)).toBeLessThan(300);
    expect((await http('prep', 'GET', '/sessions')).status).toBe(403);
    expect(await n(`SELECT count(*)::int n FROM taxguard_sessions WHERE uid='prep' AND NOT revoked`)).toBe(0);
  });
});

describe('durable super administrator console', () => {
  const views = () => n(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action='DASHBOARD_INSPECTION_VIEW'`);
  it('records each inspection in the database; administrators, staff and strangers are refused', async () => {
    expect(await http('root', 'GET', '/session', undefined, '/root')).toMatchObject({ status: 200, body: { user: { id: 'root' }, session: { assuranceLevel: 'aal2' } } });
    expect(await http('root', 'POST', '/dashboard-views', { dashboard: 'reviewer' }, '/root')).toEqual({ status: 201, body: { recorded: true, dashboard: 'reviewer', mode: 'live' } });
    const row = (await db.pool.query(`SELECT tenant_id, actor_uid, actor_role, metadata FROM taxguard_audit_log WHERE action='DASHBOARD_INSPECTION_VIEW'`)).rows;
    expect(row).toMatchObject([{ tenant_id: T, actor_uid: 'root', actor_role: 'super_admin', metadata: { dashboard: 'reviewer', mode: 'live' } }]);
    expect(await http('root', 'POST', '/dashboard-views', { dashboard: 'unknown' }, '/root')).toMatchObject({ status: 400 });
    for (const uid of ['adm1', 'prep', null]) for (const [m, p, b] of [['GET', '/session'], ['GET', '/dashboards'], ['POST', '/dashboard-views', { dashboard: 'reviewer' }]] as const)
      expect((await http(uid, m, p, b, '/root')).status, `${uid} ${p}`).toBe(403);
    // The database decides again: a browser role claim or somebody else's session is not enough.
    const direct = (actor: string, session: string) => pgRpc(db.pool).rpc('taxguard_super_admin_record_view', { p_tenant: T, p_actor: actor, p_hash: hash(token(session)), p_dashboard: 'reviewer', p_mode: 'live' }).then((r: any) => r.error?.message);
    expect([await direct('adm1', 'adm1'), await direct('root', 'adm1'), await direct('adm1', 'root')]).toEqual(['SUPER_ADMIN_REQUIRED', 'SESSION_AUTHORITY_DENIED', 'SESSION_AUTHORITY_DENIED']);
    expect(await views()).toBe(1);
  });
  it('an ended session opens nothing', async () => {
    await db.pool.query(`UPDATE taxguard_sessions SET revoked = true WHERE uid='root'`);
    expect((await http('root', 'GET', '/session', undefined, '/root')).status).toBe(403);
    expect((await http('root', 'POST', '/dashboard-views', { dashboard: 'reviewer' }, '/root')).status).toBe(403);
    expect(await views()).toBe(1);
  });
});
