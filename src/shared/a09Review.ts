import { prepareWorkforceRationale, workforceReviewerRoles, validA10Principal, a10ComparisonKey } from './a10ReviewHistory';
import { validA10DecisionTime } from './a10ReviewTime';
import type { ClientWorkforceDecision, ClientWorkforceAdvisory, ClientWorkforceScope } from '../services/aiWorkforceService';

/** A09 is defined for these stages (batch1FoundationCollection.ts): it checks what stage 2 asked the client for. */
export const A09_STAGES: readonly number[] = [3, 4];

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
  if (adv.agent_id !== 'A09' || !A09_STAGES.includes(adv.workflow_stage) || adv.human_review_required !== true ||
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

function matchesReviewVersions(pins: ClientWorkforceAdvisory['evidence_pins'] | undefined, versions: unknown) {
  // Older projections omit both lists. Never accept a one-sided omission.
  if (pins === undefined && versions === undefined) return true;
  if (!Array.isArray(pins) || pins.length > 50 || !Array.isArray(versions) ||
      versions.length !== pins.length) return false;
  const pending = new Map<string, typeof pins[number]>();
  const documents = new Map<string, typeof pins[number]>();
  for (const pin of pins) {
    if (!validA10Principal(pin?.source_id) || !validA10Principal(pin.document_record_id) ||
        !Number.isSafeInteger(pin.document_version) || pin.document_version < 1 ||
        typeof pin.source_hash !== 'string' || !/^[a-f0-9]{64}$/.test(pin.source_hash)) return false;
    const key = a10ComparisonKey(pin.source_id);
    if (pending.has(key)) return false;
    const document = a10ComparisonKey(pin.document_record_id);
    const previous = documents.get(document);
    if (previous && (previous.document_version !== pin.document_version ||
        previous.source_hash !== pin.source_hash)) return false;
    documents.set(document, pin);
    pending.set(key, pin);
  }
  for (const version of versions) {
    if (!validA10Principal(version?.source_id)) return false;
    const key = a10ComparisonKey(version.source_id);
    const pin = pending.get(key);
    if (!pin || pin.source_id !== version.source_id || pin.document_record_id !== version.document_record_id ||
        pin.document_version !== version.document_version || pin.source_hash !== version.source_hash) return false;
    pending.delete(key);
  }
  return pending.size === 0;
}

// A narrowed advisory may remove actions but cannot extend the dispatcher policy.
const collectionActions = new Set(['ACKNOWLEDGE', 'DISMISS', 'RETURN_FOR_CORRECTION']);

export function confirmsWorkforceDecision(
  agent: 'A09' | 'A34',
  receipt: (ClientWorkforceDecision & Partial<ClientWorkforceScope & { bound_evidence_versions: unknown; bound_evidence_fingerprint: string; authoritative_mutation: boolean }>) | undefined,
  advisory: Partial<Pick<ClientWorkforceAdvisory, 'evidence_pins' | 'requested_by' | 'permitted_decisions' | 'required_reviewer_role'>> & Pick<ClientWorkforceAdvisory, 'advisory_id' | 'scope' | 'created_at' | 'evidence_fingerprint'>,
  decision: string,
  rationale: string,
): boolean {
  if (!receipt || receipt.agent_id !== agent || !advisory?.scope) return false;
  if (!matchesReviewVersions(advisory.evidence_pins, receipt.bound_evidence_versions)) return false;
  const prepared = prepareWorkforceRationale(agent, rationale);
  if (!prepared || receipt.rationale !== prepared ||
      !validA10Principal(advisory.advisory_id) || !validA10Principal(receipt.decision_id)) return false;
  const roles: readonly string[] = agent === 'A09' ? workforceReviewerRoles : ['reviewer', 'senior_reviewer', 'cpa', 'ea'];
  if (
    receipt.authoritative_mutation !== false || advisory.required_reviewer_role !== 'REVIEWER' ||
    !validA10Principal(advisory.requested_by) || !validA10Principal(receipt.reviewer_uid) ||
    a10ComparisonKey(advisory.requested_by) === a10ComparisonKey(receipt.reviewer_uid) ||
    !roles.includes(receipt.reviewer_role) ||
    !Array.isArray(advisory.permitted_decisions) || !advisory.permitted_decisions.includes(decision) ||
    (agent === 'A09' && (
      advisory.permitted_decisions.length > collectionActions.size ||
      new Set(advisory.permitted_decisions).size !== advisory.permitted_decisions.length ||
      !advisory.permitted_decisions.every(action => collectionActions.has(action))
    )) ||
    (agent === 'A34' && !['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'REJECT_PROPOSAL'].includes(decision))
  ) return false;
  return receipt.advisory_id === advisory.advisory_id &&
    receipt.tenant_id === advisory.scope.tenant_id && receipt.synthetic_staging_gate_used === false &&
    receipt.client_id === advisory.scope.client_id && receipt.tax_case_id === advisory.scope.tax_case_id &&
    receipt.tax_year === advisory.scope.tax_year && !!advisory.evidence_fingerprint &&
    receipt.bound_evidence_fingerprint === advisory.evidence_fingerprint &&
    receipt.decision === decision && validA10DecisionTime(advisory.created_at, receipt.recorded_at);
}

// Preserve the original A09-only call signature.
export const confirmsA09Decision = confirmsWorkforceDecision.bind(null, 'A09');
