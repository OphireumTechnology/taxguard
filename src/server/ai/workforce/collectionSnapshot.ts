import { WorkforceError, type WorkforceCaseRecord } from './contracts';

const categories = {
  missing: ['EXPECTED', 'MISSING', 'REQUESTED'],
  pending: ['UPLOADED', 'PROCESSING', 'RECEIVED', 'RECOGNIZED', 'MATCHED', 'NEEDS_REVIEW'],
  correction: ['INCOMPLETE', 'INVALID', 'REJECTED', 'WRONG_YEAR', 'WRONG_TAXPAYER', 'DUPLICATE', 'SUPERSEDED'],
  resolved: ['COLLECTION_ACCEPTED', 'SATISFIED', 'WAIVED', 'NOT_APPLICABLE'],
};

export function collectionSnapshot(record: WorkforceCaseRecord | null) {
  const manifest = record?.stageTwoManifest;
  if (!record || manifest === undefined) return null;
  const invalid = () => new WorkforceError('INVALID_COLLECTION_MANIFEST', 409);
  const validId = (v: unknown) => typeof v === 'string' && v.length <= 160 && !!v.trim() &&
    v === v.trim() && !/[\p{Cc}\p{Cf}]/u.test(v);
  if (!manifest || !validId(manifest.manifestId) || !validId(record.engagement_id) ||
      manifest.engagementId !== record.engagement_id || manifest.clientId !== record.client_id ||
      manifest.taxYear !== record.tax_year || !Number.isSafeInteger(manifest.manifestVersion) ||
      manifest.manifestVersion < 1 || !Array.isArray(manifest.requirements) || manifest.requirements.length > 500) throw invalid();
  const seen = new Set<string>();
  const requirements = Array.from(manifest.requirements, row => {
    if (!row || !validId(row.requirementId) || seen.has(row.requirementId.toLowerCase()) ||
        row.engagementId !== record.engagement_id || row.taxYear !== record.tax_year ||
        !['REQUIRED','CONDITIONAL','OPTIONAL','INFORMATIONAL'].includes(row.requirementLevel)) throw invalid();
    seen.add(row.requirementId.toLowerCase());
    const category = Object.entries(categories).find(([, statuses]) => statuses.includes(row.status))?.[0];
    if (!category) throw invalid();
    return { requirement_id: row.requirementId, level: row.requirementLevel, status: row.status, category };
  }).sort((a,b) => a.requirement_id < b.requirement_id ? -1 : 1);
  const open = requirements.filter(row => row.level === 'REQUIRED' && row.category !== 'resolved');
  return { manifest_id: manifest.manifestId, manifest_version: manifest.manifestVersion, requirements,
    mandatory_open: open.length, outstanding_evidence: open.some(row => row.category !== 'pending') };
}
