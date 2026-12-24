import { describe, expect, it } from 'vitest';
import { isProductionDispatchPath } from '../server/productionRoutingBoundary';
import { decideRuntimeMode, RUNTIME_MODE_REFUSAL } from '../server/runtimeModeGuard';

// Audit findings 1 and 2. The compiled artifact itself is exercised by scripts/production-boundary-smoke.mjs.
describe('production routing boundary', () => {
  it('dispatches every casing of API, webhook and liveness paths to the production application', () => {
    for (const p of ['/api', '/API', '/api/', '/api/practice', '/API/practice', '/Api/Practice/Clients', '/aPi/auth/login', '/webhooks', '/WEBHOOKS/stripe',
      '/Webhooks/', '/healthz', '/HEALTHZ', '/HealthZ']) expect(isProductionDispatchPath(p), p).toBe(true);
  });
  it('leaves frontend and static paths to the static/SPA handlers', () => {
    for (const p of ['/', '/portal', '/apis', '/api-docs', '/apiary/x', '/webhooksx', '/healthz/x', '/book-consultation', '/assets/index.js', '/taxguard'])
      expect(isProductionDispatchPath(p), p).toBe(false);
  });
});

describe('runtime mode guard', () => {
  const built = 'D:/srv/app/build/server.cjs', builtPosix = '/srv/app/build/server.cjs';
  it('a compiled bundle is production only, whatever its file name', () => {
    for (const file of ['build/app.cjs', 'server.js', undefined]) {
      expect(decideRuntimeMode(undefined, file, true)).toEqual({ action: 'run', mode: 'production', setProduction: true });
      expect(decideRuntimeMode('development', file, true).action).toBe('refuse');
    }
    expect(decideRuntimeMode(undefined, 'server.ts', false)).toMatchObject({ mode: 'development' });
  });
  it('runs the compiled artifact as production when NODE_ENV is unset or production', () => {
    expect(decideRuntimeMode(undefined, built)).toEqual({ action: 'run', mode: 'production', setProduction: true });
    expect(decideRuntimeMode('', builtPosix)).toEqual({ action: 'run', mode: 'production', setProduction: true });
    expect(decideRuntimeMode('production', built)).toEqual({ action: 'run', mode: 'production', setProduction: false });
  });
  it('refuses any other explicit mode for the compiled artifact, without echoing it', () => {
    for (const v of ['development', 'test', 'Production', 'staging', ' production']) {
      const d = decideRuntimeMode(v, built);
      expect(d, v).toEqual({ action: 'refuse', message: RUNTIME_MODE_REFUSAL });
    }
    expect(RUNTIME_MODE_REFUSAL).not.toMatch(/staging|Production\b|test/);
  });
  it('keeps the source entry point free to choose its mode', () => {
    expect(decideRuntimeMode(undefined, 'D:/repo/server.ts')).toEqual({ action: 'run', mode: 'development', setProduction: false });
    expect(decideRuntimeMode('development', undefined)).toEqual({ action: 'run', mode: 'development', setProduction: false });
    expect(decideRuntimeMode('production', 'D:/repo/server.ts')).toEqual({ action: 'run', mode: 'production', setProduction: false });
    expect(decideRuntimeMode('development', 'D:/repo/notserver.cjs.map')).toMatchObject({ action: 'run', mode: 'development' });
  });
});
