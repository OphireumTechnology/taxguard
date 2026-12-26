import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Opt-in (npm run test:db:functions): unit suites that cover database functions the other PostgreSQL suites do not call,
// run on a real, disposable PostgreSQL server instead of the in-process one. The tests themselves are unchanged.
export default defineConfig({
  resolve: { alias: { '@electric-sql/pglite': path.resolve('src/tests-db/pgliteOverPostgres.ts') } },
  test: {
    environment: 'node',
    include: ['accountingSyncAuthorization', 'appointmentRooms', 'appointments', 'auditCenter', 'clientMessaging', 'clientPortalReadsAndReassignment', 'contactIntake', 'documentRequestsHttp', 'durableLedgerSql', 'legalMatters', 'malwareScanning', 'mfaRecoveryCompletion', 'mfaRecoveryHistory',
      'notificationPreferences', 'portalConsultations', 'securityEventRecorder', 'securityEvents', 'sharedRateLimit', 'staffOnboardingStatus', 'taxEngineHttp', 'taxRuleCoverage', 'taxRuleVerificationCases'].map(name => `src/tests/${name}.test.ts`),
    maxWorkers: 2,
    testTimeout: 60000,
    hookTimeout: 300000,
  },
});
