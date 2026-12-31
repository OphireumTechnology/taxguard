/**
 * Production routing boundary for server.ts.
 *
 * Express matches mount paths case-insensitively by default, so the production dispatcher must too: /API/practice
 * and /api/practice are the same route to Express and must reach the same (production) application. The development
 * routers are additionally never attached in production (server.ts), so this predicate decides only which production
 * handler answers, never whether a development router could.
 */
const PRODUCTION_PREFIXES = ['/api', '/webhooks'] as const;

export function isProductionDispatchPath(path: string): boolean {
  const p = path.toLowerCase();
  if (p === '/healthz') return true;
  return PRODUCTION_PREFIXES.some(prefix => p === prefix || p.startsWith(prefix + '/'));
}
