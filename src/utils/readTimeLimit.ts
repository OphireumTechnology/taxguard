/**
 * Every request to our server ends, so that no screen shows "Loading…" and no button stays blocked for ever.
 *
 * Reads (GET, HEAD) end after 30 seconds. They can be repeated without harm, so the screen offers "Retry". The server
 * itself gives up on its database sooner. A file may take longer; its limit ends when the answer begins.
 *
 * Changes end only after three minutes: long after the server has given up on every step of its own, so nothing is still
 * being saved then. Whether it was saved is not known, and the error says so. Nothing here repeats a change: the person
 * does, and the request key or the version of the record makes the server store it once. Files that are being sent and
 * AI answers have no limit here.
 *
 * A JSON answer that breaks off half way is an error too, never an empty answer.
 */
export const READ_LIMIT_MS = 30_000, CHANGE_LIMIT_MS = 180_000;

export class ReadTimeLimitError extends Error {
  readonly code = 'REQUEST_TIMED_OUT';
  constructor() { super('The server did not answer in time.'); this.name = 'ReadTimeLimitError'; }
}
export class ChangeOutcomeUnknownError extends Error {
  readonly code = 'REQUEST_OUTCOME_UNKNOWN';
  constructor() { super('The server did not confirm this change. Refresh to see whether it was saved before you repeat it.'); this.name = 'ChangeOutcomeUnknownError'; }
}

export function withReadTimeLimit(send: typeof fetch, limitMs = READ_LIMIT_MS, changeLimitMs = CHANGE_LIMIT_MS): typeof fetch {
  return async (input, init) => {
    const request = typeof input === 'object' && 'url' in input ? input : undefined;
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase(), read = method === 'GET' || method === 'HEAD';
    const path = (request?.url ?? String(input)).split(/[?#]/)[0], body = init?.body;
    const unlimited = !read && (/\/api\/ai[-\/]/.test(path) || Boolean(request) || (body != null && typeof body !== 'string'));
    if (!path.includes('/api/') || unlimited) return send(input, init);
    const caller = init?.signal ?? request?.signal, limit = new AbortController();
    const give = () => limit.abort(caller?.reason);
    if (caller?.aborted) give(); else caller?.addEventListener('abort', give, { once: true });
    const tooLate = () => read ? new ReadTimeLimitError() : new ChangeOutcomeUnknownError();
    let late = false;
    const timer = setTimeout(() => { late = true; limit.abort(tooLate()); }, read ? limitMs : changeLimitMs);
    try {
      const response = await send(input, { ...init, signal: limit.signal });
      // Wait for the whole JSON answer: screens read a broken one as "nothing", which would look like an empty list.
      if (/json/i.test(response.headers?.get?.('content-type') ?? '') && typeof response.clone === 'function') await response.clone().arrayBuffer();
      return response;
    } catch (error) {
      throw late ? tooLate() : error;
    } finally { clearTimeout(timer); caller?.removeEventListener('abort', give); }
  };
}
