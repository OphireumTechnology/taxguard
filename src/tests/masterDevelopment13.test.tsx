import React from 'react';
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../server/supabase', async importOriginal => ({
  ...(await importOriginal<typeof import('../server/supabase')>()),
  isSupabaseServerConfigured: () => true,
}));

import {
  buildClientPreservationSnapshot,
  buildPsqlEnv,
  classifyCommissioningOutcome,
  extractDeployedAssetPaths,
  parseSupabaseDbUrl,
  probeUrl,
  redactSensitiveText,
  runWebsiteVerification,
  verifyClientPreservationSnapshots,
} from '../../scripts/commissioning/commission-master-recovery-11-1.mjs';
import { DevelopmentControlCenterPanel } from '../components/admin/DevelopmentControlCenterPanel';
import {
  executeAccountReconciliation,
  previewAccountReconciliation,
} from '../server/accountReconciliation';
import { ALL_WORKFORCE_AGENT_SPECS } from '../server/ai/workforce/WorkforceDispatcher';
import {
  buildDevelopmentControlCenterSnapshot,
  evaluateResendEvidence,
} from '../server/developmentControlCenter';
import { createProductionApp } from '../server/productionApp';
import { setSupabaseAdmin } from '../server/supabase';
import { ProviderReadinessRegistry } from '../server/taxguard/providerReadiness.service';
import { evaluateStageOneServerGate } from '../server/taxguard/stageOneServerGate';
import { evaluateStageTwoServerGate } from '../server/taxguard/stageTwoServerGate';
import { evaluateStageThreeServerGate } from '../server/taxguard/stageThreeServerGate';
import { evaluateStageFourServerGate } from '../server/taxguard/stageFourServerGate';
import { evaluateStageFiveServerGate } from '../server/taxguard/stageFiveServerGate';
import { evaluateStageSixServerGate } from '../server/taxguard/stageSixServerGate';
import { evaluateStageSevenServerGate } from '../server/taxguard/stageSevenServerGate';
import { evaluateStageEightServerGate } from '../server/taxguard/stageEightServerGate';
import { evaluateStageNineServerGate } from '../server/taxguard/stageNineServerGate';
import { evaluateStageTenServerGate } from '../server/taxguard/stageTenServerGate';
import { evaluateStageElevenServerGate } from '../server/taxguard/stageElevenServerGate';
import { evaluateStageTwelveServerGate } from '../server/taxguard/stageTwelveServerGate';
import { evaluateStageThirteenServerGate } from '../server/taxguard/stageThirteenServerGate';
import { evaluateStageFourteenServerGate } from '../server/taxguard/stageFourteenServerGate';
import { evaluateStageFifteenServerGate } from '../server/taxguard/stageFifteenServerGate';
import { evaluateStageSixteenServerGate } from '../server/taxguard/stageSixteenServerGate';
import { evaluateStageSeventeenServerGate } from '../server/taxguard/stageSeventeenServerGate';
import { evaluateStageEighteenServerGate } from '../server/taxguard/stageEighteenServerGate';

describe('TaxGuard Master Development 13.0 — Confirmed Defect Elimination (MR12-001 through MD12-018)', () => {
  afterEach(() => {
    ProviderReadinessRegistry.setTestingOverrides(undefined);
    vi.unstubAllEnvs();
  });

  it('MR12-001 & MR12-002: readiness probe fails closed without .rpc and validates exact expected P0001 probe errors', async () => {
    const okTableSelect = () => ({ select: async () => ({ error: null }) });

    // MR12-001: Missing .rpc must NOT pass as DATABASE_READY
    const noRpcResult = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness({
      from: okTableSelect,
    });
    expect(noRpcResult.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(noRpcResult.registrationFunctionsVerified).toBe(0);
    expect(noRpcResult.registrationSchemaReady).toBe(false);

    // MR12-002 (negative 1): Silent null error on empty invalid probe args must fail closed
    const silentAcceptResult = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness({
      from: okTableSelect,
      rpc: async () => ({ data: { clientId: '001' }, error: null }),
    });
    expect(silentAcceptResult.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(silentAcceptResult.registrationFunctionsVerified).toBe(0);

    // MR12-002 (negative 2): Unrelated P0001 exception must NOT pass
    const unrelatedP0001Result = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness({
      from: okTableSelect,
      rpc: async () => ({ data: null, error: { code: 'P0001', message: 'CLIENT_COUNTER_CORRUPT' } }),
    });
    expect(unrelatedP0001Result.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(unrelatedP0001Result.registrationFunctionsVerified).toBe(0);

    // MR12-002 (negative 3): Wrong validation message on session RPC must fail closed
    const wrongMsgResult = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness({
      from: okTableSelect,
      rpc: async () => ({ data: null, error: { code: 'P0001', message: 'CLIENT_IDENTITY_INPUT_INVALID' } }),
    });
    expect(wrongMsgResult.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(wrongMsgResult.registrationFunctionsVerified).toBe(2);

    // MR12-002 (positive): Exact expected P0001 message per RPC passes
    const exactMatchResult = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness({
      from: okTableSelect,
      rpc: async (fn: string) => ({
        data: null,
        error: {
          code: 'P0001',
          message: fn.includes('session') ? 'SESSION_INPUT_INVALID' : 'CLIENT_IDENTITY_INPUT_INVALID',
        },
      }),
    });
    expect(exactMatchResult.state).toBe('DATABASE_READY');
    expect(exactMatchResult.registrationFunctionsVerified).toBe(4);
    expect(exactMatchResult.registrationSchemaReady).toBe(true);
  });

  it('MR12-003 & MR12-004: commissioning URL validation blocks substring spoofing and isolates PG* credentials from argv', () => {
    // Reject spoofed project ref in password/path/query
    const spoofed = parseSupabaseDbUrl(
      'postgresql://postgres:yialkjanoxqrlcsbykzc@attacker.example.com:5432/postgres?ref=yialkjanoxqrlcsbykzc',
    );
    expect(spoofed.valid).toBe(false);
    expect(spoofed.reason).toBe('SUPABASE_PROJECT_REF_MISMATCH');

    // Accept exact Supabase direct host
    const direct = parseSupabaseDbUrl(
      'postgresql://postgres:SuperSecretPass!99@db.yialkjanoxqrlcsbykzc.supabase.co:5432/postgres',
    );
    expect(direct.valid).toBe(true);
    expect(direct.connectionMode).toBe('SUPABASE_DIRECT');

    // Accept exact Supabase pooler host with matching project-qualified username
    const pooler = parseSupabaseDbUrl(
      'postgresql://postgres.yialkjanoxqrlcsbykzc:SuperSecretPass!99@aws-0-us-east-1.pooler.supabase.com:6543/postgres',
    );
    expect(pooler.valid).toBe(true);
    expect(pooler.connectionMode).toBe('SUPABASE_POOLER');

    // MR12-004: Credentials isolated in PG* env vars, SUPABASE_DB_URL stripped, error logs redacted
    const env = buildPsqlEnv(direct, {
      PATH: '/usr/bin',
      SUPABASE_DB_URL: 'postgresql://postgres:SuperSecretPass!99@db.yialkjanoxqrlcsbykzc.supabase.co/postgres',
    });
    expect(env.SUPABASE_DB_URL).toBeUndefined();
    expect(env.PGHOST).toBe('db.yialkjanoxqrlcsbykzc.supabase.co');
    expect(env.PGPASSWORD).toBe('SuperSecretPass!99');
    expect(env.PGCONNECT_TIMEOUT).toBe('10');
    expect(env.PGOPTIONS).toContain('statement_timeout=30000');

    const redacted = redactSensitiveText(
      'failed connecting to postgresql://postgres:SuperSecretPass!99@db.yialkjanoxqrlcsbykzc.supabase.co/postgres password=SuperSecretPass!99',
      ['SuperSecretPass!99'],
    );
    expect(redacted).not.toContain('SuperSecretPass!99');
    expect(redacted).toContain('postgresql://[REDACTED]');
  });

  it('MR12-005: client preservation fingerprint detects mutated or lost client IDs even when row counts match', () => {
    const pre = buildClientPreservationSnapshot({
      clientMappings: ['tenant-1|001|uid-a', 'tenant-1|002|uid-b'],
      memberMappings: ['tenant-1|uid-a|client|001', 'tenant-1|uid-b|client|002'],
      sequenceCurrentValue: 2,
    });

    // Identical post-repair passes
    const postSame = buildClientPreservationSnapshot({
      clientMappings: ['tenant-1|001|uid-a', 'tenant-1|002|uid-b'],
      memberMappings: ['tenant-1|uid-a|client|001', 'tenant-1|uid-b|client|002'],
      sequenceCurrentValue: 2,
    });
    expect(verifyClientPreservationSnapshots(pre, postSame)).toEqual({ ok: true, anomalies: [] });

    // Strictly additive post-repair passes
    const postAdditive = buildClientPreservationSnapshot({
      clientMappings: ['tenant-1|001|uid-a', 'tenant-1|002|uid-b', 'tenant-1|003|uid-c'],
      memberMappings: ['tenant-1|uid-a|client|001', 'tenant-1|uid-b|client|002', 'tenant-1|uid-c|client|003'],
      sequenceCurrentValue: 3,
    });
    expect(verifyClientPreservationSnapshots(pre, postAdditive)).toEqual({ ok: true, anomalies: [] });

    // Mutated mapping with identical count MUST fail
    const postMutated = buildClientPreservationSnapshot({
      clientMappings: ['tenant-1|001|uid-a', 'tenant-1|099|uid-b'],
      memberMappings: ['tenant-1|uid-a|client|001', 'tenant-1|uid-b|client|002'],
      sequenceCurrentValue: 2,
    });
    const mutatedCheck = verifyClientPreservationSnapshots(pre, postMutated);
    expect(mutatedCheck.ok).toBe(false);
    expect(mutatedCheck.anomalies).toContain('EXISTING_CLIENT_ID_MAPPING_MUTATED_OR_LOST');

    // Sequence regression MUST fail
    const postSeqRegressed = buildClientPreservationSnapshot({
      clientMappings: ['tenant-1|001|uid-a', 'tenant-1|002|uid-b'],
      memberMappings: ['tenant-1|uid-a|client|001', 'tenant-1|uid-b|client|002'],
      sequenceCurrentValue: 1,
    });
    const seqCheck = verifyClientPreservationSnapshots(pre, postSeqRegressed);
    expect(seqCheck.ok).toBe(false);
    expect(seqCheck.anomalies).toContain('CLIENT_ID_SEQUENCE_REGRESSED');
  });

  it('MR12-006, MR12-009 & MR12-010: bounded retries, accurate exit codes, and deployed asset verification', async () => {
    // MR12-006: Retries transient 503 then succeeds
    let calls = 0;
    const flakyFetch = (async () => {
      calls += 1;
      if (calls === 1) {
        return new Response('busy', { status: 503, headers: { 'content-type': 'text/plain' } });
      }
      return new Response(JSON.stringify({ status: 'ok' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const probe = await probeUrl('https://api.destriataxservices.com/api/health', {}, {
      fetchImpl: flakyFetch,
      maxRetries: 2,
    });
    expect(probe.ok).toBe(true);
    expect(probe.status).toBe(200);
    expect(probe.attempts).toBe(2);

    // MR12-009: Non-zero exit codes whenever --execute does not achieve full readiness
    expect(
      classifyCommissioningOutcome({
        mode: 'EXECUTE',
        clientPreservationOk: false,
        apiReadyOk: false,
        webOk: true,
        adminReadinessPassed: null,
      }),
    ).toEqual({ classification: 'DATABASE_COMMISSIONING_INCOMPLETE', exitCode: 1 });

    expect(
      classifyCommissioningOutcome({
        mode: 'EXECUTE',
        clientPreservationOk: true,
        apiReadyOk: false,
        webOk: true,
        adminReadinessPassed: null,
      }),
    ).toEqual({ classification: 'DEPLOYMENT_SYNCHRONIZATION_PENDING', exitCode: 3 });

    expect(
      classifyCommissioningOutcome({
        mode: 'EXECUTE',
        clientPreservationOk: true,
        apiReadyOk: true,
        webOk: false,
        adminReadinessPassed: true,
      }),
    ).toEqual({ classification: 'PRODUCTION_ACCEPTANCE_INCOMPLETE', exitCode: 3 });

    // MR12-010: Deployed JS/CSS asset verification + explicit verificationLevel
    const sampleHtml =
      '<html><head><link rel="stylesheet" href="/assets/index-abc.css"><script type="module" src="/assets/index-abc.js"></script></head><body>Destria Tax Services</body></html>';
    expect(extractDeployedAssetPaths(sampleHtml)).toEqual(['/assets/index-abc.css', '/assets/index-abc.js']);

    const mockWebFetch = (async (input: string) => {
      if (input.endsWith('/')) {
        return new Response(sampleHtml, {
          status: 200,
          headers: {
            'content-type': 'text/html',
            'strict-transport-security': 'max-age=31536000',
            'x-content-type-options': 'nosniff',
          },
        });
      }
      if (input.endsWith('/404.html')) {
        return new Response(sampleHtml, { status: 200, headers: { 'content-type': 'text/html' } });
      }
      if (input.endsWith('.js')) {
        return new Response('const phone="+1 803 200 1257";const email="info@destriataxservices.com";', {
          status: 200,
          headers: { 'content-type': 'application/javascript' },
        });
      }
      return new Response('body{color:#06182B}', { status: 200, headers: { 'content-type': 'text/css' } });
    }) as unknown as typeof fetch;

    const webCheck = await runWebsiteVerification('https://destriataxservices.com', mockWebFetch);
    expect(webCheck.verificationLevel).toBe('HTTP_AND_DEPLOYED_ASSET_VERIFIED');
    expect(webCheck.headlessBrowserVerified).toBe(false);
    expect(webCheck.deployedAssetsChecked).toBe(2);
    expect(webCheck.allDeployedAssetsReachable).toBe(true);
    expect(webCheck.hasDestriaBranding).toBe(true);
    expect(webCheck.hasCanonicalPhone).toBe(true);
    expect(webCheck.hasCanonicalEmail).toBe(true);
    expect(webCheck.hasLegacyPhone678).toBe(false);
    expect(webCheck.securityHeaders.hstsPresent).toBe(true);
  });

  it('MR12-007 & MR12-008: account reconciliation paginates past 100 rows without truncation and fails closed on audit insert error', async () => {
    const TOTAL_ACCOUNTS = 265;
    const tenantId = 'tenant-paginated';
    const tables: Record<string, any[]> = {
      taxguard_identities: [],
      taxguard_members: [],
      taxguard_clients: [],
      taxguard_users: [],
      taxguard_registration_provisions: [],
      taxguard_onboarding_dossiers: [],
      taxguard_audit_log: [],
    };

    for (let i = 1; i <= TOTAL_ACCOUNTS; i += 1) {
      const uid = `uid-${String(i).padStart(4, '0')}`;
      const clientId = String(i).padStart(3, '0');
      const email = `client${i}@example.invalid`;
      tables.taxguard_identities.push({
        uid,
        tenant_id: tenantId,
        user_data: { id: uid, email, name: `Client ${i}`, role: 'client', clientId, onboardingStatus: 'NOT_STARTED' },
      });
      tables.taxguard_members.push({ tenant_id: tenantId, uid, role: 'client', status: 'active', client_id: clientId });
      tables.taxguard_clients.push({ tenant_id: tenantId, client_id: clientId, owner_uid: uid, name: `Client ${i}`, email, status: 'active' });
      // Leave the 265th account missing its dossier so we can execute repair and test audit failure
      tables.taxguard_users.push({ id: uid, tenant_id: tenantId, email, supabase_uid: uid });
      tables.taxguard_registration_provisions.push({ provision_id: `prov-${i}`, tenant_id: tenantId, user_id: uid, client_id: clientId, state: 'COMPLETED' });
      if (i < TOTAL_ACCOUNTS) {
        tables.taxguard_onboarding_dossiers.push({ dossier_id: `dos-${i}`, tenant_id: tenantId, client_id: clientId, user_id: uid, status: 'IN_PROGRESS' });
      }
    }

    let failAuditInsert = false;
    const client: any = {
      from(table: string) {
        return {
          select() {
            const filters: Array<(r: any) => boolean> = [];
            let orderCol: string | null = null;
            const run = () => {
              const rows = (tables[table] ?? []).filter(r => filters.every(f => f(r)));
              if (orderCol) {
                const c = orderCol;
                rows.sort((a, b) => String(a[c] ?? '').localeCompare(String(b[c] ?? '')));
              }
              return rows;
            };
            const chain: any = {
              eq(c: string, v: any) { filters.push(r => r[c] === v); return chain; },
              in(c: string, vs: any[]) { const s = new Set(vs); filters.push(r => s.has(r[c])); return chain; },
              order(c: string) { orderCol = c; return chain; },
              range(from: number, to: number) { return Promise.resolve({ data: run().slice(from, to + 1), error: null }); },
            };
            return chain;
          },
          upsert(row: any) {
            tables[table].push(row);
            return Promise.resolve({ error: null });
          },
          insert(row: any) {
            if (table === 'taxguard_audit_log' && failAuditInsert) {
              return Promise.resolve({ error: { code: '42501', message: 'audit write denied' } });
            }
            tables[table].push(row);
            return Promise.resolve({ error: null });
          },
        };
      },
    };

    // MR12-007: Must inspect all 265 accounts across multiple pages (>100 and >250)
    const preview = await previewAccountReconciliation(client, {
      tenantId,
      actorUid: 'admin-1',
      actorRole: 'admin',
    });
    expect(preview.inspectedCount).toBe(TOTAL_ACCOUNTS);
    expect(preview.consistentCount).toBe(TOTAL_ACCOUNTS - 1);
    expect(preview.repairableCount).toBe(1);
    expect(preview.truncated).toBe(false);
    expect(preview.auditPersisted).toBe(true);

    // MR12-008: Audit log failure on execute MUST fail closed with 503
    failAuditInsert = true;
    await expect(
      executeAccountReconciliation(client, {
        tenantId,
        actorUid: 'admin-1',
        actorRole: 'admin',
        reason: 'Master 13 regression test for audit log failure',
      }),
    ).rejects.toThrow('ACCOUNT_RECONCILIATION_AUDIT_FAILED');

    // When audit succeeds, execution returns auditPersisted: true
    failAuditInsert = false;
    const execResult = await executeAccountReconciliation(client, {
      tenantId,
      actorUid: 'admin-1',
      actorRole: 'admin',
      reason: 'Master 13 regression test for successful audit persistence',
    });
    expect(execResult.auditPersisted).toBe(true);
    expect(execResult.inspectedCount).toBe(TOTAL_ACCOUNTS);
  });

  it('MD12-011 through MD12-015 & MD12-018: Control Center separates 10 dimensions, rejects bare Resend booleans/stale Railway evidence, and enforces 10-gate fail-closed release status', async () => {
    const now = '2026-12-04T12:00:00.000Z';
    const nowMs = Date.parse(now);

    // MD12-014: Bare boolean Resend evidence MUST fail closed
    expect(evaluateResendEvidence({ verified: true }, nowMs, 3600).verified).toBe(false);
    expect(
      evaluateResendEvidence(
        {
          provider: 'resend',
          deliveryStatus: 'delivered',
          providerMessageId: 're_msg_12345678',
          providerConfirmedAt: '2026-12-01T00:00:00.000Z', // stale
        },
        nowMs,
        3600,
      ).verified,
    ).toBe(false);
    expect(
      evaluateResendEvidence(
        {
          provider: 'resend',
          deliveryStatus: 'delivered',
          providerMessageId: 're_msg_12345678',
          providerConfirmedAt: '2026-12-04T11:55:00.000Z', // fresh
        },
        nowMs,
        3600,
      ).verified,
    ).toBe(true);

    // MD12-011, MD12-012, MD12-013, MD12-015, MD12-018
    const snapshot = await buildDevelopmentControlCenterSnapshot({
      now: () => now,
      currentCommitSha: 'commit-current-sha-13',
      currentBranch: 'recovery/taxguard-master-13-functional-completion',
      checkSchemaReadiness: async () => ({
        state: 'DATABASE_SCHEMA_INCOMPLETE',
        verifiedTablesCount: 6,
        totalRequiredTables: 6,
        description: 'Synthetic incomplete schema',
        checkedAt: now,
      }),
      deploymentEvidenceOverride: {
        generatedAt: now,
        railway: {
          synchronized: true,
          readyStatus: 200,
          healthReadyStatus: 200,
          deployedCommitSha: 'commit-older-sha-12', // commit mismatch -> must NOT mark synchronized
          probedAt: now,
        },
        githubPages: { verified: true, probedAt: now },
        supabase: { liveRepairApplied: false, isolatedPostgresValidated: true },
        resend: { verified: true }, // bare boolean -> must fail closed!
      },
      testEvidenceOverride: {
        generatedAt: now,
        gitCommitSha: 'commit-current-sha-13',
        buildArtifactSha256: 'a'.repeat(64),
        nodeVersion: 'v22.0.0',
        environment: 'test',
        vitest: { suitesPassed: 176, totalSuites: 176, testsPassed: 3720, totalTests: 3720 },
      },
    });

    // All 10 separated dimensions present
    expect(Object.keys(snapshot.dimensions)).toHaveLength(10);
    expect(snapshot.dimensions.sourceFileCoverage.denominator).toBe(230);
    expect(snapshot.dimensions.functionalImplementation.numerator).toBeLessThanOrEqual(
      snapshot.dimensions.sourceFileCoverage.numerator,
    );
    expect(snapshot.dimensions.localAutomatedValidation.numerator).toBeLessThanOrEqual(
      snapshot.dimensions.functionalImplementation.numerator,
    );
    // MD12-012: typed WorkforceMatrixRow properties
    expect(snapshot.aiWorkforce.agents).toHaveLength(61);
    expect(snapshot.aiWorkforce.hostedCommissionedAgents).toBe(0);
    expect(snapshot.aiWorkforce.stagingAcceptedAgents).toBe(0);
    expect(snapshot.aiWorkforce.a39ReservedFailClosed).toBe(true);
    // MD12-013: mismatched commit cannot pass Railway sync
    expect(snapshot.infrastructureReadiness.railwayCommitMatchesSource).toBe(false);
    expect(snapshot.infrastructureReadiness.railwaySynchronized).toBe(false);
    // MD12-014: bare boolean cannot pass Resend verification
    expect(snapshot.infrastructureReadiness.resendEmailVerified).toBe(false);
    // MD12-015: commit-bound test metadata preserved
    expect(snapshot.testExecution.commitBound).toBe(true);
    expect(snapshot.testExecution.matchesCurrentSource).toBe(true);
    // MD12-018: 10-gate evaluator refuses PRODUCTION_FULLY_ACCEPTED
    expect(snapshot.releaseGates).toHaveLength(10);
    expect(snapshot.productionReleaseStatus).toBe('DATABASE_COMMISSIONING_INCOMPLETE');
    expect(snapshot.master13DefectResolutions).toHaveLength(18);

    // Panel renders all 10 dimensions and source revision cleanly
    const html = renderToStaticMarkup(<DevelopmentControlCenterPanel initialData={snapshot} />);
    expect(html).toContain('10 Separated Governance');
    expect(html).toContain('1. Source File Coverage');
    expect(html).toContain('10. Final Production Acceptance');
    expect(html).toContain('commit-curre');
  });
});

describe('TaxGuard Master Development 13.0 — MD12-016 Real Functional Execution of All 18 Tax Workflow Gates', () => {
  it('executes all 18 stage gates with valid evidence (PASS) and invalid/incomplete evidence (FAIL CLOSED)', () => {
    const evaluations = [
      {
        stage: 1,
        pass: evaluateStageOneServerGate({
          identityComplete: true,
          taxProfileComplete: true,
          consentComplete: true,
          reviewComplete: true,
          tinValid: true,
          addressComplete: true,
          representativeComplete: true,
          supportingDocumentsComplete: true,
          duplicateResolutionComplete: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageOneServerGate({
          identityComplete: true,
          consentComplete: false,
          tinValid: false,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 2,
        pass: evaluateStageTwoServerGate({
          completenessPassed: true,
          unresolvedBlockingExceptions: 0,
          reconciliationPassed: true,
          professionalCertificationPassed: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageTwoServerGate({
          completenessPassed: true,
          unresolvedBlockingExceptions: 2,
          reconciliationPassed: false,
          professionalCertificationPassed: false,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 3,
        pass: evaluateStageThreeServerGate({
          validationComplete: true,
          provenanceComplete: true,
          unresolvedBlockingExceptions: 0,
          humanReviewRequired: true,
          humanReviewApproved: true,
          aiOnlyDecision: false,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageThreeServerGate({
          validationComplete: true,
          provenanceComplete: true,
          unresolvedBlockingExceptions: 0,
          humanReviewRequired: true,
          humanReviewApproved: false,
          aiOnlyDecision: true,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 4,
        pass: evaluateStageFourServerGate({
          stageThreeComplete: true,
          validatedEvidenceRecorded: true,
          provenanceComplete: true,
          unresolvedBlockingExceptions: 0,
          unresolvedDuplicateConflicts: 0,
          professionalReviewComplete: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageFourServerGate({
          stageThreeComplete: true,
          validatedEvidenceRecorded: true,
          provenanceComplete: true,
          unresolvedBlockingExceptions: 0,
          unresolvedDuplicateConflicts: 1,
          professionalReviewComplete: true,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 5,
        pass: evaluateStageFiveServerGate({
          stageFourComplete: true,
          reconciliationsExecuted: true,
          variancesResolved: true,
          unresolvedBlockingExceptions: 0,
          professionalReviewComplete: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageFiveServerGate({
          stageFourComplete: true,
          reconciliationsExecuted: true,
          variancesResolved: false,
          unresolvedBlockingExceptions: 1,
          professionalReviewComplete: false,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 6,
        pass: evaluateStageSixServerGate({
          stageFiveComplete: true,
          reviewQueueCleared: true,
          makerCheckerSatisfied: true,
          workpapersComplete: true,
          unresolvedBlockingExceptions: 0,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageSixServerGate({
          stageFiveComplete: true,
          reviewQueueCleared: false,
          makerCheckerSatisfied: false,
          workpapersComplete: true,
          unresolvedBlockingExceptions: 0,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 7,
        pass: evaluateStageSevenServerGate({
          stageSixComplete: true,
          requiredReportsGenerated: true,
          reportsCurrent: true,
          unresolvedBlockingExceptions: 0,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageSevenServerGate({
          stageSixComplete: true,
          requiredReportsGenerated: false,
          reportsCurrent: false,
          unresolvedBlockingExceptions: 0,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 8,
        pass: evaluateStageEightServerGate({
          stageSevenComplete: true,
          planningDocumentedOrWaived: true,
          actualDataPreserved: true,
          projectedResultsIsolated: true,
          professionalReviewComplete: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageEightServerGate({
          stageSevenComplete: true,
          planningDocumentedOrWaived: true,
          actualDataPreserved: false,
          projectedResultsIsolated: false,
          professionalReviewComplete: true,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 9,
        pass: evaluateStageNineServerGate({
          stageEightComplete: true,
          authoritativeDataCurrent: true,
          deterministicCalculationsComplete: true,
          unresolvedBlockingDiagnostics: 0,
          draftReturnGenerated: true,
          preparerReviewComplete: true,
          provenanceComplete: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageNineServerGate({
          stageEightComplete: true,
          authoritativeDataCurrent: true,
          deterministicCalculationsComplete: false,
          unresolvedBlockingDiagnostics: 3,
          draftReturnGenerated: true,
          preparerReviewComplete: false,
          provenanceComplete: true,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 10,
        pass: evaluateStageTenServerGate({
          stageNineComplete: true,
          returnApproved: true,
          makerCheckerVerified: true,
          reviewerCredentialVerified: true,
          unresolvedBlockingDiagnostics: 0,
          unresolvedMaterialExceptions: 0,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageTenServerGate({
          stageNineComplete: true,
          returnApproved: true,
          makerCheckerVerified: false,
          reviewerCredentialVerified: false,
          unresolvedBlockingDiagnostics: 0,
          unresolvedMaterialExceptions: 1,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 11,
        pass: evaluateStageElevenServerGate({
          stageTenComplete: true,
          signaturePackageCreated: true,
          allSignaturesObtained: true,
          providerConfigured: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageElevenServerGate({
          stageTenComplete: true,
          signaturePackageCreated: true,
          allSignaturesObtained: true,
          providerConfigured: false,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 12,
        pass: evaluateStageTwelveServerGate({
          stageElevenComplete: true,
          signaturesVerified: true,
          filingPackageCreated: true,
          filingSubmitted: true,
          filingAcknowledged: true,
          providerConfigured: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageTwelveServerGate({
          stageElevenComplete: true,
          signaturesVerified: false,
          filingPackageCreated: true,
          filingSubmitted: false,
          filingAcknowledged: false,
          providerConfigured: false,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 13,
        pass: evaluateStageThirteenServerGate({
          stageTwelveComplete: true,
          feedbackReceived: true,
          feedbackProcessed: true,
          unresolvedGovernmentNotices: 0,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageThirteenServerGate({
          stageTwelveComplete: true,
          feedbackReceived: true,
          feedbackProcessed: false,
          unresolvedGovernmentNotices: 1,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 14,
        pass: evaluateStageFourteenServerGate({
          stageThirteenComplete: true,
          rejectionsOrNoticesResolved: true,
          openResolutionIssues: 0,
          professionalReviewComplete: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageFourteenServerGate({
          stageThirteenComplete: true,
          rejectionsOrNoticesResolved: false,
          openResolutionIssues: 2,
          professionalReviewComplete: false,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 15,
        pass: evaluateStageFifteenServerGate({
          stageFourteenComplete: true,
          monitoringItemsCurrent: true,
          unresolvedDeadlines: 0,
          followUpsCompleted: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageFifteenServerGate({
          stageFourteenComplete: true,
          monitoringItemsCurrent: false,
          unresolvedDeadlines: 1,
          followUpsCompleted: false,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 16,
        pass: evaluateStageSixteenServerGate({
          stageFifteenComplete: true,
          caseClosedOrFiled: true,
          archiveManifestGenerated: true,
          integrityHashVerified: true,
          immutableRetentionPolicySet: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageSixteenServerGate({
          stageFifteenComplete: true,
          caseClosedOrFiled: true,
          archiveManifestGenerated: false,
          integrityHashVerified: false,
          immutableRetentionPolicySet: false,
          hardExitGatePassed: true,
        }),
      },
      {
        stage: 17,
        pass: evaluateStageSeventeenServerGate({
          stageSixteenComplete: true,
          priorYearCaseArchived: true,
          renewalChecklistCompleted: true,
          carryForwardCandidatesClassified: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageSeventeenServerGate({
          stageSixteenComplete: true,
          priorYearCaseArchived: false,
          renewalChecklistCompleted: false,
          carryForwardCandidatesClassified: false,
          hardExitGatePassed: false,
        }),
      },
      {
        stage: 18,
        pass: evaluateStageEighteenServerGate({
          stageSeventeenComplete: true,
          nextYearCaseCreated: true,
          nextYearStartsAtStageOne: true,
          provenancePreserved: true,
          noDuplicateActiveCase: true,
          hardExitGatePassed: true,
        }),
        fail: evaluateStageEighteenServerGate({
          stageSeventeenComplete: true,
          nextYearCaseCreated: true,
          nextYearStartsAtStageOne: false,
          provenancePreserved: false,
          noDuplicateActiveCase: false,
          hardExitGatePassed: true,
        }),
      },
    ];

    expect(evaluations).toHaveLength(18);
    for (const item of evaluations) {
      expect(item.pass.stage, `Stage ${item.stage} pass stage number`).toBe(item.stage);
      expect(item.pass.passed, `Stage ${item.stage} valid input must pass`).toBe(true);
      expect(item.fail.stage, `Stage ${item.stage} fail stage number`).toBe(item.stage);
      expect(item.fail.passed, `Stage ${item.stage} invalid input must fail closed`).toBe(false);
      expect(item.fail.evidence.blockingReasons.length, `Stage ${item.stage} must report blockingReasons`).toBeGreaterThan(0);
    }
  });
});

describe('TaxGuard Master Development 13.0 — MD12-017 Real 7 Core Role Authorization, Cross-Role Denial & AAL2 Verification', () => {
  const TENANT = 'tenant-master-13';
  const CLIENT = '001';
  const CORE_ROLES = [
    'client',
    'accountant',
    'reviewer',
    'bookkeeper',
    'practice_manager',
    'operations',
    'admin',
  ] as const;

  const tables: Record<string, any[]> = {
    taxguard_sessions: [],
    taxguard_identities: [],
    taxguard_members: [],
    taxguard_staff_assignments: [],
    taxguard_clients: [],
    taxguard_audit_log: [],
  };

  const tokens: Record<string, string> = {};
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('TAXGUARD_TENANT_ID', TENANT);

    const registerActor = (key: string, role: string, aal: 'aal1' | 'aal2') => {
      const uid = `m13-${key}`;
      const clientId = role === 'client' ? CLIENT : '';
      tables.taxguard_identities.push({
        uid,
        tenant_id: TENANT,
        user_data: { id: uid, email: `${uid}@example.invalid`, name: uid, role, status: 'active', clientId: clientId || undefined },
      });
      tables.taxguard_members.push({ tenant_id: TENANT, uid, role, status: 'active', client_id: clientId });
      if (clientId) {
        tables.taxguard_clients.push({ tenant_id: TENANT, client_id: clientId, owner_uid: uid, name: uid, email: `${uid}@example.invalid`, status: 'active' });
      }
      const token = `tg_live_${randomBytes(32).toString('hex')}`;
      tables.taxguard_sessions.push({
        session_token_hash: createHash('sha256').update(token).digest('hex'),
        uid,
        tenant_id: TENANT,
        revoked: false,
        expires_at: Date.now() + 3_600_000,
        auth_time: Math.floor(Date.now() / 1000),
        aal,
      });
      tokens[key] = token;
    };

    for (const role of CORE_ROLES) {
      registerActor(role, role, 'aal2');
    }
    registerActor('admin_aal1', 'admin', 'aal1');

    setSupabaseAdmin({
      auth: {
        admin: {
          mfa: {
            listFactors: async () => ({ data: { factors: [{ status: 'verified' }] }, error: null }),
          },
        },
      },
      rpc: async () => ({ data: null, error: { code: '42883', message: 'synthetic store' } }),
      from(table: string) {
        const filters: Array<(r: any) => boolean> = [];
        const rows = () => (tables[table] ?? []).filter(r => filters.every(f => f(r)));
        const builder: any = new Proxy(
          {},
          {
            get: (_t, key) => {
              if (key === 'eq') return (c: string, v: unknown) => { filters.push(r => r[c] === v); return builder; };
              if (key === 'in') return (c: string, vs: unknown[]) => { filters.push(r => vs.includes(r[c])); return builder; };
              if (key === 'insert') return async (row: any) => { tables[table]?.push(row); return { error: null }; };
              if (key === 'maybeSingle' || key === 'single') return async () => ({ data: rows()[0] ?? null, error: null });
              if (key === 'then') return (res: any, rej: any) => Promise.resolve({ data: rows(), error: null }).then(res, rej);
              return () => builder;
            },
          },
        );
        return builder;
      },
    } as any);

    const app = createProductionApp();
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server?.closeAllConnections();
    await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
    vi.unstubAllEnvs();
  });

  it('authenticates all 7 core roles via /api/auth/me and denies all 6 non-admin roles on admin-only routes', async () => {
    // Unauthenticated denied
    expect((await fetch(`${origin}/api/auth/me`)).status).toBe(401);
    expect((await fetch(`${origin}/api/development-control-center`)).status).toBe(401);

    // Every single one of the 7 core roles resolves its canonical identity on /api/auth/me
    for (const role of CORE_ROLES) {
      const meRes = await fetch(`${origin}/api/auth/me`, {
        headers: { Authorization: `Bearer ${tokens[role]}` },
      });
      expect(meRes.status, `role ${role} must authenticate on /api/auth/me`).toBe(200);
      const body = await meRes.json();
      expect(body.user.role).toBe(role);
    }

    // All 6 non-admin core roles must be denied 403 on admin-only governance endpoints
    for (const nonAdmin of CORE_ROLES.filter(r => r !== 'admin')) {
      const dccRes = await fetch(`${origin}/api/development-control-center`, {
        headers: { Authorization: `Bearer ${tokens[nonAdmin]}` },
      });
      expect(dccRes.status, `${nonAdmin} must be denied /api/development-control-center`).toBe(403);

      const recRes = await fetch(`${origin}/api/auth/admin/reconcile-accounts/preview`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokens[nonAdmin]}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(recRes.status, `${nonAdmin} must be denied account reconciliation preview`).toBe(403);
    }

    // Admin with AAL1 must be denied AAL2-gated admin endpoints
    const aal1Res = await fetch(`${origin}/api/development-control-center`, {
      headers: { Authorization: `Bearer ${tokens.admin_aal1}` },
    });
    expect(aal1Res.status).toBe(403);

    // Admin with AAL2 succeeds on /api/development-control-center
    const adminDccRes = await fetch(`${origin}/api/development-control-center`, {
      headers: { Authorization: `Bearer ${tokens.admin}` },
    });
    expect(adminDccRes.status).toBe(200);
    const dccBody = await adminDccRes.json();
    expect(dccBody.releaseTrack).toBe('TAXGUARD_MASTER_DEVELOPMENT_13_0');
    expect(Object.keys(dccBody.dimensions)).toHaveLength(10);
    expect(dccBody.releaseGates).toHaveLength(10);

    // Reserved AI agent A39 remains strictly denied to all 7 core roles
    const a39 = ALL_WORKFORCE_AGENT_SPECS.find(s => s.agent_id === 'A39');
    expect(a39).toBeDefined();
    for (const role of CORE_ROLES) {
      expect(a39!.allowed_roles).not.toContain(role);
    }
  });
});
