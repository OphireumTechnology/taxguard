import express from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyReadiness, verifySchemaReadiness, type ReadinessRpcClient, type SchemaRequirement } from '../server/schemaReadiness';
import { ROUTE_CUTOVER_CATALOG, databaseRouteVerifier, mountCutoverRoutes, planCutover, routeSchemaRequirement } from '../server/routeCutover';
import {
  PRACTICE_STORE_REQUIREMENT, activateProductionPracticeStore, practiceStoreActivation, practiceStoreConfigured,
  resetPracticeStoreActivationForTesting,
} from '../server/taxguard/practice/practiceStoreConfig';

async function get(app: express.Express, path: string): Promise<{ status: number; body: unknown }> {
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
    const text = await res.text();
    let body: unknown = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body };
  } finally { await new Promise(resolve => server.close(resolve)); }
}

// Master Development 17.5, Phases 03 and 04: the production cutover gate and practice store are opened only by a
// database-backed, read-only schema verification, never by configuration alone.
const REQ: SchemaRequirement = { functions: ['taxguard_a', 'taxguard_b'], tables: ['taxguard_t'], migrations: ['20261012250000'] };
const fn = (over: object = {}) => ({ exists: true, serviceRoleExecute: true, clientExecute: false, ...over });
const table = (over: object = {}) => ({ exists: true, rowLevelSecurity: true, clientAccess: false, ...over });
const verifiedAnswer = () => ({ functions: { taxguard_a: fn(), taxguard_b: fn() }, tables: { taxguard_t: table() }, migrations: { '20261012250000': true }, history: true });
const client = (answer: unknown): ReadinessRpcClient & { rpc: ReturnType<typeof vi.fn> } => ({ rpc: vi.fn(async () => answer as any) });

describe('schema readiness classification', () => {
  it('verifies a complete, safely granted, recorded schema', () => {
    expect(classifyReadiness(REQ, verifiedAnswer())).toEqual({ state: 'VERIFIED' });
  });

  it.each([
    ['a missing function', (a: any) => { a.functions.taxguard_b.exists = false; }, { state: 'SCHEMA_INCOMPLETE', missing: ['taxguard_b'] }],
    ['a missing table', (a: any) => { a.tables.taxguard_t = { exists: false }; }, { state: 'SCHEMA_INCOMPLETE', missing: ['taxguard_t'] }],
    ['a function the service role cannot run', (a: any) => { a.functions.taxguard_a.serviceRoleExecute = false; }, { state: 'PERMISSION_DENIED', missing: ['taxguard_a'] }],
    ['a function a client role can run', (a: any) => { a.functions.taxguard_a.clientExecute = true; }, { state: 'UNSAFE_PRIVILEGES', missing: ['taxguard_a'] }],
    ['a table without row-level security', (a: any) => { a.tables.taxguard_t.rowLevelSecurity = false; }, { state: 'UNSAFE_PRIVILEGES', missing: ['taxguard_t'] }],
    ['a table a client role can reach', (a: any) => { a.tables.taxguard_t.clientAccess = true; }, { state: 'UNSAFE_PRIVILEGES', missing: ['taxguard_t'] }],
    ['an unrecorded migration', (a: any) => { a.migrations['20261012250000'] = false; }, { state: 'MISSING_MIGRATION', missing: ['20261012250000'] }],
    ['no migration history', (a: any) => { a.history = false; a.migrations = {}; }, { state: 'MISSING_MIGRATION', missing: ['20261012250000'] }],
    ['an empty answer', (a: any) => { for (const k of Object.keys(a)) delete a[k]; }, { state: 'SCHEMA_INCOMPLETE', missing: ['taxguard_a', 'taxguard_b', 'taxguard_t'] }],
  ])('refuses %s', (_case, mutate, expected) => {
    const answer = verifiedAnswer();
    mutate(answer);
    expect(classifyReadiness(REQ, answer)).toEqual(expected);
  });
});

describe('schema readiness verification', () => {
  it('asks the read-only probe for exactly the required objects', async () => {
    const c = client({ data: verifiedAnswer(), error: null });
    await expect(verifySchemaReadiness(c, REQ)).resolves.toEqual({ state: 'VERIFIED' });
    expect(c.rpc).toHaveBeenCalledWith('taxguard_schema_readiness', { p_functions: ['taxguard_a', 'taxguard_b'], p_tables: ['taxguard_t'], p_migrations: ['20261012250000'] });
  });

  it.each([
    ['no database client', null, 'MISSING_CONFIGURATION'],
    ['the probe is not installed (PostgREST)', client({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }), 'SCHEMA_PROBE_NOT_INSTALLED'],
    ['the probe is not installed (PostgreSQL)', client({ data: null, error: { code: '42883' } }), 'SCHEMA_PROBE_NOT_INSTALLED'],
    ['the service role may not run the probe', client({ data: null, error: { code: '42501' } }), 'PERMISSION_DENIED'],
    ['an unexpected database error', client({ data: null, error: { code: '08006', message: 'connection failure' } }), 'DATABASE_UNAVAILABLE'],
    ['a malformed answer', client({ data: 'yes', error: null }), 'DATABASE_UNAVAILABLE'],
    ['a client that throws', { rpc: () => { throw new Error('fetch failed'); } }, 'DATABASE_UNAVAILABLE'],
  ])('classifies %s', async (_case, c, state) => {
    const result = await verifySchemaReadiness(c as ReadinessRpcClient | null, REQ);
    expect(result.state).toBe(state);
    expect(JSON.stringify(result)).not.toMatch(/connection failure|Could not find|fetch failed/);
  });

  it('times out a database that does not answer', async () => {
    const hanging: ReadinessRpcClient = { rpc: () => new Promise(() => {}) };
    await expect(verifySchemaReadiness(hanging, REQ, { timeoutMs: 100 })).resolves.toEqual({ state: 'DATABASE_UNAVAILABLE' });
  });

  it('refuses a malformed requirement before contacting the database', async () => {
    const c = client({ data: verifiedAnswer(), error: null });
    await expect(verifySchemaReadiness(c, { functions: ['x; drop table y'] })).rejects.toThrow('SCHEMA_REQUIREMENT_INVALID');
    await expect(verifySchemaReadiness(c, { functions: [], migrations: ['2026'] })).rejects.toThrow('SCHEMA_REQUIREMENT_INVALID');
    expect(c.rpc).not.toHaveBeenCalled();
  });
});

describe('route cutover gate with the database verifier', () => {
  const approvedFor = (key: string) => ROUTE_CUTOVER_CATALOG.find(r => r.key === key)!.proposals;
  const factories = { jobs: () => express.Router().get('/', (_req, res) => { res.json({ reached: true }); }) };

  it('never reaches a router when no proposal is owner-approved, and says why', async () => {
    const app = express();
    const plan = planCutover('jobs');
    const gate = mountCutoverRoutes(app, plan, factories, databaseRouteVerifier(client({ data: verifiedAnswer(), error: null })));
    expect(gate.status().find(s => s.key === 'jobs')).toMatchObject({ state: 'NOT_CUT_OVER', reason: 'OWNER_APPROVAL_MISSING' });
    expect((await get(app, '/api/jobs')).status).toBe(404);
  });

  it('keeps an approved route at 503 with the readiness state until the schema is verified', async () => {
    const app = express();
    const plan = planCutover('jobs', approvedFor('jobs'));
    const gate = mountCutoverRoutes(app, plan, factories, databaseRouteVerifier(client({ data: null, error: { code: 'PGRST202' } })));
    expect(await get(app, '/api/jobs')).toEqual({ status: 503, body: { code: 'ROUTE_CUTOVER_SCHEMA_UNVERIFIED' } });
    expect(gate.status().find(s => s.key === 'jobs')).toMatchObject({ state: 'SCHEMA_UNVERIFIED', reason: 'SCHEMA_PROBE_NOT_INSTALLED' });
  });

  it('passes an approved route through only after the database verifies its functions and migrations', async () => {
    const route = ROUTE_CUTOVER_CATALOG.find(r => r.key === 'jobs')!;
    const req = routeSchemaRequirement(route);
    const answer = { functions: Object.fromEntries(req.functions.map(f => [f, fn()])), tables: {},
      migrations: Object.fromEntries(req.migrations!.map(v => [v, true])), history: true };
    const c = client({ data: answer, error: null });
    const app = express();
    const gate = mountCutoverRoutes(app, planCutover('jobs', approvedFor('jobs')), factories, databaseRouteVerifier(c));
    expect(await get(app, '/api/jobs')).toEqual({ status: 200, body: { reached: true } });
    expect(gate.status().find(s => s.key === 'jobs')).toMatchObject({ state: 'VERIFIED' });
    expect(c.rpc).toHaveBeenCalledTimes(1);
  });

  it('treats a missing verifier as missing configuration', async () => {
    const app = express();
    const gate = mountCutoverRoutes(app, planCutover('jobs', approvedFor('jobs')), factories, null);
    expect((await get(app, '/api/jobs')).status).toBe(503);
    expect(gate.status().find(s => s.key === 'jobs')).toMatchObject({ reason: 'MISSING_CONFIGURATION' });
  });
});

describe('production practice store activation', () => {
  const LIVE = 'yialkjanoxqrlcsbykzc';
  const verified = vi.fn(async () => ({ state: 'VERIFIED' as const }));
  beforeEach(() => {
    resetPracticeStoreActivationForTesting();
    verified.mockClear();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SUPABASE_URL', `https://${LIVE}.supabase.co`);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'synthetic-service-role-key-for-tests');
    vi.stubEnv('TAXGUARD_PRACTICE_STORE', 'durable');
    vi.stubEnv('TAXGUARD_PRODUCTION_PRACTICE_STORE', 'owner-activated');
    vi.stubEnv('TAXGUARD_PRODUCTION_PROJECT_REF', LIVE);
  });
  afterEach(() => { vi.unstubAllEnvs(); resetPracticeStoreActivationForTesting(); });

  it('stays closed before verification, even with every switch set', () => {
    expect(practiceStoreConfigured()).toBe(false);
    expect(practiceStoreActivation()).toEqual({ state: 'NOT_REQUESTED' });
  });

  it('opens only after the database verifies the practice requirement', async () => {
    await expect(activateProductionPracticeStore(verified)).resolves.toEqual({ state: 'VERIFIED' });
    expect(verified).toHaveBeenCalledWith(PRACTICE_STORE_REQUIREMENT);
    expect(practiceStoreConfigured()).toBe(true);
  });

  it('allows only the independently confirmed staging destination for staging verification', async () => {
    const STAGE = 'abcdefghijklmnopqrst';
    vi.stubEnv('TAXGUARD_DEPLOYMENT_ENVIRONMENT', 'staging');
    vi.stubEnv('TAXGUARD_STAGING_PROJECT_REF', STAGE);
    await expect(activateProductionPracticeStore(verified)).resolves.toEqual({ state: 'DESTINATION_UNCONFIRMED' });
    expect(verified).not.toHaveBeenCalled();
    vi.stubEnv('SUPABASE_URL', `https://${STAGE}.supabase.co`);
    await expect(activateProductionPracticeStore(verified)).resolves.toEqual({ state: 'VERIFIED' });
    expect(verified).toHaveBeenCalledWith(PRACTICE_STORE_REQUIREMENT);
    expect(practiceStoreConfigured()).toBe(true);
  });

  it('requires the explicit owner activation', async () => {
    vi.stubEnv('TAXGUARD_PRODUCTION_PRACTICE_STORE', 'true');
    await expect(activateProductionPracticeStore(verified)).resolves.toEqual({ state: 'NOT_REQUESTED' });
    expect(verified).not.toHaveBeenCalled();
    expect(practiceStoreConfigured()).toBe(false);
  });

  it.each([
    ['an undeclared project', () => vi.stubEnv('TAXGUARD_PRODUCTION_PROJECT_REF', '')],
    ['a different project from the declared one', () => vi.stubEnv('TAXGUARD_PRODUCTION_PROJECT_REF', 'cvrlhixxczerytiocxid')],
    ['a malformed database URL', () => vi.stubEnv('SUPABASE_URL', 'not a url')],
  ])('refuses %s without contacting the database', async (_case, change) => {
    change();
    await expect(activateProductionPracticeStore(verified)).resolves.toEqual({ state: 'DESTINATION_UNCONFIRMED' });
    expect(verified).not.toHaveBeenCalled();
    expect(practiceStoreConfigured()).toBe(false);
  });

  it.each(['SCHEMA_PROBE_NOT_INSTALLED', 'MISSING_MIGRATION', 'PERMISSION_DENIED', 'DATABASE_UNAVAILABLE'] as const)('stays closed when verification reports %s', async state => {
    await activateProductionPracticeStore(async () => ({ state, missing: ['taxguard_practice_search'] }));
    expect(practiceStoreActivation()).toEqual({ state, missing: ['taxguard_practice_search'] });
    expect(practiceStoreConfigured()).toBe(false);
  });

  it('stays closed when verification throws', async () => {
    await activateProductionPracticeStore(async () => { throw new Error('boom'); });
    expect(practiceStoreActivation()).toEqual({ state: 'DATABASE_UNAVAILABLE' });
    expect(practiceStoreConfigured()).toBe(false);
  });
});
