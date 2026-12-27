import type { RequestHandler } from 'express';

/**
 * Says when a request has not been answered after a while, and again when it ends, so that a stall can be placed: a line
 * here means that the server had the request; no line means that it never arrived. Only the method, the area of the API
 * (/api/<area>), the time and the status are written: no identifiers, no query, no person, no content.
 */
export const SLOW_REQUEST_MS = 5_000;
export function slowRequests(options: { afterMs?: number; write?: (line: string) => void } = {}): RequestHandler {
  const afterMs = options.afterMs ?? SLOW_REQUEST_MS, write = options.write ?? (line => console.warn(line));
  return (req, res, next) => {
    const started = Date.now(), area = /^\/api\/([a-z0-9-]{1,40})(?=[/?]|$)/.exec(req.originalUrl)?.[1];
    if (!area) return next();
    const say = (state: string) => write('[slow-request] ' + JSON.stringify({ method: req.method, area, state, ms: Date.now() - started, ...(state === 'ANSWERED' ? { status: res.statusCode } : {}) }));
    let slow = false;
    const timer = setTimeout(() => { slow = true; say('WAITING'); }, afterMs); timer.unref();
    res.once('close', () => { clearTimeout(timer); if (slow) say(res.writableFinished ? 'ANSWERED' : 'GIVEN_UP'); });
    next();
  };
}
