import type { AICaseScope, Json } from '../../../ai/types';
import { a10ComparisonKey, validA10Principal } from '../../../shared/a10ReviewHistory';
import { sha256Json } from './authority';
import { compareAmendment } from './amendmentComparison';
import { WorkforceError, type AuthorizedDocumentEvidence, type EvidenceVersionPin, type WorkforceCaseRecord } from './contracts';

export function amendmentEvidenceStates(evidence: readonly AuthorizedDocumentEvidence[]) {
  return evidence.map(e => [e.source_id, e.document_status]).sort((a, b) => a[0].localeCompare(b[0]));
}

export function amendmentFingerprint(scope: AICaseScope, status: string, pins: readonly EvidenceVersionPin[],
  evidence: readonly AuthorizedDocumentEvidence[], data: Readonly<Record<string, Json>>) {
  return sha256Json({ scope, agent_id: 'A42', schema: 'A42-v2', case_status: status, pins,
    evidence_states: amendmentEvidenceStates(evidence), proposal_digest: sha256Json(data) });
}

export function buildAmendmentReview(scope: AICaseScope, status: WorkforceCaseRecord['status'],
  payload: Readonly<Record<string, unknown>>, evidence: readonly AuthorizedDocumentEvidence[]) {
  let comparison: ReturnType<typeof compareAmendment>;
  try { comparison = compareAmendment(payload); }
  catch { throw new WorkforceError('AMENDMENT_INVALID_INPUT', 400); }
  const { originalTax, correctedTax, varianceCents, reason, changes, steps, filing, procedure,
    originalSource, procedureSource, procedureVersion } = comparison;
  const documents = new Map<string, { source_id: string; role: string }>();
  const hashes = new Map<string, { source_id: string; role: string }>();
  function bind(id: string, version: number, role: 'original' | 'procedure' | 'change') {
    const matches = evidence.filter(e => typeof e.source_id === 'string' &&
      a10ComparisonKey(e.source_id) === a10ComparisonKey(id));
    const doc = matches[0];
    if (!validA10Principal(id) || !doc || matches.length !== 1 || doc.source_id !== id ||
        doc.document_version !== version || doc.tenant_id !== scope.tenant_id ||
        doc.client_id !== scope.client_id || doc.tax_case_id !== scope.tax_case_id ||
        doc.tax_year !== scope.tax_year || doc.document_status !== 'VERIFIED' || doc.quarantine_status !== 'CLEAN' ||
        !validA10Principal(doc.document_record_id) || !/^[a-f0-9]{64}$/.test(doc.source_hash))
      throw new WorkforceError('AMENDMENT_SOURCE_UNAVAILABLE', 403);
    const docKey = a10ComparisonKey(doc.document_record_id);
    // A single supporting document may explain multiple changed lines, but may not
    // serve as the original return or approved-procedure reference at the same time.
    for (const prior of [documents.get(docKey), hashes.get(doc.source_hash)]) {
      if (prior && (prior.role !== role || prior.source_id !== doc.source_id))
        throw new WorkforceError('AMENDMENT_SOURCE_UNAVAILABLE', 403);
    }
    documents.set(docKey, { source_id: id, role });
    hashes.set(doc.source_hash, { source_id: id, role });
    return { source_id: id, document_record_id: doc.document_record_id,
      document_version: doc.document_version, source_hash: doc.source_hash };
  }
  const original = originalSource && filing !== null ? bind(originalSource, filing, 'original') : null;
  const procedurePin = procedureSource && procedureVersion !== null ? bind(procedureSource, procedureVersion, 'procedure') : null;
  const changePins = changes.map(change => ({ line: change.line, pin: bind(change.source, change.version, 'change') }));
  const blockers: string[] = [];
  if (!original) {
    blockers.push('ORIGINAL_FILING_EVIDENCE_REQUIRED');
    if (filing !== null) steps.unshift('OBTAIN_ORIGINAL_FILING_SOURCE');
  }
  if (!changes.length) blockers.push('CHANGED_ITEMS_REQUIRED');
  if (!procedure || !procedurePin) {
    blockers.push('APPROVED_PROCEDURE_EVIDENCE_REQUIRED');
    if (procedure) steps.unshift('OBTAIN_APPROVED_PROCEDURE_SOURCE');
  }
  const ids = [...new Set([...(original ? [original.source_id] : []),
    ...changePins.map(row => row.pin.source_id), ...(procedurePin ? [procedurePin.source_id] : [])])];
  const data = {
    amendment_schema: 'A42-v2', case_status: status,
    original_filing_source_id: originalSource, original_version_matched: !!original,
    original_filing_pin: original, procedure_source_id: procedureSource, procedure_document_version: procedureVersion,
    procedure_pin: procedurePin, change_evidence: changePins,
    original_tax_cents: originalTax, corrected_tax_cents: correctedTax, net_change_cents: varianceCents,
    amendment_reason: reason, changes, steps, filing, procedure, approval_blockers: blockers,
    amendment_review_ready: blockers.length === 0, filing_evidence_states: amendmentEvidenceStates(evidence),
    // These booleans expressly distinguish metadata from substantive CPA/EA review.
    procedure_approved: false, exact_amounts_verified: false, amendment_authorized: false, amendment_filed: false,
  } satisfies Record<string, Json>;
  return { data, ids };
}

/**
 * Rebuild the candidate from stored fields and exact pins. A prior v1 advisory,
 * forged readiness flag, changed arithmetic or missing evidence cannot grant approval.
 * Only an advisory workflow proposal may be approved; no tax position or filing is authorized.
 */
export function amendmentProposalApproval(data: Readonly<Record<string, Json>>, scope: AICaseScope,
  pins: readonly EvidenceVersionPin[], live?: readonly AuthorizedDocumentEvidence[]): boolean {
  if (data.amendment_schema !== 'A42-v2' || data.amendment_review_ready !== true ||
      typeof data.case_status !== 'string' || !['ACTIVE', 'IN_REVIEW', 'READY'].includes(data.case_status) ||
      !Array.isArray(data.changes) || !Array.isArray(data.filing_evidence_states) || !pins.length) return false;
  try {
    const states = new Map<string, AuthorizedDocumentEvidence['document_status']>();
    for (const row of data.filing_evidence_states) {
      if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string' ||
          (row[1] !== 'VERIFIED' && row[1] !== 'RELEASED') || states.has(row[0])) return false;
      states.set(row[0], row[1]);
    }
    if (states.size !== pins.length || pins.some(pin => !states.has(pin.source_id))) return false;
    const evidence = live ?? pins.map(pin => ({ ...scope, ...pin,
      document_status: states.get(pin.source_id)!, quarantine_status: 'CLEAN' as const }));
    const payload = {
      original_tax_cents: data.original_tax_cents, corrected_tax_cents: data.corrected_tax_cents,
      amendment_reason: data.amendment_reason, original_filing_version: data.filing ?? undefined,
      original_filing_source_id: data.original_filing_source_id ?? undefined, procedure_id: data.procedure ?? undefined,
      procedure_source_id: data.procedure_source_id ?? undefined, procedure_document_version: data.procedure_document_version ?? undefined,
      amendment_items: data.changes.map(row => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('INVALID_AMENDMENT_ROW');
        return { line: row.line, original_cents: row.before, corrected_cents: row.after,
          source_id: row.source, document_version: row.version };
      }),
    };
    const rebuilt = buildAmendmentReview(scope, data.case_status as WorkforceCaseRecord['status'], payload, evidence).data;
    return rebuilt.amendment_review_ready && sha256Json(rebuilt) === sha256Json(data);
  } catch { return false; }
}
