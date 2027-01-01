import type { AICaseScope } from '../../../ai/types';
import { validA10Principal } from '../../../shared/a10ReviewHistory';
import { a10ReviewConflict, detectStaleEvidence, sha256Json } from './authority';
import type { AuthorizedDocumentEvidence, PreparationFacts, WorkforceCaseRecord, WorkforceEnvironment, WorkforceStore } from './contracts';

export type A38ReadinessProof = { advisory_id: string; decision_id: string; evidence_fingerprint: string };

export function completeFilingFacts(facts: PreparationFacts | undefined): boolean {
  const r = facts?.returns;
  return facts?.open_points === 0 && facts.serious_diagnostics === 0 && !!r &&
    Number.isSafeInteger(r.current) && r.current > 0 &&
    [r.approved, r.quality_passed, r.authorized, r.released, r.signed].every(n => n === r.current);
}

export function a38EvidenceStates(evidence: readonly AuthorizedDocumentEvidence[]) {
  return evidence.map(e => [e.source_id, e.document_status]).sort((a, b) => a[0].localeCompare(b[0]));
}

function sameScope(a: AICaseScope, b: AICaseScope) {
  return a.tenant_id === b.tenant_id && a.client_id === b.client_id &&
    a.tax_case_id === b.tax_case_id && a.tax_year === b.tax_year;
}

// A38's package reference must be the exact final return artifact named in the
// latest A37 advisory. Other package artifacts need an explicit binding contract.
// Acknowledgement remains metadata review, never an electronic signature or filing authorization.
export async function loadA38ReadinessProof(
  env: WorkforceEnvironment, store: WorkforceStore, scope: AICaseScope, record: WorkforceCaseRecord | null,
  source: unknown, version: unknown,
): Promise<A38ReadinessProof | null> {
  if (!record || !sameScope(record, scope) || record.status !== 'READY' ||
      !completeFilingFacts(record.preparationFacts) || !validA10Principal(source) ||
      typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1) return null;
  const rows = await store.listCaseAdvisories(scope.tenant_id, scope.tax_case_id, 'A37');
  if (rows.some(a => !sameScope(a.scope, scope) || a.agent_id !== 'A37')) return null;
  const latest = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.advisory_id.localeCompare(a.advisory_id))[0];
  if (!latest || latest.status !== 'ADVISORY' || ![16, 17].includes(latest.workflow_stage) ||
      latest.required_reviewer_role !== 'CPA_EA' || latest.human_review_required !== true ||
      !/^[a-f0-9]{64}$/.test(latest.evidence_fingerprint) || latest.authoritative_mutation !== false ||
      latest.external_submission_allowed !== false || !validA10Principal(latest.advisory_id)) return null;
  const d = latest.structured_data;
  if (d.recorded_case_status !== 'READY' || d.recorded_filing_counts_complete !== true ||
      d.filing_authorized !== false || d.filing_transmitted !== false ||
      sha256Json(d.recorded_case_facts ?? null) !== sha256Json(record.preparationFacts) ||
      !Array.isArray(d.unmet_gates) || d.unmet_gates.length !== 0 ||
      !d.checks || typeof d.checks !== 'object' || Array.isArray(d.checks) ||
      Object.values(d.checks).some(v => v !== true)) return null;
  const checks = d.checks;
  for (const key of ['form_8879_signed', 'cpa_release_recorded', 'zero_blocking_diagnostics',
    'filing_authorization_confirmed', 'package_validated', 'evidence_supplied', 'versions_match',
    'zero_open_points', 'recorded_return_counts_available', 'recorded_current_returns_approved',
    'recorded_current_returns_quality_passed', 'recorded_current_returns_authorized',
    'recorded_current_returns_released', 'recorded_current_returns_signed', 'filing_evidence_pins_complete',
    'case_ready', 'return_version_current']) {
    if (checks[key] !== true) return null;
  }
  const pins = latest.evidence_pins;
  const evidenceRows = d.evidence_records;
  if (!Array.isArray(evidenceRows) || evidenceRows.length !== 5 || pins.length < 5) return null;
  const kinds = new Set<string>();
  const sourceIds = new Set<string>();
  const documents = new Set<string>();
  for (const row of evidenceRows) {
    if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.kind !== 'string' ||
        !['return', 'signature', 'release', 'authorization', 'validation'].includes(row.kind) || kinds.has(row.kind) ||
        typeof row.source_id !== 'string' || sourceIds.has(row.source_id) ||
        typeof row.document_record_id !== 'string' || documents.has(row.document_record_id) ||
        row.return_version !== version ||
        !pins.some(pin => pin.source_id === row.source_id && pin.document_record_id === row.document_record_id &&
          pin.document_version === row.document_version && pin.source_hash === row.source_hash)) return null;
    kinds.add(row.kind); sourceIds.add(row.source_id); documents.add(row.document_record_id);
    if (row.kind === 'return' && (row.source_id !== source || row.document_version !== version)) return null;
  }
  const current = await env.loadEvidence(scope.tenant_id, scope, pins.map(p => p.source_id));
  if (detectStaleEvidence(pins, current, scope).stale ||
      current.some(e => e.document_status !== 'VERIFIED') ||
      sha256Json(a38EvidenceStates(current)) !== sha256Json(d.filing_evidence_states ?? null)) return null;
  const decisions = await store.listAdvisoryDecisions(scope.tenant_id, latest.advisory_id);
  if (decisions.length !== 1) return null;
  const ack = decisions[0];
  if (!sameScope(ack, scope) || ack.agent_id !== 'A37' || ack.advisory_id !== latest.advisory_id ||
      ack.recorded_at < latest.created_at || ack.decision !== 'ACKNOWLEDGE' || !['cpa', 'ea'].includes(ack.reviewer_role) ||
      ack.synthetic_staging_gate_used !== false || ack.authoritative_mutation !== false ||
      !validA10Principal(ack.reviewer_uid) || !validA10Principal(ack.decision_id) ||
      [latest.requested_by, record.preparer_uid, record.client_uid].some(uid =>
        !validA10Principal(uid) || a10ReviewConflict(uid, ack.reviewer_uid)) ||
      ack.bound_evidence_fingerprint !== latest.evidence_fingerprint ||
      sha256Json(ack.bound_evidence_versions) !== sha256Json(pins)) return null;
  return { advisory_id: latest.advisory_id, decision_id: ack.decision_id, evidence_fingerprint: latest.evidence_fingerprint };
}
