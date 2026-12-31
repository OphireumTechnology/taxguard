import { hasValidA09Pins, sha256Json } from './authority';
import { WorkforceError, type WorkforceAdvisoryOutput, type WorkforceCaseRecord } from './contracts';

import { A09_STAGES, collectionCategory, requirementComparisonKey } from '../../../shared/a09Review';

const validId = (v: unknown) => typeof v === 'string' && v.length <= 160 && !!v.trim() &&
    v === v.trim() && !/[\p{Cc}\p{Cf}]/u.test(v);

export function collectionSnapshot(record: WorkforceCaseRecord | null) {
  const manifest = record?.stageTwoManifest;
  if (!record || manifest === undefined) return null;
  const invalid = () => new WorkforceError('INVALID_COLLECTION_MANIFEST', 409);

  if (!validId(record.client_id) || !Number.isSafeInteger(record.tax_year) ||
      record.tax_year < 1000 || record.tax_year > 9999 || !manifest || !validId(manifest.manifestId) || !validId(record.engagement_id) ||
      manifest.engagementId !== record.engagement_id || manifest.clientId !== record.client_id ||
      manifest.taxYear !== record.tax_year || !Number.isSafeInteger(manifest.manifestVersion) ||
      manifest.manifestVersion < 1 || !Array.isArray(manifest.requirements) || manifest.requirements.length > 500) throw invalid();
  const seen = new Set<string>();
  const requirements = Array.from(manifest.requirements, row => {
    if (!row || !validId(row.requirementId) || seen.has(requirementComparisonKey(row.requirementId)) ||
        row.engagementId !== record.engagement_id || row.taxYear !== record.tax_year ||
        !['REQUIRED','CONDITIONAL','OPTIONAL','INFORMATIONAL'].includes(row.requirementLevel)) throw invalid();
    seen.add(requirementComparisonKey(row.requirementId));
    const category = collectionCategory(row.status);
    if (!category) throw invalid();
    return { requirement_id: row.requirementId, level: row.requirementLevel, status: row.status, category };
  }).sort((a,b) => a.requirement_id < b.requirement_id ? -1 : 1);
  const open = requirements.filter(row => row.level === 'REQUIRED' && row.category !== 'resolved');
  return { manifest_id: manifest.manifestId, manifest_version: manifest.manifestVersion, requirements,
    mandatory_open: open.length, outstanding_evidence: open.some(row => row.category !== 'pending') };
}

export function assertCollectionReview(
  record: WorkforceCaseRecord | null,
  advisory: WorkforceAdvisoryOutput,
) {
  const collection = collectionSnapshot(record);
  const scope = advisory?.scope;
  if (!record || !validId(record.tenant_id) || !validId(record.tax_case_id) ||
      !A09_STAGES.includes(record.active_stage) || !['ACTIVE', 'IN_REVIEW', 'READY'].includes(record.status) ||
      !collection?.requirements.length ||
      !scope || advisory.agent_id !== 'A09' || !A09_STAGES.includes(advisory.workflow_stage) ||
      advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false || !Array.isArray(advisory.evidence_pins) ||
      scope?.tenant_id !== record.tenant_id || scope.client_id !== record.client_id ||
      scope.tax_case_id !== record.tax_case_id || scope.tax_year !== record.tax_year) {
    throw new WorkforceError('COLLECTION_REVIEW_UNAVAILABLE', 409);
  }
  const status = collection.outstanding_evidence ? 'EVIDENCE_REQUIRED'
    : collection.mandatory_open ? 'REVIEW_REQUIRED' : 'ADVISORY';
  const fingerprint = sha256Json(advisory.evidence_pins);
  if (!hasValidA09Pins(advisory.evidence_pins) || advisory.status !== status ||
      sha256Json(advisory.structured_data?.collection_snapshot ?? null) !== sha256Json(collection) ||
      advisory.evidence_fingerprint !== sha256Json({ scope, collection, fingerprint })) {
    throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
  }
}
