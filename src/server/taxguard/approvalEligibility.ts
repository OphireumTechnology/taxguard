import type { DbClient, DbTransaction } from '../db/postgres';
import { sha256Hex } from '../security/authSecurity';

export interface ApprovalEligibilityResult {
  eligible: boolean;
  code?: string;
  message?: string;
  approval?: {
    approval_id: string;
    hash_seal: string;
    preparer_uid: string;
    reviewer_uid: string;
    approved_at: string;
  };
  disputedFacts: number;
  unacceptedSources: number;
  postApprovalChanges: number;
  sealValid: boolean;
}

type Queryable = Pick<DbClient, 'query'> | Pick<DbTransaction, 'query'>;

/**
 * Authoritative Stage 10 approval eligibility evaluator (MR55 Section 7).
 * Preserves historical taxguard_approvals records immutably while computing whether
 * the latest STAGE_10_FINAL_RETURN approval remains eligible for downstream release
 * (stage progression, signature requests/callbacks, filing reservations, archival seals).
 */
export async function evaluateStage10ApprovalEligibility(
  db: Queryable,
  scope: { tenantId: string; clientId: string; taxYear: number; lockRows?: boolean },
): Promise<ApprovalEligibilityResult> {
  const args = [scope.tenantId, scope.clientId, scope.taxYear];
  const lockSql = scope.lockRows ? ' FOR SHARE OF c, a' : '';
  const rowRes = await db.query<{
    approval_id: string;
    hash_seal: string;
    preparer_uid: string;
    reviewer_uid: string;
    approved_at: string;
    payload_json: unknown;
    review_ok: boolean;
    calc_ok: boolean;
    no_newer_fact: boolean;
  }>(
    `SELECT a.approval_id, a.hash_seal, a.preparer_uid, a.reviewer_uid, a.approved_at::text AS approved_at,
            c.payload_json,
            (r.review_status = 'APPROVED' AND r.signed_off_by = r.reviewer_uid
             AND r.preparer_uid = a.preparer_uid AND r.reviewer_uid = a.reviewer_uid
             AND r.preparer_uid <> r.reviewer_uid
             AND r.signed_off_at BETWEEN c.calculated_at AND a.approved_at) AS review_ok,
            (c.form_type = '1040' AND c.calculation_status = 'APPROVED') AS calc_ok,
            NOT EXISTS (
              SELECT 1 FROM taxguard_reviewed_facts f
              WHERE f.tenant_id = c.tenant_id AND f.client_id = c.client_id
                AND f.tax_year = c.tax_year AND f.status = 'RECORDED' AND f.certified_at > c.calculated_at
            ) AS no_newer_fact
     FROM taxguard_approvals a
     JOIN taxguard_tax_calculations c USING (tenant_id, client_id, tax_year)
     JOIN taxguard_workflow_cases w USING (tenant_id, client_id, tax_year)
     JOIN LATERAL (
       SELECT * FROM taxguard_professional_reviews
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND case_id = w.case_id
       ORDER BY created_at DESC, review_id DESC LIMIT 1
     ) r ON true
     WHERE a.tenant_id = $1 AND a.client_id = $2 AND a.tax_year = $3
       AND a.status = 'APPROVED'
       AND a.approval_type = 'STAGE_10_FINAL_RETURN'
       AND a.engagement_id = w.engagement_id
       AND a.preparer_uid = w.preparer_uid
       AND a.reviewer_uid = w.reviewer_uid
       AND c.form_type = '1040'
     ORDER BY a.approved_at DESC, a.approval_id DESC
     LIMIT 1${lockSql}`,
    args,
  );

  const row = rowRes.rows[0];
  if (!row) {
    return {
      eligible: false,
      code: 'APPROVAL_GATE_REQUIRED',
      message: 'A current, independently reviewed return seal is required.',
      disputedFacts: 0,
      unacceptedSources: 0,
      postApprovalChanges: 0,
      sealValid: false,
    };
  }

  const expectedSeal = sha256Hex(`${row.approval_id}:${scope.clientId}:${scope.taxYear}:${JSON.stringify(row.payload_json)}`);
  const sealValid = row.hash_seal === expectedSeal;

  const evidenceCheck = await db.query<{
    disputed_facts: string;
    unaccepted_sources: string;
    post_approval_changes: string;
  }>(
    `SELECT
       (SELECT COUNT(*)::text FROM taxguard_reviewed_facts
        WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status = 'DISPUTED') AS disputed_facts,
       (SELECT COUNT(*)::text FROM taxguard_reviewed_facts f
        WHERE f.tenant_id = $1 AND f.client_id = $2 AND f.tax_year = $3
          AND f.status = 'RECORDED' AND f.source_document_id IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM taxguard_documents d
            WHERE d.tenant_id = f.tenant_id AND d.client_id = f.client_id
              AND d.tax_year = f.tax_year AND d.document_id = f.source_document_id
              AND (f.source_document_version IS NULL OR d.version = f.source_document_version)
              AND d.status = 'VERIFIED' AND d.quarantine_status = 'CLEAN'
          )) AS unaccepted_sources,
       (SELECT COUNT(*)::text FROM taxguard_audit_log
        WHERE tenant_id = $1 AND client_id = $2
          AND action = 'DOCUMENT_CHANGED_AFTER_APPROVAL'
          AND (details->>'taxYear' IS NULL OR details->>'taxYear' = $3::text)
          AND created_at >= $4::timestamptz) AS post_approval_changes`,
    [scope.tenantId, scope.clientId, scope.taxYear, row.approved_at],
  );

  const counts = evidenceCheck.rows[0];
  const disputedFacts = Number(counts?.disputed_facts || 0);
  const unacceptedSources = Number(counts?.unaccepted_sources || 0);
  const postApprovalChanges = Number(counts?.post_approval_changes || 0);
  const approval = {
    approval_id: row.approval_id,
    hash_seal: row.hash_seal,
    preparer_uid: row.preparer_uid,
    reviewer_uid: row.reviewer_uid,
    approved_at: row.approved_at,
  };

  if (!sealValid || !row.calc_ok || !row.review_ok || !row.no_newer_fact) {
    return {
      eligible: false,
      code: 'APPROVAL_GATE_REQUIRED',
      message: 'A current, independently reviewed return seal is required.',
      approval,
      disputedFacts,
      unacceptedSources,
      postApprovalChanges,
      sealValid,
    };
  }
  if (postApprovalChanges > 0) {
    return {
      eligible: false,
      code: 'DOCUMENT_CHANGED_AFTER_APPROVAL',
      message: 'Source evidence changed after Stage 10 approval. Renew independent review and approval before release.',
      approval,
      disputedFacts,
      unacceptedSources,
      postApprovalChanges,
      sealValid,
    };
  }
  if (disputedFacts > 0) {
    return {
      eligible: false,
      code: 'DISPUTED_FACTS_EXIST',
      message: 'Resolve disputed tax facts before downstream release.',
      approval,
      disputedFacts,
      unacceptedSources,
      postApprovalChanges,
      sealValid,
    };
  }
  if (unacceptedSources > 0) {
    return {
      eligible: false,
      code: 'SOURCE_DOCUMENT_NOT_ACCEPTED',
      message: 'All certified facts must cite an accepted, clean exact document version before downstream release.',
      approval,
      disputedFacts,
      unacceptedSources,
      postApprovalChanges,
      sealValid,
    };
  }

  return {
    eligible: true,
    approval,
    disputedFacts: 0,
    unacceptedSources: 0,
    postApprovalChanges: 0,
    sealValid: true,
  };
}

export async function requireStage10ApprovalEligible(
  db: Queryable,
  scope: { tenantId: string; clientId: string; taxYear: number; lockRows?: boolean },
) {
  const result = await evaluateStage10ApprovalEligibility(db, scope);
  if (!result.eligible || !result.approval) {
    throw Object.assign(
      new Error(result.message || 'A current, independently reviewed return seal is required.'),
      { code: result.code || 'APPROVAL_GATE_REQUIRED', status: 409 },
    );
  }
  return result.approval;
}
