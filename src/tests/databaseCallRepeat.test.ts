import { createClient } from '@supabase/supabase-js';
import { describe, expect, it, vi } from 'vitest';
import { repeatDuplicateKeyOnce } from '../server/databaseCallRepeat';

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const duplicate = () => answer(409, { code: '23505', message: 'duplicate key value violates unique constraint "synthetic"' });
const client = (...answers: Array<() => Response>) => {
  const send = vi.fn(async (_input: unknown, _init?: unknown) => (answers.shift() ?? (() => { throw new Error('unexpected call'); }))());
  return { send, db: createClient('https://synthetic.invalid', 'synthetic-key', { global: { fetch: repeatDuplicateKeyOnce(send as unknown as typeof fetch) }, auth: { persistSession: false, autoRefreshToken: false } }) };
};

describe('one repeat after a duplicate key', () => {
  it('sends the same function call once more and returns that answer', async () => {
    const { send, db } = client(duplicate, () => answer(200, { created: false }));
    expect(await db.rpc('taxguard_synthetic', { p_key: 'k' })).toMatchObject({ data: { created: false }, error: null });
    expect(send).toHaveBeenCalledTimes(2);
    expect((send.mock.calls[1][1] as RequestInit).body).toBe((send.mock.calls[0][1] as RequestInit).body);
  });
  it('gives up after one repeat', async () => {
    const { send, db } = client(duplicate, duplicate);
    expect((await db.rpc('taxguard_synthetic', {})).error?.code).toBe('23505');
    expect(send).toHaveBeenCalledTimes(2);
  });
  it('never repeats a named refusal, another failure or a table write', async () => {
    for (const other of [() => answer(400, { code: 'P0001', message: 'NO' }), () => answer(409, { code: '23503' }), () => answer(500, { code: '23505' }), () => new Response('not json', { status: 409 })]) {
      const { send, db } = client(other);
      expect((await db.rpc('taxguard_synthetic', {})).error).toBeTruthy();
      expect(send).toHaveBeenCalledTimes(1);
    }
    const { send, db } = client(duplicate);
    expect((await db.from('synthetic').insert({ a: 1 })).error?.code).toBe('23505');
    expect(send).toHaveBeenCalledTimes(1);
  });
});
