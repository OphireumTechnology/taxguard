import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Centralized /api error handler (Master Recovery 7.9 Phase 04).
 *
 * Error messages are never logged or returned verbatim: database and provider errors can embed taxpayer data,
 * credentials or SQL values (for example a unique-violation detail). The log carries a structured record with a
 * correlation ID; the client receives a neutral message, an application error code only when it is one of ours,
 * and the same correlation ID for support.
 */
const APPLICATION_CODE = /^[A-Z][A-Z0-9_]{2,63}$/;
const NEUTRAL_CLIENT_MESSAGE: Readonly<Record<number, string>> = Object.freeze({
  400: 'The request could not be processed.',
  401: 'Authentication is required.',
  403: 'You do not have access to this resource.',
  404: 'The requested resource was not found.',
  409: 'The request conflicts with the current state.',
  413: 'The request is too large.',
  415: 'The request content type is not supported.',
  429: 'Too many requests. Try again later.',
});

export function newCorrelationId(): string {
  return `ERR-${randomUUID()}`;
}

/** The HTTP status to answer: an explicit 4xx/5xx on the error, otherwise 500. */
function statusOf(err: unknown): number {
  const raw = (err as { status?: unknown; statusCode?: unknown } | null)?.status ?? (err as { statusCode?: unknown } | null)?.statusCode;
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 400 && raw <= 599 ? raw : 500;
}

/** Codes of Node.js and its network layer, for example ECONNREFUSED or ERR_INVALID_URL. They describe our infrastructure. */
const RUNTIME_CODE = /^(E[A-Z0-9]+|(UND_)?ERR_.*)$/;

/** Our own upper-snake-case codes only; driver codes such as PostgreSQL '23505' are never exposed. */
function applicationCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && APPLICATION_CODE.test(code) && !RUNTIME_CODE.test(code) ? code : undefined;
}

export function apiErrorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  answerError(err, req, res);
}

/** The production application answers every error without a code of ours as REQUEST_FAILED (scripts/production-boundary-smoke.mjs). */
export function productionErrorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  answerError(err, req, res, 'REQUEST_FAILED');
}

function answerError(err: unknown, req: Request, res: Response, unnamed?: string): void {
  const correlationId = newCorrelationId();
  const status = statusOf(err);
  const code = applicationCode(err);
  const name = err instanceof Error && /^[A-Za-z]{1,64}$/.test(err.name) ? err.name : 'UnknownError';
  console.error('[TaxGuard API Error]', {
    correlationId,
    method: req.method,
    route: (req.baseUrl || '') + (req.route?.path ?? ''),
    status,
    code: code ?? null,
    name,
  });
  if (res.headersSent) return;
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({
    code: code ?? unnamed ?? (status < 500 ? 'REQUEST_REJECTED' : 'INTERNAL_SERVER_ERROR'),
    message: status < 500
      ? (NEUTRAL_CLIENT_MESSAGE[status] ?? 'The request could not be processed.')
      : 'An unexpected error occurred. Please contact support with the correlation ID.',
    correlationId,
  });
}
