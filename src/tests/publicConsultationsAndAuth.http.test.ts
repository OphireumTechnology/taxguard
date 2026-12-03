/**
 * TaxGuard AI — End-to-End HTTP Contract & Security Tests
 *
 * Boots the real Express application (`createTaxGuardApp`) over an isolated
 * in-memory PostgreSQL (PGlite) database on an ephemeral loopback port (`127.0.0.1:0`)
 * and verifies authentication, RBAC, security headers, AI Governance Control Plane,
 * AI Workforce HTTP routes, and durable public consultation requests.
 */

import http from 'http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTaxGuardApp } from '../server/app';
import { createTaxGuardDatabase, type TaxGuardDatabase } from '../server/db/database';
import { hashPasswordScrypt } from '../server/middleware/auth';

describe('TaxGuard AI HTTP Contract, Auth, RBAC & Durable Consultations', () => {
  let db: TaxGuardDatabase;
  let server: http.Server;
  let baseUrl: string;

  let adminToken = '';
  let preparerToken = '';
  let clientToken = '';

  const TENANT_ID = 'tenant_http_synth';

  beforeAll(async () => {
    db = await createTaxGuardDatabase({ inMemory: true });
    const app = createTaxGuardApp(db);

    const passHash = hashPasswordScrypt('SynthPass!2026#Secure');
    await db.query(
      `INSERT INTO taxguard_users (id, tenant_id, email, name, role, status, password_hash)
       VALUES
         ('usr_http_admin', $1, 'admin.http@example.test', 'Synth Admin', 'admin', 'active', $2),
         ('usr_http_prep', $1, 'prep.http@example.test', 'Synth Preparer', 'preparer', 'active', $2),
         ('usr_http_client', $1, 'client.http@example.test', 'Synth Client', 'client', 'active', $2)`,
      [TENANT_ID, passHash]
    );

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('Failed to bind ephemeral port');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }, 30000);

  afterAll(async () => {
    // fetch keeps loopback sockets alive; close() alone waits for them to time out.
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    await closed;
    await db.close();
  });

  it('serves /api/health with database connectivity and strict security headers', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(res.headers.get('x-powered-by')).toBeNull();

    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.database.connected).toBe(true);
  });

  it('authenticates via scrypt password hash, resolves /api/auth/me, and revokes sessions durably on logout', async () => {
    // Bad password rejected
    const badRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin.http@example.test', password: 'WrongPassword123!' }),
    });
    expect(badRes.status).toBe(401);

    // Valid logins for admin, preparer, and client
    const login = async (email: string) => {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'SynthPass!2026#Secure' }),
      });
      expect(r.status).toBe(200);
      return r.json();
    };

    const adminLogin = await login('admin.http@example.test');
    const prepLogin = await login('prep.http@example.test');
    const clientLogin = await login('client.http@example.test');

    adminToken = adminLogin.token;
    preparerToken = prepLogin.token;
    clientToken = clientLogin.token;
    expect(adminToken).toMatch(/^tg_/);

    // /api/auth/me resolves active session
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(meRes.status).toBe(200);
    const meBody = await meRes.json();
    expect(meBody.user.role).toBe('admin');

    // Temporary session logout revokes token in PostgreSQL
    const tempLogin = await login('prep.http@example.test');
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tempLogin.token}` },
    });
    expect(logoutRes.status).toBe(200);

    const afterLogout = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${tempLogin.token}` },
    });
    expect(afterLogout.status).toBe(401);
  });

  it('enforces RBAC on AI Governance Control Center, Kill Switches, and master plan image', async () => {
    // Unauthenticated blocked (401)
    const unauth = await fetch(`${baseUrl}/api/ai-governance/kill-switches`);
    expect(unauth.status).toBe(401);

    // Client role blocked (403)
    const clientDenied = await fetch(`${baseUrl}/api/ai-governance/control-center/registry`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    expect(clientDenied.status).toBe(403);

    // Preparer blocked from activating kill switches (403)
    const prepKill = await fetch(`${baseUrl}/api/ai-governance/kill-switches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${preparerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scope: 'AGENT', agent_id: 'A18', reason: 'Unauthorized attempt by preparer' }),
    });
    expect(prepKill.status).toBe(403);

    // Admin validation: short reason rejected (400), unknown agent rejected (400)
    const shortReason = await fetch(`${baseUrl}/api/ai-governance/kill-switches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'AGENT', agent_id: 'A18', reason: 'short' }),
    });
    expect(shortReason.status).toBe(400);
    expect((await shortReason.json()).code).toBe('AI_KILL_SWITCH_REASON_INVALID');

    const badAgent = await fetch(`${baseUrl}/api/ai-governance/kill-switches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'AGENT', agent_id: 'A99', reason: 'Unknown agent kill switch test' }),
    });
    expect(badAgent.status).toBe(400);
    expect((await badAgent.json()).code).toBe('AI_KILL_SWITCH_UNKNOWN_AGENT');

    // Admin activates AGENT kill switch and idempotent replay returns already_active: true
    const activateRes = await fetch(`${baseUrl}/api/ai-governance/kill-switches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'AGENT',
        agent_id: 'A22',
        reason: 'Temporary SALT cap review freeze pending CPA verification',
      }),
    });
    expect(activateRes.status).toBe(201);
    const activateBody = await activateRes.json();
    expect(activateBody.enabled).toBe(true);
    expect(activateBody.already_active).toBe(false);

    const replayRes = await fetch(`${baseUrl}/api/ai-governance/kill-switches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'AGENT',
        agent_id: 'A22',
        reason: 'Temporary SALT cap review freeze pending CPA verification',
      }),
    });
    expect(replayRes.status).toBe(200);
    expect((await replayRes.json()).already_active).toBe(true);

    // Control center views report honest DB-backed state
    const registryRes = await fetch(`${baseUrl}/api/ai-governance/control-center/registry`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(registryRes.status).toBe(200);
    const registryBody = await registryRes.json();
    expect(registryBody.agents).toHaveLength(61);
    expect(registryBody.agents.find((a: any) => a.agent_id === 'A39').status).toBe('RESERVED_FAIL_CLOSED');
    expect(registryBody.agents.find((a: any) => a.agent_id === 'A22').stopped).toBe(true);

    const evalRes = await fetch(`${baseUrl}/api/ai-governance/control-center/evaluations`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(evalRes.status).toBe(200);
    const evalBody = await evalRes.json();
    expect(evalBody.framework).toBe('NOT_APPLIED');
    expect(evalBody.agents.filter((a: any) => a.activation_gate === 'PASSED')).toHaveLength(0);

    // Master plan image requires governance role and streams PNG
    const imgUnauth = await fetch(`${baseUrl}/api/ai-governance/control-center/master-plan-image`);
    expect(imgUnauth.status).toBe(401);

    const imgAdmin = await fetch(`${baseUrl}/api/ai-governance/control-center/master-plan-image`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(imgAdmin.status).toBe(200);
    expect(imgAdmin.headers.get('content-type')).toBe('image/png');
  });

  it('persists public consultation requests durably with idempotency, honeypot, consent, and 8 KB limit', async () => {
    const consentRes = await fetch(`${baseUrl}/api/public/consultation-requests/consent`);
    expect(consentRes.status).toBe(200);
    const consent = await consentRes.json();
    expect(consent.version).toBe('2026-01');

    // Honeypot rejected
    const botRes = await fetch(`${baseUrl}/api/public/consultation-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Bot User',
        email: 'bot@example.test',
        website: 'https://spam.invalid',
        consent: true,
        consentVersion: consent.version,
      }),
    });
    expect(botRes.status).toBe(400);

    // Oversized >8 KB payload rejected with 413
    const hugeRes = await fetch(`${baseUrl}/api/public/consultation-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Synthetic Prospect',
        email: 'prospect@example.test',
        consent: true,
        consentVersion: consent.version,
        message: 'A'.repeat(10000),
      }),
    });
    expect(hugeRes.status).toBe(413);

    // Valid durable submission + idempotent replay
    const idemKey = 'idem_synth_consult_001';
    const validPayload = {
      fullName: 'Synthetic Prospect',
      email: 'prospect@example.test',
      preferredContact: 'EMAIL',
      topic: 'S_CORP_TAX',
      modePreference: 'REMOTE',
      consent: true,
      consentVersion: consent.version,
    };

    const createRes = await fetch(`${baseUrl}/api/public/consultation-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
      body: JSON.stringify(validPayload),
    });
    expect(createRes.status).toBe(201);
    const created = await createRes.json();
    expect(created.received).toBe(true);
    expect(created.reference).toMatch(/^CR-/);

    const replayRes = await fetch(`${baseUrl}/api/public/consultation-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idemKey },
      body: JSON.stringify(validPayload),
    });
    expect(replayRes.status).toBe(200);
    const replayed = await replayRes.json();
    expect(replayed.reference).toBe(created.reference);
    expect(replayed.idempotent_replay).toBe(true);

    // Unauthenticated cannot read queue; authenticated staff can read persisted record
    const queueUnauth = await fetch(`${baseUrl}/api/consultation-requests`);
    expect(queueUnauth.status).toBe(401);

    const queueStaff = await fetch(`${baseUrl}/api/consultation-requests`, {
      headers: { Authorization: `Bearer ${preparerToken}` },
    });
    expect(queueStaff.status).toBe(200);
    const queueBody = await queueStaff.json();
    expect(queueBody.items).toHaveLength(1);
    expect(queueBody.items[0].reference).toBe(created.reference);
  });
});
