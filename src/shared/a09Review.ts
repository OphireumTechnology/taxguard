import { workforceReviewerRoles, validA10Principal, a10ComparisonKey } from './a10ReviewHistory';
import { validA10DecisionTime } from './a10ReviewTime';
import type { ClientWorkforceDecision, ClientWorkforceAdvisory, ClientWorkforceScope } from '../services/aiWorkforceService';

const categories = {
  missing: ['EXPECTED', 'MISSING', 'REQUESTED'],
  pending: ['UPLOADED', 'PROCESSING', 'RECEIVED', 'RECOGNIZED', 'MATCHED', 'NEEDS_REVIEW'],
  correction: ['INCOMPLETE', 'INVALID', 'REJECTED', 'WRONG_YEAR', 'WRONG_TAXPAYER', 'DUPLICATE', 'SUPERSEDED'],
  resolved: ['COLLECTION_ACCEPTED', 'SATISFIED', 'WAIVED', 'NOT_APPLICABLE'],
};

// Compare normalized IDs only for collision detection. Preserve originals for audit.
export function requirementComparisonKey(id: string): string {
  return a10ComparisonKey(id);
}

export function collectionCategory(status: string) {
  return Object.entries(categories).find(([, statuses]) => statuses.includes(status))?.[0];
}

export function readA09Review(adv: ClientWorkforceAdvisory, scope: ClientWorkforceScope) {
  const id = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 160 &&
    v.trim() === v && !/[\p{Cc}\p{Cf}]/u.test(v);
  if (!scope || !id(scope.tenant_id) || !id(scope.client_id) || !id(scope.tax_case_id) ||
      !Number.isSafeInteger(scope.tax_year) || scope.tax_year < 1000 || scope.tax_year > 9999 ||
      !adv?.scope) return null;
  if (adv.agent_id !== 'A09' || adv.workflow_stage !== 2 || adv.human_review_required !== true ||
      adv.authoritative_mutation !== false || adv.external_submission_allowed !== false ||
      adv.scope?.tenant_id !== scope.tenant_id || adv.scope.client_id !== scope.client_id ||
      adv.scope.tax_case_id !== scope.tax_case_id || adv.scope.tax_year !== scope.tax_year) return null;
  const data = adv.structured_data?.collection_snapshot as Record<string, unknown> | undefined;
  if (!data || !id(data.manifest_id) || typeof data.manifest_version !== 'number' ||
      !Number.isSafeInteger(data.manifest_version) || data.manifest_version < 1 ||
      !Array.isArray(data.requirements) || data.requirements.length > 500) return null;
  const seen = new Set<string>();
  const rows: { key: string; level: string; status: string; category: string }[] = [];
  for (const row of data.requirements) {
    if (!id(row?.requirement_id) || seen.has(requirementComparisonKey(row.requirement_id)) ||
        !['REQUIRED','CONDITIONAL','OPTIONAL','INFORMATIONAL'].includes(row.level)) return null;
    const category = collectionCategory(row.status);
    if (!category || category !== row.category) return null;
    seen.add(requirementComparisonKey(row.requirement_id));
    rows.push({ key: row.requirement_id, level: row.level, status: row.status, category });
  }
  const open = rows.filter(r => r.level === 'REQUIRED' && r.category !== 'resolved');
  const counts = {
    missing: open.filter(r => r.category === 'missing').length,
    correction: open.filter(r => r.category === 'correction').length,
    pending: open.filter(r => r.category === 'pending').length,
  };
  const missing = counts.missing + counts.correction > 0;
  const status = missing ? 'EVIDENCE_REQUIRED' : open.length || !rows.length ? 'REVIEW_REQUIRED' : 'ADVISORY';
  if (open.length !== data.mandatory_open || missing !== data.outstanding_evidence || adv.status !== status) return null;
  return { version: data.manifest_version, open: open.length, counts, rows };
}

export function confirmsWorkforceDecision(
  agent: 'A09' | 'A34',
  receipt: (ClientWorkforceDecision & Partial<ClientWorkforceScope & { bound_evidence_fingerprint: string; authoritative_mutation: boolean }>) | undefined,
  advisory: Partial<Pick<ClientWorkforceAdvisory, 'requested_by' | 'permitted_decisions' | 'required_reviewer_role'>> & Pick<ClientWorkforceAdvisory, 'advisory_id' | 'scope' | 'created_at' | 'evidence_fingerprint'>,
  decision: string,
  rationale: string,
): boolean {
  if (!receipt || receipt.agent_id !== agent || !advisory?.scope) return false;
  const roles: readonly string[] = agent === 'A09' ? workforceReviewerRoles : ['reviewer', 'senior_reviewer', 'cpa', 'ea'];
  if (
    receipt.authoritative_mutation !== false || advisory.required_reviewer_role !== 'REVIEWER' ||
    !validA10Principal(advisory.requested_by) || !validA10Principal(receipt.reviewer_uid) ||
    a10ComparisonKey(advisory.requested_by) === a10ComparisonKey(receipt.reviewer_uid) ||
    !roles.includes(receipt.reviewer_role) ||
    !Array.isArray(advisory.permitted_decisions) || !advisory.permitted_decisions.includes(decision) ||
    (agent === 'A34' && !['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'REJECT_PROPOSAL'].includes(decision))
  ) return false;
  return receipt.advisory_id === advisory.advisory_id &&
    receipt.tenant_id === advisory.scope.tenant_id && receipt.synthetic_staging_gate_used === false &&
    receipt.client_id === advisory.scope.client_id && receipt.tax_case_id === advisory.scope.tax_case_id &&
    receipt.tax_year === advisory.scope.tax_year && !!advisory.evidence_fingerprint &&
    receipt.bound_evidence_fingerprint === advisory.evidence_fingerprint &&
    receipt.decision === decision && receipt.rationale === rationale &&
    [receipt.decision_id, receipt.reviewer_uid, receipt.reviewer_role].every(
      value => typeof value === 'string' && value.trim().length > 0
    ) && validA10DecisionTime(advisory.created_at, receipt.recorded_at);
}

// Preserve the original A09-only call signature.
export const confirmsA09Decision = confirmsWorkforceDecision.bind(null, 'A09');
