// @vitest-environment node
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTimeLimit } from '../server/databaseCallTimeout';
import { repeatDuplicateKeyOnce } from '../server/databaseCallRepeat';

// A real loopback service that accepts `hang` calls and never answers them.
let server: Server, origin = ''; const seen: string[] = [];
beforeAll(async () => {
  server = createServer((req, res) => { seen.push(req.url!); if (!req.url!.includes('hang')) { res.setHeader('content-type', 'application/json'); setTimeout(() => res.end('{"ok":true}'), req.url!.includes('slow') ? 250 : 0); } });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve)); origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
const client = () => createClient(origin, 'synthetic-key', { global: { fetch: repeatDuplicateKeyOnce(withTimeLimit(undefined, 100, 2_000)) }, auth: { persistSession: false } });

describe('time limit of database service calls', () => {
  it('gives up on a call that is never answered, reports an error and does not repeat it', async () => {
    const started = Date.now(), answer = await client().rpc('taxguard_hang');
    expect(answer.data).toBeNull(); expect(answer.error).toBeTruthy(); expect(Date.now() - started).toBeLessThan(1_500);
    expect(seen.filter(url => url.includes('taxguard_hang'))).toHaveLength(1);
  });
  it('passes answers through, and leaves files more time', async () => {
    expect((await client().rpc('taxguard_quick')).data).toEqual({ ok: true });
    expect((await client().storage.from('vault').upload('slow.pdf', new Uint8Array([1]))).error).toBeNull();
  });
  it('still stops when the caller stops', async () => {
    const stop = new AbortController(); setTimeout(() => stop.abort(), 20);
    await expect(withTimeLimit(undefined, 5_000)(origin + '/hang', { signal: stop.signal })).rejects.toThrow(/abort/i);
  });
});
