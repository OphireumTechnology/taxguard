import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { createOnboardingRouter } from '../server/routes/onboarding-durable.routes';
import { OnboardingStore } from '../server/taxguard/onboarding/onboardingStore';
import { practiceManagerRequestAllowed } from '../server/practiceManagerAccess';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// Corrections to an approved client profile (proposal 20270101090000) on a real PostgreSQL server.
// Synthetic people, numbers and consent wording only.
const T = 'tenantChg', OTHER = 'tenantChgOther';
let db: TestDatabase; let A = '', B = '', E = '';
const call = async (fn: string, args: Record<string, unknown>) => {
  const r = await pgRpc(db.pool).rpc(fn, args);
  if (r.error) throw Object.assign(new Error(r.error.message), { code: r.error.message });
  return r.data as any;
};
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e.code);
let n = 0;
const ask = (client: string, actor: string, field: string, value: unknown, reason = 'The recorded value is out of date.', key = 'chg-key-' + ++n) =>
  call('taxguard_profile_change_create', { p_tenant: T, p_client: client, p_actor: actor, p_key: key, p_field: field, p_value: value, p_reason: reason });
const decide = (actor: string, q: any, decision: string, x: { document?: string; note?: string; internal?: string; override?: boolean } = {}, tenant = T) =>
  call('taxguard_profile_change_decide', { p_tenant: tenant, p_actor: actor, p_change: q.changeId, p_version: q.version, p_decision: decision, p_document: x.document ?? null,
    p_client_note: x.note ?? null, p_internal_note: x.internal ?? null, p_duplicate_override: x.override ?? false });
const withdraw = (client: string, actor: string, q: any) => call('taxguard_profile_change_withdraw', { p_tenant: T, p_client: client, p_actor: actor, p_change: q.changeId, p_version: q.version });
const list = (client: string, actor: string, tenant = T) => call('taxguard_profile_change_list', { p_tenant: tenant, p_client: client, p_actor: actor });
const queue = (actor: string, tenant = T) => call('taxguard_profile_change_queue', { p_tenant: tenant, p_actor: actor });
const record = async (client: string) => (await db.pool.query('SELECT * FROM taxguard_client_onboarding WHERE tenant_id = $1 AND client_id = $2', [T, client])).rows[0];
const identityDoc = (client: string, id: string, status = 'VERIFIED', quarantine = 'CLEAN', category = 'identity') => db.pool.query(`INSERT INTO taxguard_documents
  (document_id, tenant_id, client_id, engagement_id, tax_year, version, hash, mime_type, status, quarantine_status, category, created_by)
  VALUES ($1, $2, $3, 'chg-engagement', 2025, 1, repeat('a', 64), 'application/pdf', $4, $5, $6, 'chg-seed')`, [id, T, client, status, quarantine, category]);
const address = { street: '9 New Street', city: 'Greenville', state: 'sc', postalCode: '29601-1234' };

const approved = async (uid: string, fields: Record<string, unknown>) => {
  const client = (await call('taxguard_provision_client_identity', { p_tenant: T, p_uid: uid, p_email: `${uid}@example.test`, p_name: fields.legalName })).clientId;
  const who = { p_tenant: T, p_client: client, p_actor: uid };
  let v = await call('taxguard_onb_save', { ...who, p_revision: 0, p_fields: { street: '1 Old Street', city: 'Columbia', state: 'SC', postalCode: '29201', ...fields } });
  v = await call('taxguard_onb_submit', { ...who, p_revision: v.revision, p_consent_version: 'SYNTHETIC-TEST-1', p_signer: 'Synthetic Signer' });
  await identityDoc(client, 'first-id-' + uid);
  await call('taxguard_onb_decide', { ...who, p_actor: 'chg-mgr', p_revision: v.revision, p_decision: 'approve', p_client_reason: null, p_internal_note: null, p_duplicate_override: false });
  return client as string;
};

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic practice'), ('${OTHER}', 'Other synthetic practice');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'chg-mgr', 'practice_manager', 'active'), ('${T}', 'chg-admin', 'admin', 'active'),
      ('${T}', 'chg-acct', 'accountant', 'active'), ('${OTHER}', 'chg-foreign', 'practice_manager', 'active');
    INSERT INTO taxguard_onb_consent_versions(tenant_id, version, consent_text, approved_by, approved_at, status) VALUES
      ('${T}', 'SYNTHETIC-TEST-1', repeat('Synthetic test consent wording only, not legal text. ', 3), 'Synthetic test fixture', now(), 'APPROVED')`);
  A = await approved('chg-a', { taxpayerType: 'individual', legalName: 'Synthetic Person A', tinType: 'SSN', tinLast4: '4321' });
  B = await approved('chg-b', { taxpayerType: 'individual', legalName: 'Synthetic Person B', tinType: 'SSN', tinLast4: '8765' });
  E = await approved('chg-e', { taxpayerType: 'entity', legalName: 'Synthetic Company E', tinType: 'EIN', tinLast4: '1122', repName: 'Synthetic Officer', repTitle: 'President' });
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('asking for a change', () => {
  it('only the owner asks, for a complete and different value, once the onboarding is approved', async () => {
    for (const actor of ['chg-b', 'chg-mgr', 'chg-acct']) expect(await code(ask(A, actor, 'address', address)), actor).toBe('ONBOARDING_CLIENT_REQUIRED');
    for (const value of [{}, { ...address, postalCode: 'abc' }, { ...address, state: 'South' }, { ...address, extra: 'x' }, { ...address, city: null }, []])
      expect(await code(ask(A, 'chg-a', 'address', value)), JSON.stringify(value)).toBe('PROFILE_CHANGE_INPUT_INVALID');
    expect(await code(ask(A, 'chg-a', 'status', { status: 'APPROVED' }))).toBe('PROFILE_CHANGE_INPUT_INVALID');
    expect(await code(ask(A, 'chg-a', 'representative', { repName: 'Someone Else', repTitle: 'Agent' }))).toBe('PROFILE_CHANGE_INPUT_INVALID'); // a person has none
    expect(await code(ask(A, 'chg-a', 'legalName', { legalName: 'Synthetic Person A' }))).toBe('PROFILE_CHANGE_NO_DIFFERENCE');
    expect(await code(ask(A, 'chg-a', 'address', address, 'short'))).toBe('PROFILE_CHANGE_INPUT_INVALID');
    const draft = (await call('taxguard_provision_client_identity', { p_tenant: T, p_uid: 'chg-draft', p_email: 'chg-draft@example.test', p_name: 'Synthetic Draft' })).clientId;
    expect(await code(ask(draft, 'chg-draft', 'address', address))).toBe('PROFILE_CHANGE_ONBOARDING_OPEN');
    expect(await list(A, 'chg-a')).toEqual([]);
  });

  it('never stores a full identification number, whether as the value or inside a sentence', async () => {
    for (const tinLast4 of ['123456789', '123-45-6789', '12345']) expect(await code(ask(A, 'chg-a', 'tin', { tinType: 'SSN', tinLast4 }))).toBe('ONBOARDING_FULL_TIN_REFUSED');
    for (const reason of ['My number is 123-45-6789 now.', 'New EIN: 12-3456789 please', 'It is 123456789, thanks', 'It is 123 45 6789 now'])
      expect(await code(ask(A, 'chg-a', 'address', address, reason)), reason).toBe('ONBOARDING_FULL_TIN_REFUSED');
    expect(await code(ask(A, 'chg-a', 'legalName', { legalName: 'Person 123-45-6789' }))).toBe('ONBOARDING_FULL_TIN_REFUSED');
    expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_profile_changes')).rows[0].n).toBe(0);
  });

  it('a repeated request answers the same; a second open change of one kind and a reused key are refused', async () => {
    const first = await ask(A, 'chg-a', 'address', address, 'We moved in December.', 'chg-same-key');
    expect(first).toMatchObject({ status: 'PENDING', field: 'address', previous: { city: 'Columbia' }, proposed: { city: 'Greenville', state: 'SC', postalCode: '29601-1234' } });
    expect(await ask(A, 'chg-a', 'address', address, 'We moved in December.', 'chg-same-key')).toEqual(first);
    expect(await code(ask(A, 'chg-a', 'address', { ...address, city: 'Easley' }, 'We moved in December.', 'chg-same-key'))).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await code(ask(A, 'chg-a', 'address', { ...address, city: 'Easley' }))).toBe('PROFILE_CHANGE_ALREADY_OPEN');
    expect(await code(withdraw(B, 'chg-b', first))).toBe('PROFILE_CHANGE_NOT_FOUND');
    expect(await withdraw(A, 'chg-a', first)).toMatchObject({ status: 'WITHDRAWN' });
    expect(await code(decide('chg-mgr', { ...first, version: 2 }, 'approve'))).toBe('PROFILE_CHANGE_ALREADY_DECIDED');
    expect((await record(A)).city).toBe('Columbia');
  });

  it('two requests at once leave one open change', async () => {
    const both = await Promise.all([1, 2].map(i => code(ask(A, 'chg-a', 'address', { ...address, street: i + ' Race Street' }))));
    expect(both.sort()).toEqual(['OK', 'PROFILE_CHANGE_ALREADY_OPEN']);
    await withdraw(A, 'chg-a', (await list(A, 'chg-a'))[0]);
  });
});

describe('deciding', () => {
  it('a manager of the same practice decides; the client reads no internal note and no staff name', async () => {
    const q = await ask(A, 'chg-a', 'address', address);
    for (const actor of ['chg-acct', 'chg-a']) expect(await code(decide(actor, q, 'approve')), actor).toMatch(/PRACTICE_MANAGER_REQUIRED|PRACTICE_ACCESS_DENIED/);
    expect(await code(decide('chg-foreign', q, 'approve'))).toBe('PRACTICE_ACCESS_DENIED');
    expect(await code(decide('chg-foreign', q, 'approve', {}, OTHER))).toBe('PROFILE_CHANGE_NOT_FOUND');
    expect(await queue('chg-foreign', OTHER)).toEqual([]);
    expect(await code(queue('chg-acct'))).toBe('PRACTICE_MANAGER_REQUIRED');
    expect((await queue('chg-mgr')).map((x: any) => x.changeId)).toEqual([q.changeId]);
    expect(await code(decide('chg-mgr', q, 'reject'))).toBe('ONBOARDING_REASON_REQUIRED');
    expect(await code(decide('chg-mgr', { ...q, version: 9 }, 'approve'))).toBe('PROFILE_CHANGE_VERSION_CONFLICT');
    expect(await decide('chg-mgr', q, 'reject', { note: 'Please send the full address.', internal: 'CHG-PRIVATE looked odd' })).toMatchObject({ status: 'REJECTED', internalNote: 'CHG-PRIVATE looked odd' });
    expect((await record(A)).street).toBe('1 Old Street');
    const seen = JSON.stringify(await list(A, 'chg-a'));
    expect(seen).toContain('Please send the full address.');
    expect(seen).not.toMatch(/CHG-PRIVATE|chg-mgr|internalNote|decidedBy/);
    expect(await code(list(A, 'chg-b'))).toBe('PRACTICE_ACCESS_DENIED');
  });

  it('an approved address changes the record once, even when two people approve at the same time', async () => {
    const before = await record(A), q = await ask(A, 'chg-a', 'address', address);
    const both = await Promise.all(['chg-mgr', 'chg-admin'].map(actor => code(decide(actor, q, 'approve'))));
    expect(both.sort()).toEqual(['OK', 'PROFILE_CHANGE_ALREADY_DECIDED']);
    expect(await record(A)).toMatchObject({ street: '9 New Street', city: 'Greenville', state_code: 'SC', postal_code: '29601-1234', revision: before.revision + 1, status: 'APPROVED', legal_name: before.legal_name, consent_signer: before.consent_signer });
  });

  it('a new name needs a verified, clean identity document of this client, and reaches the sign-in name', async () => {
    const q = await ask(A, 'chg-a', 'legalName', { legalName: 'Synthetic Person Renamed' });
    await identityDoc(A, 'chg-pending', 'PENDING_REVIEW'); await identityDoc(A, 'chg-quarantined', 'VERIFIED', 'QUARANTINED'); await identityDoc(A, 'chg-w2', 'VERIFIED', 'CLEAN', 'income'); await identityDoc(A, 'chg-marriage');
    for (const document of [undefined, 'chg-pending', 'chg-quarantined', 'chg-w2', 'first-id-chg-b'])
      expect(await code(decide('chg-mgr', q, 'approve', { document })), String(document)).toBe('ONBOARDING_IDENTITY_DOCUMENT_REQUIRED');
    expect((await queue('chg-mgr'))[0].identityDocuments.map((d: any) => d.documentId)).toContain('chg-marriage');
    expect(await decide('chg-mgr', q, 'approve', { document: 'chg-marriage' })).toMatchObject({ status: 'APPROVED', documentId: 'chg-marriage', documentVersion: 1, documentSha256: 'a'.repeat(64), duplicateDecision: 'NONE_FOUND' });
    expect((await record(A)).legal_name).toBe('Synthetic Person Renamed');
    const names = (await db.pool.query(`SELECT c.name, i.user_data->>'name' AS signin FROM taxguard_clients c JOIN taxguard_identities i ON i.uid = c.owner_uid WHERE c.client_id = $1`, [A])).rows[0];
    expect(names).toEqual({ name: 'Synthetic Person Renamed', signin: 'Synthetic Person Renamed' });
    // The ordinary contact update compares both names, so it must still work.
    expect((await call('taxguard_update_client_profile', { p_tenant: T, p_uid: 'chg-a', p_patch: { phone: '803-555-0100' } })).user.name).toBe('Synthetic Person Renamed');
  });

  it('a change that makes two clients look the same needs a reasoned override', async () => {
    await decide('chg-mgr', await ask(B, 'chg-b', 'legalName', { legalName: 'synthetic  person renamed' }), 'approve', { document: 'first-id-chg-b' });
    const q = await ask(B, 'chg-b', 'tin', { tinType: 'SSN', tinLast4: '4321' }), document = 'first-id-chg-b';
    expect(await code(decide('chg-mgr', q, 'approve', { document }))).toBe('ONBOARDING_DUPLICATE_REVIEW_REQUIRED');
    expect(await code(decide('chg-mgr', q, 'approve', { document, override: true, internal: 'short' }))).toBe('ONBOARDING_DUPLICATE_REVIEW_REQUIRED');
    expect((await record(B)).tin_last4).toBe('8765'); // the refused decision changed nothing
    expect(await decide('chg-mgr', q, 'approve', { document, override: true, internal: 'Two different people, both identified in person.' })).toMatchObject({ duplicateDecision: 'OVERRIDE_APPROVED' });
    expect((await record(B)).tin_last4).toBe('4321');
  });

  it('a company changes its representative, and a record changed meanwhile is not overwritten', async () => {
    const q = await ask(E, 'chg-e', 'representative', { repName: 'Synthetic Successor', repTitle: 'Treasurer' });
    await db.pool.query(`UPDATE taxguard_client_onboarding SET rep_title = 'Chair' WHERE client_id = $1`, [E]);
    expect(await code(decide('chg-mgr', q, 'approve', { document: 'first-id-chg-e' }))).toBe('PROFILE_CHANGE_RECORD_CHANGED');
    await withdraw(E, 'chg-e', q);
    await decide('chg-admin', await ask(E, 'chg-e', 'representative', { repName: 'Synthetic Successor', repTitle: 'Treasurer' }), 'approve', { document: 'first-id-chg-e' });
    expect(await record(E)).toMatchObject({ rep_name: 'Synthetic Successor', rep_title: 'Treasurer' });
  });

  it('a manager suspended while waiting decides nothing', async () => {
    const q = await ask(E, 'chg-e', 'address', address), holder = await db.pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query(`SELECT pg_advisory_xact_lock(hashtext('taxguard:onboarding:${T}:${E}'))`);
      const waiting = code(decide('chg-admin', q, 'approve'));
      for (let i = 0; i < 100; i++) { if ((await db.pool.query(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`)).rows[0].n) break; await new Promise(r => setTimeout(r, 20)); }
      await db.pool.query(`UPDATE taxguard_members SET status = 'suspended' WHERE tenant_id = '${T}' AND uid = 'chg-admin'`);
      await holder.query('COMMIT');
      expect(await waiting).toBe('PRACTICE_ACCESS_DENIED');
    } finally { holder.release(); }
    expect((await record(E)).street).toBe('1 Old Street');
  });
});

describe('what is kept', () => {
  it('history cannot be changed or removed, and only the server role may call the functions', async () => {
    const id = (await list(A, 'chg-a')).find((x: any) => x.status === 'APPROVED').changeId;
    for (const sql of [`UPDATE taxguard_profile_changes SET proposed = '{}' WHERE change_id = '${id}'`, `UPDATE taxguard_profile_changes SET status = 'PENDING', version = version + 1 WHERE change_id = '${id}'`,
      `DELETE FROM taxguard_profile_changes WHERE change_id = '${id}'`, 'TRUNCATE taxguard_profile_changes']) await expect(db.pool.query(sql), sql).rejects.toThrow('PROFILE_CHANGE_IMMUTABLE');
    const open = (await db.pool.query(`SELECT r.rolname, p.proname FROM pg_proc p, pg_roles r WHERE p.proname LIKE 'taxguard\\_profile\\_change%' AND r.rolname IN ('anon','authenticated') AND has_function_privilege(r.oid, p.oid, 'EXECUTE')`)).rows;
    expect(open).toEqual([]);
    const tables = (await db.pool.query(`SELECT r.rolname FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role') AND has_table_privilege(r.oid, 'taxguard_profile_changes', 'SELECT')`)).rows;
    expect(tables).toEqual([]);
  });

  it('the audit log names the kind of a change and never its value; the client is told', async () => {
    const rows = (await db.pool.query(`SELECT action, metadata::text AS m FROM taxguard_audit_log WHERE tenant_id = $1 AND action LIKE 'PROFILE_CHANGE_%'`, [T])).rows;
    expect(new Set(rows.map(r => r.action))).toEqual(new Set(['PROFILE_CHANGE_REQUESTED', 'PROFILE_CHANGE_WITHDRAWN', 'PROFILE_CHANGE_APPROVED', 'PROFILE_CHANGE_REJECTED']));
    expect(rows.map(r => r.m).join()).not.toMatch(/Greenville|Renamed|Successor|4321|CHG-PRIVATE/);
    const notices = (await db.pool.query(`SELECT DISTINCT kind FROM taxguard_client_notifications WHERE client_id = $1 AND kind LIKE 'PROFILE%' ORDER BY kind`, [A])).rows;
    expect(notices).toEqual([{ kind: 'PROFILE_CHANGE_APPROVED' }, { kind: 'PROFILE_CHANGE_REJECTED' }]);
  });
});

describe('over HTTP', () => {
  it('a client reaches only its own record, staff decide, and every refusal keeps its code', async () => {
    const app = express().use(express.json()).use('/api/stage-one', createOnboardingRouter({ store: () => new OnboardingStore(pgRpc(db.pool) as any), enabled: () => true,
      authenticate: (req: any, _res, next) => { const [id, role, clientId] = String(req.headers.authorization).split('|'); req.user = { id, role, clientId, tenantId: T, status: 'active' }; next(); } }));
    const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const send = async (who: string, method: string, path: string, body?: unknown, key = 'http-key-1') => {
      const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/stage-one${path}`, { method, headers: { Authorization: who, 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: body === undefined ? undefined : JSON.stringify(body) });
      return [r.status, await r.json()] as [number, any];
    };
    const owner = `chg-b|client|${B}`, manager = 'chg-mgr|practice_manager|';
    try {
      const body = { field: 'address', value: address, reason: 'We moved in December.' };
      const [status, q] = await send(owner, 'POST', '/me/changes', body);
      expect([status, q.clientId, q.status]).toEqual([200, B, 'PENDING']);
      expect((await send(owner, 'POST', '/me/changes', body))[1].changeId).toBe(q.changeId);
      expect(await send(owner, 'POST', '/me/changes', { ...body, value: { ...address, city: 'Easley' } }, 'http-key-2')).toEqual([409, { code: 'PROFILE_CHANGE_ALREADY_OPEN' }]);
      expect((await send(owner, 'POST', '/me/changes', { ...body, value: undefined }, 'http-key-3'))[0]).toBe(400);
      expect(await send(owner, 'POST', '/me/changes', { ...body, field: 'tin', value: { tinType: 'SSN', tinLast4: '123-45-6789' } }, 'http-key-4')).toEqual([400, { code: 'ONBOARDING_FULL_TIN_REFUSED' }]);
      expect((await send(owner, 'GET', `/clients/${A}/changes`))[0]).toBe(403);
      for (const path of ['/changes', `/changes/${q.changeId}/decision`]) expect((await send(owner, path === '/changes' ? 'GET' : 'POST', path, path === '/changes' ? undefined : { version: 1, decision: 'approve' }))[0]).toBe(403);
      expect((await send('chg-acct|accountant|', 'GET', '/changes'))[0]).toBe(403);
      expect((await send(manager, 'GET', '/changes'))[1].items.map((x: any) => x.changeId)).toContain(q.changeId);
      expect(await send(manager, 'POST', '/changes/not-an-id/decision', { version: 1, decision: 'approve' })).toEqual([404, { code: 'PROFILE_CHANGE_NOT_FOUND' }]);
      expect((await send(manager, 'POST', `/changes/${q.changeId}/decision`, { version: 1, decision: 'approve' }))[1].status).toBe('APPROVED');
      expect((await send(owner, 'GET', '/me'))[1].address.city).toBe('Greenville');
      for (const [k, v] of [['NODE_ENV', 'test'], ['TAXGUARD_PRACTICE_STORE', 'durable'], ['SUPABASE_URL', 'http://127.0.0.1:1'], ['SUPABASE_SERVICE_ROLE_KEY', 'synthetic']]) vi.stubEnv(k, v);
      for (const [method, path] of [['GET', '/changes'], ['GET', `/clients/${B}/changes`], ['POST', `/changes/${q.changeId}/decision`]])
        expect(practiceManagerRequestAllowed('practice_manager', method, '/api/stage-one' + path), path).toBe(true);
      expect(practiceManagerRequestAllowed('practice_manager', 'POST', '/api/stage-one/me/changes')).toBe(false);
      expect(JSON.stringify((await send(owner, 'GET', '/me/changes'))[1])).not.toContain('chg-mgr');
    } finally { server.close(); vi.unstubAllEnvs(); }
  });
});
