import { defineConfig } from 'vitest/config';
import { BaseSequencer, type TestSpecification } from 'vitest/node';

// Files share one server and database per run, so they run one at a time in name order.
class NameOrder extends BaseSequencer {
  async sort(files: TestSpecification[]) { return [...files].sort((a, b) => a.moduleId.localeCompare(b.moduleId)); }
  async shard(files: TestSpecification[]) { return files; }
}

// Opt-in browser E2E suite (npm run test:e2e). Started only by scripts/e2e/run-e2e.mjs, which boots
// the real server on 127.0.0.1 with a local PostgreSQL and synthetic users. Never part of `vitest run`.
// Profile 'provider' (browser signs in through the provider emulation) runs src/tests-e2e/provider.
const provider = process.env.E2E_PROFILE === 'provider';
// Profile 'audit' (E2E_PROFILES=audit) runs the portal route audit in src/tests-e2e/audit; it is not part of the default or provider sets.
const audit = process.env.E2E_PROFILE === 'audit';
// Profile 'superadmin' (E2E_PROFILES=superadmin) runs src/tests-e2e/superadmin with a provisioned synthetic super administrator.
const superadmin = process.env.E2E_PROFILE === 'superadmin';
export default defineConfig({
  test: {
    environment: 'node',
    include: superadmin ? ['src/tests-e2e/superadmin/**/*.e2e.test.ts'] : audit ? ['src/tests-e2e/audit/**/*.e2e.test.ts'] : provider ? ['src/tests-e2e/provider/**/*.e2e.test.ts'] : ['src/tests-e2e/*.e2e.test.ts'],
    setupFiles: ['src/tests-e2e/failureEvidence.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    sequence: { shuffle: false, sequencer: NameOrder },
    testTimeout: 180000,
    hookTimeout: 180000,
  },
});
