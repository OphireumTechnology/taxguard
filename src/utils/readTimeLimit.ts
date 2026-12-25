/**
 * A question to our server that gets no answer ends after this time with an error, so that a screen says that it could
 * not load and offers "Retry" instead of showing "Loading…" for ever. The server itself gives up on its database sooner.
 *
 * Only reads (GET, HEAD) of /api/ are limited: they can be repeated without harm. A change that gets no answer may
 * already be saved, so ending it here could make a person send it twice. A file may take longer; its limit ends when the
 * answer begins.
 */
export const READ_LIMIT_MS = 30_000;

export class ReadTimeLimitError extends Error {
  readonly code = 'REQUEST_TIMED_OUT';
  constructor() { super('The server did not answer in time.'); this.name = 'ReadTimeLimitError'; }
}

export function withReadTimeLimit(send: typeof fetch, limitMs = READ_LIMIT_MS): typeof fetch {
  return async (input, init) => {
    const request = typeof input === 'object' && 'url' in input ? input : undefined;
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
    const path = (request?.url ?? String(input)).split(/[?#]/)[0];
    if ((method !== 'GET' && method !== 'HEAD') || !path.includes('/api/')) return send(input, init);
    const caller = init?.signal ?? request?.signal, limit = new AbortController();
    const give = () => limit.abort(caller?.reason);
    if (caller?.aborted) give(); else caller?.addEventListener('abort', give, { once: true });
    let late = false;
    const timer = setTimeout(() => { late = true; limit.abort(new ReadTimeLimitError()); }, limitMs);
    try {
      const response = await send(input, { ...init, signal: limit.signal });
      // The timer goes on while a JSON answer is still arriving. Ending an answer that was read already does nothing.
      if (!/json/i.test(response.headers?.get?.('content-type') ?? '')) clearTimeout(timer);
      return response;
    } catch (error) {
      clearTimeout(timer);
      throw late ? new ReadTimeLimitError() : error;
    }
  };
}
