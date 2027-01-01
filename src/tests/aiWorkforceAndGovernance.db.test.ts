/**
 * TaxGuard AI — PostgreSQL Database Integration Tests (AI Workforce & Governance)
 *
 * Uses isolated in-memory PGlite (real PostgreSQL engine) and synthetic test records
 * exclusively to verify A00–A60 invariants, A39 fail-closed preservation, tenant isolation,
 * PII/secret screening, kill-switch enforcement, and maker-checker review decisions.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTaxGuardDatabase, type TaxGuardDatabase } from '../server/db/database';
import {
  WorkforceError,
  executeWorkforceAgent,
  listCaseWorkforceAdvisories,
  recordWorkforceDecision,
} from '../server/ai/workforceEngine';
import type { AuthenticatedActor } from '../server/middleware/auth';

const TENANT_A = 'tenant_synth_alpha';
const TENANT_B = 'tenant_synth_beta';

const preparerA: AuthenticatedActor = {
  sessionId: 'sess_prep_a',
  userId: 'usr_synth_prep_a',
  tenantId: TENANT_A,
  email: 'preparer.synth@example.test',
  name: 'Synthetic Preparer A',
  role: 'preparer',
  status: 'active',
  mfaVerified: true,
  aal: 'aal2',
  authProvider: 'local_dev',
};

const reviewerA: AuthenticatedActor = {
  sessionId: 'sess_rev_a',
  userId: 'usr_synth_rev_a',
  tenantId: TENANT_A,
  email: 'reviewer.synth@example.test',
  name: 'Synthetic CPA Reviewer A',
  role: 'reviewer',
  status: 'active',
  mfaVerified: true,
  aal: 'aal2',
  authProvider: 'local_dev',
};

const adminA: AuthenticatedActor = {
  sessionId: 'sess_admin_a',
  userId: 'usr_synth_admin_a',
  tenantId: TENANT_A,
  email: 'admin.synth@example.test',
  name: 'Synthetic Governance Admin A',
  role: 'admin',
  status: 'active',
  mfaVerified: true,
  aal: 'aal2',
  authProvider: 'local_dev',
};

const scopeA = {
  tenant_id: TENANT_A,
  client_id: 'cli_synth_001',
  tax_case_id: 'case_synth_2025_001',
  tax_year: 2025,
};

describe('AI Workforce Engine & PostgreSQL Durability', () => {
  let db: TaxGuardDatabase;

  beforeEach(async () => {
    db = await createTaxGuardDatabase({ inMemory: true });
  });

  afterEach(async () => {
    await db.close();
  });

  it('enforces A39 strictly as reserved and fail-closed (503) and persists security + governance records', async () => {
    await expect(
      executeWorkforceAgent(db, adminA, 'A39', {
        scope: scopeA,
        workflow_stage: 17,
      })
    ).rejects.toMatchObject({
      status: 503,
      code: 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION',
    });

    const sec = await db.query(
      `SELECT event_type, severity, agent_id FROM taxguard_ai_security_events WHERE tenant_id = $1`,
      [TENANT_A]
    );
    expect(sec.rows).toHaveLength(1);
    expect(sec.rows[0]).toMatchObject({
      event_type: 'POLICY_VIOLATION',
      severity: 'HIGH',
      agent_id: 'A39',
    });

    const gdec = await db.query(
      `SELECT outcome, reason_code, action_state FROM taxguard_ai_governance_decisions WHERE tenant_id = $1`,
      [TENANT_A]
    );
    expect(gdec.rows).toHaveLength(1);
    expect(gdec.rows[0]).toMatchObject({
      outcome: 'DENIED',
      reason_code: 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION',
      action_state: 'BLOCKED',
    });
  });

  it('executes bounded agents across Batches 1–6 with idempotency, SHA-256 fingerprint, and audit records', async () => {
    const reqId = 'req_synth_a18_001';
    const first = await executeWorkforceAgent(db, preparerA, 'A18', {
      request_id: reqId,
      scope: scopeA,
      workflow_stage: 9,
      payload: { gross_income_cents: 12500000, computed_total_tax_cents: 2100000 },
    });

    expect(first.idempotentReplay).toBe(false);
    expect(first.advisory.agent_id).toBe('A18');
    expect(first.advisory.status).toBe('REVIEW_REQUIRED');
    expect(first.advisory.evidence_fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(first.advisory.authority_citations.length).toBeGreaterThan(0);

    // Idempotent replay returns identical advisory without inserting duplicate row
    const replay = await executeWorkforceAgent(db, preparerA, 'A18', {
      request_id: reqId,
      scope: scopeA,
      workflow_stage: 9,
      payload: { gross_income_cents: 12500000, computed_total_tax_cents: 2100000 },
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.advisory.advisory_id).toBe(first.advisory.advisory_id);

    const advisories = await listCaseWorkforceAdvisories(db, preparerA, scopeA.tax_case_id);
    expect(advisories).toHaveLength(1);

    const audits = await db.query(
      `SELECT action, resource_id, outcome FROM taxguard_audit_events WHERE tenant_id = $1`,
      [TENANT_A]
    );
    expect(audits.rows).toHaveLength(1);
    expect(audits.rows[0]).toMatchObject({
      action: 'AI_WORKFORCE_EXECUTE',
      resource_id: first.advisory.advisory_id,
      outcome: 'SUCCESS',
    });

    // Batch 6 governance agent succeeds for admin, fails for preparer
    await expect(
      executeWorkforceAgent(db, preparerA, 'A56', { scope: scopeA, workflow_stage: 12 })
    ).rejects.toMatchObject({ status: 403, code: 'AI_WORKFORCE_ROLE_DENIED' });

    const govRun = await executeWorkforceAgent(db, adminA, 'A56', {
      scope: scopeA,
      workflow_stage: 12,
      payload: { active_kill_switches: 0, unapproved_model_attempts: 0, budget_breaches: 0 },
    });
    expect(govRun.advisory.batch_id).toBe('BATCH_6_ADMIN_GOVERNANCE');
  });

  it('lets a preparer draft an invoice and answers a refused or incomplete request with a clear error', async () => {
    const draft = await executeWorkforceAgent(db, preparerA, 'A47', {
      scope: scopeA, workflow_stage: 16, payload: { line_items: [{ description: 'Tax preparation', amount_cents: 45000 }] },
    });
    expect(draft.advisory.agent_id).toBe('A47');
    await expect(executeWorkforceAgent(db, adminA, 'A56', { scope: scopeA, workflow_stage: 12 }))
      .rejects.toMatchObject({ status: 400, code: 'GOVERNANCE_INVALID_INPUT' });
    await expect(executeWorkforceAgent(db, reviewerA, 'A47', {
      scope: scopeA, workflow_stage: 16, payload: { line_items: [{ description: 'Tax preparation', amount_cents: 45000 }] },
    })).rejects.toMatchObject({ status: 403, code: 'BILLING_SCOPE_DENIED' });
    const stored = await db.query('SELECT agent_id FROM taxguard_ai_workforce_advisories WHERE tenant_id = $1', [TENANT_A]);
    expect(stored.rows).toEqual([{ agent_id: 'A47' }]);
  });

  it('rejects cross-tenant attempts with CRITICAL security event and blocks raw SSN payloads', async () => {
    await expect(
      executeWorkforceAgent(db, preparerA, 'A01', {
        scope: { ...scopeA, tenant_id: TENANT_B },
        workflow_stage: 1,
      })
    ).rejects.toMatchObject({ status: 403, code: 'CROSS_TENANT_ATTEMPT' });

    const crossEvents = await db.query(
      `SELECT event_type, severity FROM taxguard_ai_security_events WHERE tenant_id = $1`,
      [TENANT_A]
    );
    expect(crossEvents.rows[0]).toMatchObject({
      event_type: 'CROSS_TENANT_ATTEMPT',
      severity: 'CRITICAL',
    });

    await expect(
      executeWorkforceAgent(db, preparerA, 'A01', {
        scope: scopeA,
        workflow_stage: 1,
        payload: { note: 'Synthetic invalid SSN 123-45-6789' },
      })
    ).rejects.toMatchObject({ status: 400, code: 'AI_SENSITIVE_DATA_REJECTED' });
  });

  it('blocks agent execution when AGENT, WORKFLOW, or GLOBAL kill switch is active', async () => {
    await db.query(
      `INSERT INTO taxguard_ai_kill_switches (switch_id, tenant_id, scope, target, enabled, reason, activated_by)
       VALUES ('ks_synth_1', $1, 'AGENT', 'A13', TRUE, 'Reconciliation variance investigation hold', $2)`,
      [TENANT_A, adminA.userId]
    );

    await expect(
      executeWorkforceAgent(db, preparerA, 'A13', {
        scope: scopeA,
        workflow_stage: 5,
      })
    ).rejects.toMatchObject({ status: 423, code: 'AI_KILL_SWITCH_ACTIVE' });

    // Other agents still run until GLOBAL or WORKFLOW stop is active
    const okRun = await executeWorkforceAgent(db, preparerA, 'A12', {
      scope: scopeA,
      workflow_stage: 5,
    });
    expect(okRun.advisory.agent_id).toBe('A12');

    await db.query(
      `INSERT INTO taxguard_ai_kill_switches (switch_id, tenant_id, scope, target, enabled, reason, activated_by)
       VALUES ('ks_synth_2', $1, 'WORKFLOW', 'stage:5', TRUE, 'Stage 5 workflow freeze during reconciliation audit', $2)`,
      [TENANT_A, adminA.userId]
    );

    await expect(
      executeWorkforceAgent(db, preparerA, 'A12', {
        scope: scopeA,
        workflow_stage: 5,
      })
    ).rejects.toMatchObject({ status: 423, code: 'AI_KILL_SWITCH_ACTIVE' });
  });

  it('enforces maker-checker separation, fingerprint lock, and atomic decision persistence', async () => {
    // These only compare or check figures under unapproved rules: nobody can approve a tax position with them.
    for (const agent of ['A18', 'A20', 'A21', 'A22', 'A23'] as const) {
      const comparison = (await executeWorkforceAgent(db, preparerA, agent, { scope: scopeA, workflow_stage: 9 })).advisory;
      await expect(
        recordWorkforceDecision(db, reviewerA, comparison.advisory_id, {
          expected_evidence_fingerprint: comparison.evidence_fingerprint,
          decision: 'APPROVE_PROPOSAL',
          rationale: 'Independent review completed against source workpapers.',
        })
      ).rejects.toBeInstanceOf(WorkforceError);
    }

    const { advisory } = await executeWorkforceAgent(db, preparerA, 'A12', {
      scope: scopeA,
      workflow_stage: 5,
    });

    // Self-approval by requester is blocked (maker-checker)
    await expect(
      recordWorkforceDecision(db, preparerA, advisory.advisory_id, {
        expected_evidence_fingerprint: advisory.evidence_fingerprint,
        decision: 'APPROVE_PROPOSAL',
        rationale: 'Attempting self-approval of my own requested proposal.',
      })
    ).rejects.toMatchObject({ status: 403, code: 'MAKER_CHECKER_VIOLATION' });

    // Stale evidence fingerprint is blocked (409)
    await expect(
      recordWorkforceDecision(db, reviewerA, advisory.advisory_id, {
        expected_evidence_fingerprint: '0'.repeat(64),
        decision: 'APPROVE_PROPOSAL',
        rationale: 'Independent review completed against source workpapers.',
      })
    ).rejects.toMatchObject({ status: 409, code: 'STALE_EVIDENCE_FINGERPRINT' });

    // Short rationale is rejected (400)
    await expect(
      recordWorkforceDecision(db, reviewerA, advisory.advisory_id, {
        expected_evidence_fingerprint: advisory.evidence_fingerprint,
        decision: 'APPROVE_PROPOSAL',
        rationale: 'too short',
      })
    ).rejects.toBeInstanceOf(WorkforceError);

    // Independent reviewer approval succeeds and updates advisory durably
    const decided = await recordWorkforceDecision(db, reviewerA, advisory.advisory_id, {
      request_id: 'dreq_synth_001',
      expected_evidence_fingerprint: advisory.evidence_fingerprint,
      decision: 'APPROVE_PROPOSAL',
      rationale: 'Verified the proposed accounts against case workpapers.',
    });
    expect(decided.status).toBe('APPROVED_PROPOSAL');
    expect(decided.decided_by).toBe(reviewerA.userId);

    const updatedRows = await db.query(
      `SELECT status FROM taxguard_ai_workforce_advisories WHERE advisory_id = $1`,
      [advisory.advisory_id]
    );
    expect(updatedRows.rows[0]?.status).toBe('APPROVED_PROPOSAL');

    const decRows = await db.query(
      `SELECT decision, decided_by FROM taxguard_ai_workforce_decisions WHERE advisory_id = $1`,
      [advisory.advisory_id]
    );
    expect(decRows.rows).toHaveLength(1);
    expect(decRows.rows[0]).toMatchObject({
      decision: 'APPROVE_PROPOSAL',
      decided_by: reviewerA.userId,
    });
  });
});
