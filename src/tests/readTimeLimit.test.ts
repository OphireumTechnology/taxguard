import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANGE_LIMIT_MS, ChangeOutcomeUnknownError, READ_LIMIT_MS, ReadTimeLimitError, withReadTimeLimit } from '../utils/readTimeLimit';

/** Never answers; ends only when the browser is told to stop, as a real request does. */
const silent = () => vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
  if (init?.signal?.aborted) reject(init.signal.reason); else init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
}));
const settled = (p: Promise<unknown>) => { let state = 'waiting'; p.then(() => { state = 'answered'; }, () => { state = 'failed'; }); return () => state; };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('time limit of requests in the browser', () => {
  it('ends a read that nobody answers, with a named error and not as a cancelled one', async () => {
    const asked = withReadTimeLimit(silent())('/api/audit-center/events?limit=50'), state = settled(asked);
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS - 1); expect(state()).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1);
    await expect(asked).rejects.toBeInstanceOf(ReadTimeLimitError);
    await expect(asked).rejects.toMatchObject({ code: 'REQUEST_TIMED_OUT', name: 'ReadTimeLimitError' });
  });
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('ends a %s only when the server is certainly done, sends it once and says that the outcome is unknown', async method => {
    const send = silent(), asked = withReadTimeLimit(send)('/api/billing/x', { method, body: '{}' }), state = settled(asked);
    await vi.advanceTimersByTimeAsync(CHANGE_LIMIT_MS - 1); expect(state()).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1);
    await expect(asked).rejects.toBeInstanceOf(ChangeOutcomeUnknownError);
    await expect(asked).rejects.toMatchObject({ code: 'REQUEST_OUTCOME_UNKNOWN', message: expect.stringContaining('Refresh to see whether it was saved') });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('waits longer for a change than the server waits for anything', () => { expect(CHANGE_LIMIT_MS).toBeGreaterThan(120_000); });
  it('has no limit for a file that is being sent or for an AI answer', async () => {
    const file = settled(withReadTimeLimit(silent())('/api/vault/x', { method: 'POST', body: new Blob(['x']) }));
    const ai = settled(withReadTimeLimit(silent())('/api/ai-workforce/x', { method: 'POST', body: '{}' }));
    await vi.advanceTimersByTimeAsync(CHANGE_LIMIT_MS * 2); expect([file(), ai()]).toEqual(['waiting', 'waiting']);
  });
  it('reads the method of a Request too, and leaves other addresses alone', async () => {
    const post = settled(withReadTimeLimit(silent())(new Request('https://app.example.test/api/x', { method: 'POST' })));
    const other = settled(withReadTimeLimit(silent())('https://files.example.test/file.pdf?next=/api/x'));
    const get = settled(withReadTimeLimit(silent())(new Request('https://app.example.test/api/x')));
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
    expect([post(), other(), get()]).toEqual(['waiting', 'waiting', 'failed']);
  });
  it('still lets the screen cancel, before and during the request, with its own reason', async () => {
    const reason = new DOMException('left the screen', 'AbortError'), c = new AbortController();
    const asked = withReadTimeLimit(silent())('/api/x', { signal: c.signal }); const check = expect(asked).rejects.toBe(reason);
    c.abort(reason); await check;
    await expect(withReadTimeLimit(silent())('/api/x', { signal: c.signal })).rejects.toBe(reason);
  });
  it('limits a JSON answer that stops half way, but not a file that is still arriving', async () => {
    const send = (type: string) => withReadTimeLimit(async (_i, init) => new Response(new ReadableStream({ start(c) {
      c.enqueue(new TextEncoder().encode('{"items":')); init!.signal!.addEventListener('abort', () => c.error(init!.signal!.reason)); } }), { headers: { 'content-type': type } }))('/api/x');
    const json = send('application/json; charset=utf-8'), state = settled(json), file = await send('application/pdf'), body = settled(file.arrayBuffer());
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
    expect([state(), body()]).toEqual(['failed', 'waiting']); await expect(json).rejects.toBeInstanceOf(ReadTimeLimitError);
  });
  it('makes an answer that breaks off an error, never an empty answer', async () => {
    const cut = new TypeError('network error');
    const send: typeof fetch = async () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"ite')); c.error(cut); } }), { headers: { 'content-type': 'application/json' } });
    await expect(withReadTimeLimit(send)('/api/x')).rejects.toBe(cut);
    await expect(withReadTimeLimit(send)('/api/x', { method: 'POST', body: '{}' })).rejects.toBe(cut);
    const whole = await withReadTimeLimit(async () => new Response('{"a":1}', { headers: { 'content-type': 'application/json' } }))('/api/x');
    expect(await whole.json()).toEqual({ a: 1 }); expect(vi.getTimerCount()).toBe(0);
  });
  it('passes an answer and an ordinary failure on unchanged', async () => {
    const answer = new Response('ok'), failure = new TypeError('Failed to fetch');
    expect(await withReadTimeLimit(async () => answer)('/api/x')).toBe(answer);
    await expect(withReadTimeLimit(async () => { throw failure; })('/api/x')).rejects.toBe(failure);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('is in place before the first screen starts', () => {
    const main = readFileSync('src/main.tsx', 'utf8');
    expect(main.indexOf('withReadTimeLimit(window.fetch')).toBeGreaterThan(0);
    expect(main.indexOf('withReadTimeLimit(window.fetch')).toBeLessThan(main.indexOf('createRoot(rootElem'));
  });
});
