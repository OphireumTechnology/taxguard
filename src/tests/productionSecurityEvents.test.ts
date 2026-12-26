import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { capabilityFixture } from './aiCapabilities.fixture';
import { applyProposals, pgliteRpc } from './helpers/pgliteRpc';
import { db } from '../server/db';
import { createProductionApp } from '../server/productionApp';
import { createProductionSecurityEvents, SECURITY_EVENT_REQUIREMENT } from '../server/productionSecurityEvents';

// Refused requests reach the database outbox in production only when the owner configured it. Synthetic data only.
const REF = 'syntheticprojectrefs';
let fixture: Awaited<ReturnType<typeof capabilityFixture>>;
let active: ReturnType<typeof createProductionSecurityEvents> | undefined;
const verified = vi.fn(async () => ({ state: 'VERIFIED' as const }));
const start = (verify: any = verified) => active = createProductionSecurityEvents({ client: () => pgliteRpc(() => fixture.pg) as any, verify, dispatchMs: 25 });
const stored = async () => (await fixture.pg.query<any>(`SELECT metadata FROM taxguard_audit_log WHERE tenant_id = 'tenantA' AND metadata->>'category' = 'SECURITY'`)).rows;

beforeAll(async () => { fixture = await capabilityFixture(); await applyProposals(fixture.pg, /^202610144[16]0000_|^20261015000000_/); }, 60_000);
afterAll(async () => { await fixture?.pg.close(); });
beforeEach(() => {
  verified.mockClear();
  for (const [k, v] of Object.entries({ NODE_ENV: 'production', SUPABASE_URL: `https://${REF}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-role-key-for-tests',
    TAXGUARD_PRODUCTION_PROJECT_REF: REF, TAXGUARD_SECURITY_EVENTS: 'durable', TAXGUARD_TENANT_ID: 'tenantA' })) vi.stubEnv(k, v);
});
afterEach(() => { active?.stop(); active = undefined; vi.unstubAllEnvs(); });

describe('durable security events in production', () => {
  it('stores refusals from requests and from the security log, without their content', async () => {
    const events = start(); await events.ready;
    expect(verified).toHaveBeenCalledWith(SECURITY_EVENT_REQUIREMENT);
    const app = express(); app.use(events.middleware);
    app.get('/refused', (_req, res) => res.status(403).json({ code: 'NO' })); app.get('/fine', (_req, res) => res.json({}));
    const server = app.listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect((await fetch(origin + '/refused?ssn=synthetic-secret')).status).toBe(403);
      expect((await fetch(origin + '/fine')).status).toBe(200);
      db.logSecurityEvent({ eventType: 'BRUTE_FORCE_LOCKOUT_TRIGGERED', severity: 'critical', details: 'synthetic-secret' } as any);
      await vi.waitFor(async () => expect(await stored()).toHaveLength(2), { timeout: 5_000 });
    } finally { server.close(); }
    expect(JSON.stringify(await stored())).not.toContain('synthetic-secret');
    expect(events.status()).toMatchObject({ state: 'VERIFIED', producer: { failed: 0, dropped: 0, acknowledged: 2 } });
    events.stop();
    expect(db.securityEventSink).toBeUndefined();
  });
  it.each([
    ['not asked for', { TAXGUARD_SECURITY_EVENTS: '' }, 'NOT_REQUESTED'], ['outside production', { NODE_ENV: 'test' }, 'NOT_REQUESTED'],
    ['pointed at another project', { TAXGUARD_PRODUCTION_PROJECT_REF: 'anotherprojectrefxyz' }, 'DESTINATION_UNCONFIRMED'], ['without a practice', { TAXGUARD_TENANT_ID: '' }, 'TENANT_REQUIRED'],
  ])('stays off when %s, without contacting the database', async (_name, env, state) => {
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const events = start(); await events.ready;
    expect(events.status()).toEqual({ state });
    expect(verified).not.toHaveBeenCalled();
    expect(db.securityEventSink).toBeUndefined();
  });
  it.each([[async () => ({ state: 'MISSING_MIGRATION' as const, missing: ['20261015000000'] }), 'MISSING_MIGRATION'], [async () => { throw new Error('private'); }, 'DATABASE_UNAVAILABLE']])(
    'stays off and says why when the database is not ready', async (verify, state) => {
      const events = start(verify); await events.ready;
      expect(events.status()).toMatchObject({ state }); expect(db.securityEventSink).toBeUndefined();
    });
  it('is part of the production app and its state is for administrators only', async () => {
    vi.stubEnv('TAXGUARD_SECURITY_EVENTS', '');
    const server = createProductionApp().listen(0, '127.0.0.1'); await new Promise(r => server.once('listening', r));
    try { expect((await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/operational-metrics`)).status).toBe(401); } finally { server.close(); }
  });
});
