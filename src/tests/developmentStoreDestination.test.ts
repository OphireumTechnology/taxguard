import net from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTaxGuardDatabase } from '../server/db/database';
import { createPgAdapter } from '../server/db/postgres';

// The two development stores create their own tables and demo accounts. An address left in the environment, for example of a
// hosted database, must never receive them: not when a memory database was asked for, and not at all outside this computer.
// The "other database" here is a listener on this computer that only counts who knocks.
let knocks = 0, listener: net.Server, address = '';
const REMOTE = 'postgresql://synthetic:synthetic@db.example.test:5432/synthetic';
beforeEach(async () => {
  knocks = 0; listener = net.createServer(s => { knocks++; s.on('error', () => {}); s.destroy(); });
  await new Promise<void>(r => listener.listen(0, '127.0.0.1', r)); address = `postgresql://synthetic:synthetic@127.0.0.1:${(listener.address() as net.AddressInfo).port}/synthetic`;
});
afterEach(async () => { vi.unstubAllEnvs(); await new Promise(r => listener.close(r)); });

describe('where the development stores write', () => {
  it.each(['DATABASE_URL', 'SUPABASE_DATABASE_URL'])('a memory database stays in memory although %s is set', async name => {
    vi.stubEnv(name, address);
    const a = await createPgAdapter({ pgliteDir: 'memory://' }); expect((await a.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }]); expect(a.engine).toBe('pglite'); await a.close();
    const b = await createTaxGuardDatabase({ inMemory: true }); expect(b.driver).toBe('pglite'); await b.close(); expect(knocks).toBe(0);
  }, 60_000);
  it.each([['DATABASE_URL', REMOTE], ['DATABASE_URL', '?host=db.example.test'], ['DATABASE_URL', 'not a url']])('refuses %s of another computer', async (name, url) => {
    vi.stubEnv('SUPABASE_DATABASE_URL', ''); vi.stubEnv(name, url.startsWith('?') ? 'postgresql://synthetic:synthetic@127.0.0.1:1/synthetic' + url : url);
    await expect(createPgAdapter()).rejects.toMatchObject({ code: 'DEVELOPMENT_DATABASE_REFUSED' }); await expect(createTaxGuardDatabase()).rejects.toMatchObject({ code: 'DEVELOPMENT_DATABASE_REFUSED' });
  });
  it('refuses the second name of the address and an address given directly, too, and never shows it', async () => {
    vi.stubEnv('DATABASE_URL', undefined as never); vi.stubEnv('SUPABASE_DATABASE_URL', REMOTE);
    for (const make of [() => createTaxGuardDatabase(), () => createPgAdapter({ databaseUrl: REMOTE }), () => createTaxGuardDatabase({ databaseUrl: REMOTE })]) {
      const error: any = await make().then(() => null, e => e); expect(error?.code).toBe('DEVELOPMENT_DATABASE_REFUSED'); expect(String(error?.message)).not.toContain('example.test');
    }
  });
});
