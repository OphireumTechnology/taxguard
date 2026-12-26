import type { ClientWorkforceAdvisory, ClientWorkforceScope } from '../services/aiWorkforceService';

/** A09 is defined for these stages (batch1FoundationCollection.ts): it checks what stage 2 asked the client for. */
export const A09_STAGES: readonly number[] = [3, 4];

const categories = {
  missing: ['EXPECTED', 'MISSING', 'REQUESTED'],
  pending: ['UPLOADED', 'PROCESSING', 'RECEIVED', 'RECOGNIZED', 'MATCHED', 'NEEDS_REVIEW'],
  correction: ['INCOMPLETE', 'INVALID', 'REJECTED', 'WRONG_YEAR', 'WRONG_TAXPAYER', 'DUPLICATE', 'SUPERSEDED'],
  resolved: ['COLLECTION_ACCEPTED', 'SATISFIED', 'WAIVED', 'NOT_APPLICABLE'],
};

export function collectionCategory(status: string) {
  return Object.entries(categories).find(([, statuses]) => statuses.includes(status))?.[0];
}

export function readA09Review(adv: ClientWorkforceAdvisory, scope: ClientWorkforceScope) {
  if (adv.agent_id !== 'A09' || !A09_STAGES.includes(adv.workflow_stage) || adv.human_review_required !== true ||
      adv.authoritative_mutation !== false || adv.external_submission_allowed !== false ||
      adv.scope?.tenant_id !== scope.tenant_id || adv.scope.client_id !== scope.client_id ||
      adv.scope.tax_case_id !== scope.tax_case_id || adv.scope.tax_year !== scope.tax_year) return null;
  const data = adv.structured_data?.collection_snapshot as Record<string, unknown> | undefined;
  const id = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 160 &&
    v.trim() === v && !/[\p{Cc}\p{Cf}]/u.test(v);
  if (!data || !id(data.manifest_id) || typeof data.manifest_version !== 'number' ||
      !Number.isSafeInteger(data.manifest_version) || data.manifest_version < 1 ||
      !Array.isArray(data.requirements) || data.requirements.length > 500) return null;
  const seen = new Set<string>();
  const rows: { key: string; level: string; status: string; category: string }[] = [];
  for (const row of data.requirements) {
    if (!id(row?.requirement_id) || seen.has(row.requirement_id.toLowerCase()) ||
        !['REQUIRED','CONDITIONAL','OPTIONAL','INFORMATIONAL'].includes(row.level)) return null;
    const category = collectionCategory(row.status);
    if (!category || category !== row.category) return null;
    seen.add(row.requirement_id.toLowerCase());
    rows.push({ key: row.requirement_id, level: row.level, status: row.status, category });
  }
  const open = rows.filter(r => r.level === 'REQUIRED' && r.category !== 'resolved');
  const missing = open.some(r => r.category !== 'pending');
  const status = missing ? 'EVIDENCE_REQUIRED' : open.length || !rows.length ? 'REVIEW_REQUIRED' : 'ADVISORY';
  if (open.length !== data.mandatory_open || missing !== data.outstanding_evidence || adv.status !== status) return null;
  return { version: data.manifest_version, open: open.length, rows };
}
