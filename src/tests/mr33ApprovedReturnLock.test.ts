import { beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { requireStageEvidence } from '../server/taxguard/postgresStageEvidence';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { TaxCalculationEngine } from '../server/tax/taxCalculationEngine';

const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
const preparer = { actorUid: 'usr-staff-01', actorRole: 'accountant' };
let db: DbClient; let workflow: LiveWorkflowRepository; let tax: TaxCalculationEngine;

const fact = (amount: number) => workflow.addCertifiedTaxFact({ ...scope, ...preparer, category: 'wages', subcategory: 'Synthetic', description: 'Synthetic W-2', amount });
const calculate = () => tax.calculateFromCertifiedRecords({ ...scope, ...preparer, filingStatus: 'SINGLE' });
const evidence = (stage: number) => db.withTransaction(tx => requireStageEvidence(tx, stage, scope.tenantId, scope.clientId, scope.taxYear));
const moveTo = (stage: number) => db.query('UPDATE taxguard_workflow_cases SET active_stage = $1 WHERE tenant_id = $2 AND client_id = $3 AND tax_year = 2025', [stage, scope.tenantId, scope.clientId]);
const approve = async () => {
  await workflow.submitProfessionalReview({ ...scope, decision: 'APPROVED', workpaperNotes: 'Synthetic independent review.', checklist: [], reviewerUid: 'usr-reviewer-01', reviewerRole: 'reviewer' });
  return workflow.approveTaxReturn({ ...scope, attestationText: 'Synthetic taxpayer approval', actorUid: 'usr-client-01', actorRole: 'client' });
};

describe('an approved return stays the return that was approved', () => {
  beforeAll(async () => {
    db = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db); await seedDatabase(db);
    workflow = new LiveWorkflowRepository(db); tax = new TaxCalculationEngine(db);
    await workflow.getOrCreateCase(scope.tenantId, scope.clientId, scope.taxYear);
  });

  it('needs a calculation newer than every certified fact', async () => {
    await fact(50_000); await calculate();
    await evidence(9);
    await fact(1_000);
    await expect(evidence(9)).rejects.toMatchObject({ code: 'STAGE_EVIDENCE_REQUIRED' });
    await expect(approve()).rejects.toMatchObject({ code: 'CURRENT_REVIEW_REQUIRED' });
    await calculate(); await evidence(9);
  });

  it('withdraws the approval when the return is calculated again', async () => {
    await approve(); await evidence(10);
    await calculate();
    const { rows } = await db.query("SELECT status FROM taxguard_approvals WHERE tenant_id = $1 AND client_id = $2 AND status = 'APPROVED'", [scope.tenantId, scope.clientId]);
    expect(rows).toHaveLength(0);
    await expect(evidence(10)).rejects.toMatchObject({ code: 'APPROVAL_GATE_REQUIRED' });
  });

  it('refuses new facts and calculations once the case has passed approval', async () => {
    await approve(); await moveTo(11);
    await expect(calculate()).rejects.toMatchObject({ code: 'RETURN_LOCKED', status: 409 });
    await expect(fact(5)).rejects.toMatchObject({ code: 'RETURN_LOCKED', status: 409 });
    await evidence(10);
  });

  it('does not accept a signature or a filing result for a return whose approval is gone', async () => {
    await db.query("UPDATE taxguard_signature_packages SET provider_status = 'CONFIGURED', status = 'SIGNED', signed_at = NOW() WHERE client_id = $1 AND tax_year = 2025", [scope.clientId]);
    await db.query("UPDATE taxguard_filing_packages SET provider_configured = TRUE, transmitted_at = NOW(), ack_received_at = NOW(), ack_code = 'SYN', efile_status = 'ACCEPTED' WHERE client_id = $1 AND tax_year = 2025", [scope.clientId]);
    await evidence(11); await evidence(12);
    await db.query("UPDATE taxguard_approvals SET status = 'RETURNED' WHERE client_id = $1 AND tax_year = 2025", [scope.clientId]);
    await expect(evidence(11)).rejects.toMatchObject({ code: 'APPROVAL_GATE_REQUIRED' });
    await expect(evidence(12)).rejects.toMatchObject({ code: 'APPROVAL_GATE_REQUIRED' });
  });

  it('asks for a new signature after a new approval', async () => {
    await db.query('UPDATE taxguard_filing_packages SET transmitted_at = NULL WHERE client_id = $1 AND tax_year = 2025', [scope.clientId]);
    await moveTo(10); await calculate(); const renewed = await approve();
    const { rows } = await db.query('SELECT status, signed_at FROM taxguard_signature_packages WHERE client_id = $1 AND tax_year = 2025', [scope.clientId]);
    expect(rows).toEqual([{ status: 'PROVIDER_BLOCKED', signed_at: null }]);
    const filing = await db.query<{ manifest_json: any }>('SELECT manifest_json FROM taxguard_filing_packages WHERE client_id = $1 AND tax_year = 2025', [scope.clientId]);
    expect(filing.rows[0].manifest_json.hashSeal).toBe(renewed.hashSeal);
  });
});
