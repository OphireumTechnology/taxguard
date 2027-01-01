import { randomUUID } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';

/** Messages are shown only for errors the application raised itself; anything else stays internal. */
export function sendRouteError(res: Response, error: unknown): void {
  if (res.headersSent) return;
  const known = error as { status?: unknown; message?: string; code?: string };
  if (typeof known?.status === 'number' && known.status >= 400 && known.status < 500) {
    res.status(known.status).json({ error: known.message, code: known.code });
    return;
  }
  console.error('[TAXGUARD_ROUTE_ERROR]', error instanceof Error ? error.name : 'UnknownError', known?.code ?? '');
  const badInput = typeof known?.code === 'string' && /^(22|23)[0-9A-Z]{3}$/.test(known.code);
  res.status(badInput ? 400 : 500).json(badInput
    ? { error: 'The request contains an invalid value.', code: 'INVALID_INPUT' }
    : { error: 'Unexpected internal server error.', code: 'INTERNAL_SERVER_ERROR' });
}

/**
 * Express 4 does not observe rejected promises: without this a failing async handler
 * leaves the request open forever and raises an unhandled rejection.
 */
export function createSafeRouter(): Router {
  const router = Router();
  const wrap = (handler: unknown): unknown => {
    if (Array.isArray(handler)) return handler.map(wrap);
    if (typeof handler !== 'function' || handler.length > 3) return handler;
    return (req: Request, res: Response, next: NextFunction) => {
      try {
        Promise.resolve(handler(req, res, next)).catch((error) => sendRouteError(res, error));
      } catch (error) {
        sendRouteError(res, error);
      }
    };
  };
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const original = (router[method] as (...args: unknown[]) => unknown).bind(router);
    (router as unknown as Record<string, unknown>)[method] = (path: unknown, ...handlers: unknown[]) =>
      original(path, ...handlers.map(wrap));
  }
  return router;
}

/**
 * A router whose rejected handlers reach the error handler of the application, as a thrown error does.
 * For routers without `createSafeRouter`, whose applications answer errors in their own form.
 */
export function createForwardingRouter(): Router {
  const router = Router();
  const wrap = (handler: unknown): unknown => Array.isArray(handler) ? handler.map(wrap) : typeof handler !== 'function' || handler.length > 3 ? handler
    : (req: Request, res: Response, next: NextFunction) => { const done = handler(req, res, next); if (done instanceof Promise) done.catch(next); };
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    const original = (router[method] as (...args: unknown[]) => unknown).bind(router);
    (router as unknown as Record<string, unknown>)[method] = (path: unknown, ...handlers: unknown[]) => original(path, ...handlers.map(wrap));
  }
  return router;
}

/** Rows of one answer: the usual number when none or a wrong one is asked for, and never more than 500. */
export function boundedPage(value: unknown, usual: number): number {
  const asked = typeof value === 'string' && /^\d{1,9}$/.test(value) ? Number(value) : 0;
  return asked < 1 ? usual : Math.min(asked, 500);
}

/** A tax year from a request; there is no default year, so a missing or invalid one is refused. */
export function taxYearFrom(value: unknown): number {
  const year = typeof value === 'number' ? value : typeof value === 'string' && /^\d{4}$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw Object.assign(new Error('A valid tax year is required.'), { code: 'INVALID_TAX_YEAR', status: 400 });
  }
  return year;
}

/** `CODE` or `CODE: fixed text`, the form of every refusal the services raise. Null for anything else. */
export function domainRefusal(error: unknown): { code: string; message: string } | null {
  const message = error instanceof Error ? error.message : '';
  const match = /^([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?:: ([\s\S]+))?$/.exec(message);
  if (!match) return null;
  // Text that names a setting, a path or a connection is for the log, not for the caller. Overlong text repeats what was sent.
  const detail = match[2] ?? '', internal = detail.length > 300 || detail.includes('\n') || /[A-Z]{2,}_[A-Z_]{2,}|[\\]|:\/\/|\/\w+\//.test(detail);
  return { code: match[1], message: internal ? match[1] : message };
}

/** Answers a refused request with its reason, and an unexpected failure with a reference that finds it in the log. */
export function sendDomainError(res: Response, error: unknown, fallback: string, status = 400): Response | void {
  if (res.headersSent) return;
  const refusal = domainRefusal(error);
  if (refusal) return res.status(status).json({ error: refusal.message, code: refusal.code });
  const correlationId = randomUUID();
  console.error('[TAXGUARD_ROUTE_ERROR]', correlationId, error instanceof Error ? error.name : 'UnknownError', (error as { code?: string })?.code ?? '');
  return res.status(500).json({ error: fallback, code: 'INTERNAL_SERVER_ERROR', correlationId });
}
