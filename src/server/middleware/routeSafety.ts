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

/** A tax year from a request; there is no default year, so a missing or invalid one is refused. */
export function taxYearFrom(value: unknown): number {
  const year = typeof value === 'number' ? value : typeof value === 'string' && /^\d{4}$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw Object.assign(new Error('A valid tax year is required.'), { code: 'INVALID_TAX_YEAR', status: 400 });
  }
  return year;
}
