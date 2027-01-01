import type { AuthorizedDocumentEvidence } from './contracts';

export const CLAIM_ROLES = ['reviewer', 'senior_reviewer', 'cpa', 'ea', 'compliance', 'admin', 'super_admin'] as const;

// Document identity can be checked mechanically. Relevance and authority require a reviewer.
export function checkClaimReferences(raw: unknown, evidence: readonly AuthorizedDocumentEvidence[] = []) {
  function invalid(): never { throw new Error('INVALID_CLAIMS'); }
  function id(value: unknown) {
    if (typeof value !== 'string' || !/^[\w.:-]{1,128}$/.test(value)) return invalid();
    return value;
  }
  function list(value: unknown): unknown[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 20) return invalid();
    return value;
  }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 100) return invalid();
  const seen = new Set<string>();
  const sources = new Map<string, AuthorizedDocumentEvidence | null>();
  for (const doc of evidence) sources.set(doc.source_id, sources.has(doc.source_id) ? null : doc);
  const results = Array.from(raw, (claim, index) => {
    if (!claim || typeof claim !== 'object' || Array.isArray(claim)) return invalid();
    if (claim.text !== undefined && (typeof claim.text !== 'string' || !claim.text.trim() || claim.text.length > 8000))
      return invalid();
    const claim_id = claim.claim_id === undefined && claim.text ? 'claim-' + (index + 1) : id(claim.claim_id);
    if (seen.has(claim_id)) return invalid();
    seen.add(claim_id);
    const refs = list(claim.evidence_source_ids).map(id);
    if (new Set(refs).size !== refs.length) return invalid();
    const citations = list(claim.authority_citations);
    for (const c of citations) if (typeof c !== 'string' || !c.trim() || c.length > 500) return invalid();
    const pins = new Map<string, { version: number; hash: string; record: string | undefined }>();
    for (const item of list(claim.evidence_pins)) {
      if (!item || typeof item !== 'object') return invalid();
      const pin = item as Record<string, unknown>;
      const key = id(pin.source_id);
      const version = pin.document_version;
      if (!refs.includes(key) || pins.has(key) || typeof version !== 'number' || !Number.isSafeInteger(version) ||
          version < 1 || typeof pin.source_hash !== 'string' || !pin.source_hash.trim() || pin.source_hash.length > 256)
        return invalid();
      const record = pin.document_record_id === undefined ? undefined : id(pin.document_record_id);
      pins.set(key, { version, hash: pin.source_hash, record });
    }
    const issues = new Set<string>();
    const matched = [];
    if (!refs.length && !citations.length) issues.add('NO_EVIDENCE_OR_AUTHORITY_CITATION');
    if (citations.length) issues.add('AUTHORITY_REVIEW_REQUIRED');
    for (const ref of refs) {
      const doc = sources.get(ref);
      const pin = pins.get(ref);
      if (!doc || doc.document_status !== 'VERIFIED' || doc.quarantine_status !== 'CLEAN' ||
          typeof doc.document_record_id !== 'string' || !doc.document_record_id.trim())
        issues.add('SOURCE_UNAVAILABLE');
      else if (!pin) issues.add('VERSION_PIN_REQUIRED');
      else if (pin.record !== undefined && pin.record !== doc.document_record_id)
        issues.add('DOCUMENT_RECORD_MISMATCH');
      else if (pin.version !== doc.document_version || pin.hash !== doc.source_hash)
        issues.add('STALE_REFERENCE');
      else matched.push({ source_id: ref, document_version: doc.document_version, source_hash: doc.source_hash,
        document_record_id: doc.document_record_id });
    }
    return { claim_id, matched, issues: [...issues] };
  });
  const unsupported = results.filter(r => r.issues.length).map(r => ({ claim_id: r.claim_id, reason: r.issues.join(', ') }));
  return { claim_results: results, unsupported_claims: unsupported, references_matched: results.length - unsupported.length,
    supported_count: 0, semantic_review_required: true };
}
