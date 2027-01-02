import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createWorkforcePool, PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { PgGovernanceDatabase } from '../server/ai/governance/SqlGovernanceStore';

// A database that is reachable but does not answer must not hold the requests of the agents forever, and a lost idle
// connection must not stop the server. Synthetic loopback servers only.
const open: Array<{ end(): unknown }> = [], servers: net.Server[] = [], sockets: net.Socket[] = [];
afterEach(async () => { for (const s of sockets.splice(0)) s.destroy(); await Promise.all(open.splice(0).map(p => p.end())); await Promise.all(servers.splice(0).map(s => new Promise(done => s.close(done)))); });
async function silentDatabase(greet: boolean) {
  const server = net.createServer(socket => {
    sockets.push(socket); socket.on('error', () => {});
    // AuthenticationOk and ReadyForQuery, then silence.
    if (greet) socket.once('data', () => socket.write(Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 0, 0x5a, 0, 0, 0, 5, 0x49])));
  });
  servers.push(server); await new Promise<void>(done => server.listen(0, '127.0.0.1', () => done()));
  return `postgresql://synthetic:synthetic@127.0.0.1:${(server.address() as net.AddressInfo).port}/synthetic`;
}
const timed = async (work: Promise<unknown>) => { const start = Date.now(); const outcome = await Promise.race([work.then(() => 'answered', () => 'refused'), new Promise(done => setTimeout(() => done('still waiting'), 5000))]); return { outcome, ms: Date.now() - start }; };
const LIMITS = { DB_CONNECTION_TIMEOUT_MS: '300', DB_QUERY_TIMEOUT_MS: '300' };

describe('database of the agents', () => {
  it.each([['before', false], ['after', true]])('gives up when the database falls silent %s the sign-in', async (_when, greet) => {
    const pool = createWorkforcePool({ DATABASE_URL: await silentDatabase(greet), ...LIMITS }); open.push(pool);
    const env = new PgWorkforceEnvironment(new PgGovernanceDatabase(pool), async () => ({ uid: 'synthetic', tenant_id: 'synthetic' }));
    const { outcome, ms } = await timed(env.verifyActor('synthetic')); expect(outcome).toBe('refused'); expect(ms).toBeLessThan(3000);
    expect(pool.idleCount).toBe(0); // the connection that did not answer is not used again
  });
  it('survives the loss of an idle connection', () => { const pool = createWorkforcePool({ DATABASE_URL: 'postgresql://synthetic:synthetic@127.0.0.1:1/synthetic' }); open.push(pool); expect(() => pool.emit('error', new Error('synthetic loss'), undefined as never)).not.toThrow(); });
  it('uses an encrypted and verified connection in production and for every other computer', () => {
    const ssl = (env: Record<string, string>) => { const pool = createWorkforcePool(env); open.push(pool); return (pool as any).options.ssl; };
    expect(ssl({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://synthetic:synthetic@127.0.0.1:1/synthetic' })).toMatchObject({ rejectUnauthorized: true });
    expect(ssl({ DATABASE_URL: 'postgresql://synthetic:synthetic@db.example.test:5432/synthetic' })).toMatchObject({ rejectUnauthorized: true });
    expect(ssl({ DATABASE_URL: 'postgresql://synthetic@localhost/synthetic' })).toBe(false);
  });
  it('outside production, falls back to the local database of the governance settings and never to another computer', () => {
    const governance = 'postgresql://synthetic:synthetic@127.0.0.1:1/governance', pool = createWorkforcePool({ TAXGUARD_AI_GOVERNANCE_LOCAL_DATABASE_URL: governance }); open.push(pool);
    expect((pool as any).options).toMatchObject({ connectionString: governance, ssl: false });
    for (const env of [{ NODE_ENV: 'production', TAXGUARD_AI_GOVERNANCE_LOCAL_DATABASE_URL: governance }, { TAXGUARD_AI_GOVERNANCE_LOCAL_DATABASE_URL: 'postgresql://synthetic:synthetic@db.example.test/synthetic' }])
      expect(() => createWorkforcePool(env)).toThrow(expect.objectContaining({ code: 'WORKFORCE_DATABASE_UNAVAILABLE' }));
  });
  it.each([{}, { DATABASE_URL: '' }, { DATABASE_URL: 'not a url' }, { NODE_ENV: 'production', DATABASE_URL: 'postgresql://synthetic:synthetic@db.example.test/synthetic?sslmode=disable' }])('answers "unavailable" for unusable settings', env => {
    expect(() => createWorkforcePool(env as Record<string, string>)).toThrow(expect.objectContaining({ code: 'WORKFORCE_DATABASE_UNAVAILABLE', status: 503 }));
  });
});
