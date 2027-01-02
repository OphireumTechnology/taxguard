import { afterEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import pg from 'pg';
import { createGovernancePool, governanceDatabaseTarget } from '../server/ai/governance/productionGovernance';
import { createWorkforcePool } from '../server/ai/workforce/productionWorkforceEnvironment';
import { postgresPoolConfig } from '../server/taxguard/postgresPool';

// The driver lets the address override the settings beside it. So what counts is what the driver makes of both together.
// Synthetic addresses only; nothing connects.
const URL_ = 'postgresql://synthetic:synthetic@db.example.test:5432/synthetic', LOCAL = 'postgresql://synthetic:synthetic@127.0.0.1:1/synthetic';
const pools: Pool[] = []; afterEach(async () => { await Promise.all(pools.splice(0).map(p => p.end())); });
const effective = (config: object) => { const c = new pg.Client(config as pg.ClientConfig) as any; return { host: c.host, ssl: c.connectionParameters.ssl }; };
const kinds: Array<[string, (url: string) => object]> = [
  ['durable store', url => postgresPoolConfig({ NODE_ENV: 'production', DATABASE_URL: url, DB_CA_CERT: 'synthetic-ca' })],
  ['agents', url => { const p = createWorkforcePool({ NODE_ENV: 'production', DATABASE_URL: url, DB_CA_CERT: 'synthetic-ca' }); pools.push(p); return (p as any).options; }],
  ['emergency stop and approvals', url => { const p = createGovernancePool({ NODE_ENV: 'production', DATABASE_URL: url, DB_CA_CERT: 'synthetic-ca' }); pools.push(p); return (p as any).options; }],
];
describe.each(kinds)('database connection: %s', (_name, config) => {
  it.each(['', '?sslmode=require', '?sslmode=verify-full'])('is encrypted and verified with the own certificate authority for "%s"', query => {
    expect(effective(config(URL_ + query))).toEqual({ host: 'db.example.test', ssl: { rejectUnauthorized: true, ca: 'synthetic-ca' } });
  });
  it.each(['?sslmode=disable', '?sslmode=no-verify', '?sslmode=prefer', '?sslmode=require&sslmode=disable', '?sslmode=require&host=other.example.test', '?host=other.example.test', '?ssl=0', '?uselibpqcompat=true&sslmode=require', '#x'])('refuses %s', query => {
    expect(() => config(URL_ + query)).toThrow();
  });
});
describe('local database of the agents and their governance', () => {
  it('never leads to another computer through the query of its address', () => {
    for (const query of ['?host=other.example.test', '?sslmode=no-verify']) {
      expect(governanceDatabaseTarget({ TAXGUARD_AI_GOVERNANCE_LOCAL_DATABASE_URL: LOCAL + query })).toBeNull();
      expect(() => createWorkforcePool({ DATABASE_URL: LOCAL + query })).toThrow();
    }
    const pool = createGovernancePool({ TAXGUARD_AI_GOVERNANCE_LOCAL_DATABASE_URL: LOCAL }); pools.push(pool); expect(effective((pool as any).options)).toEqual({ host: '127.0.0.1', ssl: false });
  });
  it('gives up when the database of the emergency stop does not answer', () => {
    const pool = createGovernancePool({ NODE_ENV: 'production', DATABASE_URL: URL_ }); pools.push(pool); expect((pool as any).options).toMatchObject({ query_timeout: 15000, statement_timeout: 10000, connectionTimeoutMillis: 5000 });
  });
  it.each([{}, { NODE_ENV: 'production' }, { NODE_ENV: 'production', DATABASE_URL: 'not a url' }])('answers "unavailable" without showing the setting', env => {
    expect(() => createGovernancePool(env as Record<string, string>)).toThrow(expect.objectContaining({ code: 'AI_GOVERNANCE_UNAVAILABLE', status: 503 }));
  });
});
