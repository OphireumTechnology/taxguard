import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { READ_LIMIT_MS, ReadTimeLimitError, withReadTimeLimit } from '../utils/readTimeLimit';

/** Never answers; ends only when the browser is told to stop, as a real request does. */
const silent = () => vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
  if (init?.signal?.aborted) reject(init.signal.reason); else init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
}));
const settled = (p: Promise<unknown>) => { let state = 'waiting'; p.then(() => { state = 'answered'; }, () => { state = 'failed'; }); return () => state; };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('time limit of reads in the browser', () => {
  it('ends a read that nobody answers, with a named error and not as a cancelled one', async () => {
    const asked = withReadTimeLimit(silent())('/api/audit-center/events?limit=50'), state = settled(asked);
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS - 1); expect(state()).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1);
    await expect(asked).rejects.toBeInstanceOf(ReadTimeLimitError);
    await expect(asked).rejects.toMatchObject({ code: 'REQUEST_TIMED_OUT', name: 'ReadTimeLimitError' });
  });
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('never ends a %s: it may already be saved', async method => {
    const send = silent(), init = { method }, state = settled(withReadTimeLimit(send)('/api/billing/x', init));
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS * 10);
    expect(state()).toBe('waiting'); expect(send.mock.calls[0][1]).toBe(init);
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
    const send = (type: string, signals: AbortSignal[]) => withReadTimeLimit(async (_i, init) => { signals.push(init!.signal!); return new Response('{}', { headers: { 'content-type': type } }); });
    const json: AbortSignal[] = [], file: AbortSignal[] = [];
    await send('application/json; charset=utf-8', json)('/api/x'); await send('application/pdf', file)('/api/x');
    await vi.advanceTimersByTimeAsync(READ_LIMIT_MS);
    expect([json[0].aborted, file[0].aborted]).toEqual([true, false]);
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
