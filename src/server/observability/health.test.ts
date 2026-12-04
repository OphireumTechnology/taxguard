import { expect, it } from 'vitest';
import { diagnostics, type HealthProbes } from './health';

it('returns unavailable dependency states when probes throw before returning a promise', async () => {
  const probes: HealthProbes = {
    database: () => { throw new Error('Database initialization failed'); },
    scanner: () => { throw new Error('Scanner initialization failed'); },
    identity: () => 'OK',
    storage: () => 'OK',
    ai: () => ({ state: 'NOT_CONFIGURED', materialActions: 'BLOCKED', providerCommissioned: false }),
    securityEvents: () => ({ mode: 'MEMORY_ONLY' }),
    environment: () => ({ nodeEnv: 'test', deployment: 'unspecified', durableStore: false }),
  };

  await expect(diagnostics(probes)).resolves.toMatchObject({
    database: { state: 'UNAVAILABLE', migrationReadiness: 'DATABASE_UNAVAILABLE' },
    scanner: { state: 'UNAVAILABLE' },
    identity: { state: 'OK' },
  });
});
