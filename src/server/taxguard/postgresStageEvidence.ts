import type { DbTransaction } from '../db/postgres';
import { sha256Hex } from '../security/authSecurity';

// Minimum persisted prerequisites for manual movement. No browser claims, provider calls or signatures.
const scoped = 'tenant_id = $1 AND client_id = $2 AND tax_year = $3';
const noNewerFact = `NOT EXISTS (SELECT 1 FROM taxguard_reviewed_facts f WHERE f.tenant_id = c.tenant_id
  AND f.client_id = c.client_id AND f.tax_year = c.tax_year AND f.certified_at > c.calculated_at)`;
const clean = "status = 'VERIFIED' AND quarantine_status = 'CLEAN'";
const predicates: Record<number, string> = {
  2: `EXISTS (SELECT 1 FROM taxguard_documents WHERE ${scoped} AND ${clean})
      AND NOT EXISTS (SELECT 1 FROM taxguard_document_requests WHERE ${scoped}
        AND required AND status NOT IN ('FULFILLED','RESOLVED','WAIVED','CANCELLED'))`,
  3: `EXISTS (SELECT 1 FROM taxguard_documents WHERE ${scoped} AND ${clean})
      AND NOT EXISTS (SELECT 1 FROM taxguard_documents WHERE ${scoped} AND NOT (${clean}))`,
  4: `EXISTS (SELECT 1 FROM taxguard_reviewed_facts WHERE ${scoped})
      AND NOT EXISTS (SELECT 1 FROM taxguard_reviewed_facts WHERE ${scoped}
        AND (status <> 'RECORDED' OR certified_by IS NULL OR certified_at IS NULL OR source_document_id IS NULL))`,
  5: `EXISTS (SELECT 1 FROM taxguard_reconciliations WHERE ${scoped})
      AND NOT EXISTS (SELECT 1 FROM taxguard_reconciliations WHERE ${scoped}
        AND (status <> 'FINALIZED' OR finalized_by IS NULL OR finalized_at IS NULL))`,
  6: `(SELECT review_status = 'APPROVED' AND signed_off_by = reviewer_uid AND reviewer_uid <> preparer_uid
        FROM taxguard_professional_reviews WHERE ${scoped} ORDER BY created_at DESC, review_id DESC LIMIT 1)`,
  7: `EXISTS (SELECT 1 FROM taxguard_journal_entries WHERE ${scoped} AND status = 'POSTED')
      AND NOT EXISTS (SELECT 1 FROM taxguard_journal_entries WHERE ${scoped} AND status = 'DRAFT')`,
  8: `EXISTS (SELECT 1 FROM taxguard_planning_scenarios WHERE ${scoped})
      AND NOT EXISTS (SELECT 1 FROM taxguard_planning_scenarios WHERE ${scoped} AND status NOT IN ('REVIEWED','WAIVED'))`,
  9: `EXISTS (SELECT 1 FROM taxguard_tax_calculations c WHERE ${scoped} AND calculation_status <> 'PROVISIONAL' AND ${noNewerFact})`,
  11: `EXISTS (SELECT 1 FROM taxguard_signature_packages WHERE ${scoped})
       AND NOT EXISTS (SELECT 1 FROM taxguard_signature_packages WHERE ${scoped}
         AND (provider_status <> 'CONFIGURED' OR status <> 'SIGNED' OR signed_at IS NULL))`,
  12: `EXISTS (SELECT 1 FROM taxguard_filing_packages WHERE ${scoped})
       AND NOT EXISTS (SELECT 1 FROM taxguard_filing_packages WHERE ${scoped}
         AND (NOT provider_configured OR transmitted_at IS NULL OR ack_received_at IS NULL
         OR ack_code IS NULL OR efile_status NOT IN ('ACKNOWLEDGED','ACCEPTED','REJECTED')))`,
  13: `EXISTS (SELECT 1 FROM taxguard_filing_packages WHERE ${scoped} AND provider_configured
         AND ack_received_at IS NOT NULL AND efile_status IN ('ACCEPTED','REJECTED'))`,
  14: `EXISTS (SELECT 1 FROM taxguard_filing_packages WHERE ${scoped} AND efile_status = 'ACCEPTED' AND ack_received_at IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM taxguard_filing_packages WHERE ${scoped} AND efile_status = 'REJECTED')
       AND NOT EXISTS (SELECT 1 FROM taxguard_monitoring_items WHERE ${scoped} AND item_type = 'NOTICE' AND status <> 'RESOLVED')`,
  15: `EXISTS (SELECT 1 FROM taxguard_monitoring_items WHERE ${scoped})
       AND NOT EXISTS (SELECT 1 FROM taxguard_monitoring_items WHERE ${scoped} AND status <> 'RESOLVED')`,
  // Inventory alone cannot prove archival custody. No storage authority has been commissioned.
  17: `EXISTS (SELECT 1 FROM taxguard_renewals WHERE tenant_id = $1 AND client_id = $2 AND prior_tax_year = $3
         AND target_tax_year = $3 + 1 AND status = 'COMMISSIONED' AND approved_by <> client_consented_by)`,
};

/** Caller holds the scoped workflow-case row lock; reservation writers hold that same lock.
 * Never invalidate an externally transmitted return or erase an ambiguous provider reservation. */
export async function requireNoExternalReservation(tx: DbTransaction, tenant: string, client: string, year: number) {
  const result = await tx.query<{ filing_locked: boolean; signature_pending: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM taxguard_filing_packages WHERE ${scoped}
       AND (transmitted_at IS NOT NULL OR manifest_json ? 'transmissionRequestId')) AS filing_locked,
       EXISTS (SELECT 1 FROM taxguard_signature_packages WHERE ${scoped} AND status = 'REQUESTING') AS signature_pending`,
    [tenant, client, year]);
  if (result.rows[0]?.filing_locked || result.rows[0]?.signature_pending) {
    throw Object.assign(new Error('An external filing or signature reservation must be reconciled before changing the return.'), {
      code: 'EXTERNAL_RETURN_RESERVATION_LOCKED', status: 409,
    });
  }
}

/** Locks the case and refuses changes to the figures of a return that has moved past approval. */
export async function requireReturnOpen(tx: DbTransaction, tenant: string, client: string, year: number) {
  const { rows } = await tx.query<{ active_stage: number }>(
    `SELECT active_stage FROM taxguard_workflow_cases WHERE ${scoped} FOR UPDATE`, [tenant, client, year]);
  if (rows[0] && rows[0].active_stage > 10) {
    throw Object.assign(new Error('The return is approved. Return the case to an earlier stage before changing its figures.'), { code: 'RETURN_LOCKED', status: 409 });
  }
  if (rows[0]) await requireNoExternalReservation(tx, tenant, client, year);
}

export async function requireStageEvidence(tx: DbTransaction, stage: number, tenant: string, client: string, year: number) {
  const args = [tenant, client, year];
  if (stage === 10) {
    const result = await tx.query(
      `SELECT a.approval_id, a.hash_seal, c.payload_json FROM taxguard_approvals a
       JOIN taxguard_tax_calculations c USING (tenant_id, client_id, tax_year)
       JOIN taxguard_workflow_cases w USING (tenant_id, client_id, tax_year)
       JOIN LATERAL (SELECT * FROM taxguard_professional_reviews
         WHERE ${scoped} AND case_id = w.case_id ORDER BY created_at DESC, review_id DESC LIMIT 1) r ON true
       WHERE a.tenant_id = $1 AND a.client_id = $2 AND a.tax_year = $3 AND a.status = 'APPROVED'
         AND a.approval_type = 'STAGE_10_FINAL_RETURN' AND a.engagement_id = w.engagement_id
         AND a.preparer_uid = w.preparer_uid AND a.reviewer_uid = w.reviewer_uid
         AND r.reviewer_uid = a.reviewer_uid AND r.preparer_uid = a.preparer_uid AND r.signed_off_by = r.reviewer_uid
         AND r.review_status = 'APPROVED' AND r.signed_off_at BETWEEN c.calculated_at AND a.approved_at
         AND c.form_type = '1040' AND c.calculation_status = 'APPROVED' AND ${noNewerFact}
       ORDER BY a.approved_at DESC LIMIT 1 FOR SHARE OF c, a`, args);
    const seal = result.rows[0];
    if (seal && seal.hash_seal === sha256Hex(`${seal.approval_id}:${client}:${year}:${JSON.stringify(seal.payload_json)}`)) return;
    throw Object.assign(new Error('A current, independently reviewed return seal is required.'), { code: 'APPROVAL_GATE_REQUIRED', status: 409 });
  }
  const sql = predicates[stage];
  const ready = Boolean(sql) && (await tx.query(`SELECT (${sql}) AS ready`, args)).rows[0]?.ready === true;
  // A signature or a filing result counts only for the return that is still approved.
  if (ready && (stage === 11 || stage === 12)) return requireStageEvidence(tx, 10, tenant, client, year);
  if (ready) return;
  throw Object.assign(new Error('Required stage evidence is unavailable.'), { code: 'STAGE_EVIDENCE_REQUIRED', status: 409 });
}
