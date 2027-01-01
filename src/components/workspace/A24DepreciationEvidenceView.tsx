import React from 'react';
import { Alert, Badge, Card } from '../ui';
import { formatExactCents } from './A13PeriodRollforwardView';

/**
 * Detailed A24 depreciation fact-evidence contract aligned to Cloud Workforce
 * `origin/review/a24-depreciation-evidence-20270101` (`c190c14d`).
 * Kept standalone inside the workspace UI layer so it avoids conflicting with
 * `src/ai/depreciationReview.ts` until Claude integrates A24 backend logic.
 */
export interface A24EvidencePin {
  source_id: string;
  document_record_id?: string;
  document_version?: number;
  source_hash?: string;
}

export interface A24FactEvidenceRow {
  field: string;
  evidence_source_ids: string[];
  evidence_pins: A24EvidencePin[];
}

export interface A24EngineReference {
  source_id: string;
  evidence_pin: A24EvidencePin;
  basis: string;
  straight_line_cents: number;
  declining_balance_200_cents: number;
}

export interface A24EngineDeltas {
  straight_line_cents: number;
  declining_balance_200_cents: number;
}

export interface A24DetailedStructuredData {
  tax_year?: number;
  cost_basis_cents?: number;
  depreciable_basis_cents?: number;
  business_use_bps?: number | null;
  business_basis_cents?: number | null;
  fact_evidence?: A24FactEvidenceRow[];
  missing_facts?: string[];
  facts_without_evidence?: string[];
  comparison_review_blockers?: string[];
  reference_only?: boolean;
  return_use?: string;
  facts_verified?: boolean;
  rule_set_approved?: boolean;
  position_approved?: boolean;
  election_applied?: boolean;
  engine_execution_verified?: boolean;
  engine_reference?: A24EngineReference | null;
  reconciliation?: string;
  screening_minus_engine_cents?: A24EngineDeltas | null;
  first_year_options?: {
    straight_line_cents?: number;
    declining_balance_200_cents?: number;
  };
}

export interface A24EvidenceVerification {
  hasDetailedContract: boolean;
  valid: boolean;
  approvalReady: boolean;
  blockers: string[];
  unpinnedFields: string[];
  missingFacts: string[];
  factsWithoutEvidence: string[];
  businessBasisOk: boolean | null;
  engineStatus: 'NOT_PROVIDED' | 'MATCH' | 'MISMATCH' | 'INVALID';
}

const REQUIRED_FIELDS = [
  'cost_basis_cents',
  'recovery_period_years',
  'placed_in_service',
  'depreciable_basis_cents',
  'full_calendar_year',
  'half_year_convention',
  'gds_200_eligible',
  'held_at_year_end',
] as const;

const FIELD_LABELS: Record<string, string> = {
  cost_basis_cents: 'Cost basis',
  recovery_period_years: 'Recovery period (years)',
  placed_in_service: 'Placed-in-service date',
  depreciable_basis_cents: 'Depreciable basis',
  full_calendar_year: 'Full calendar year',
  half_year_convention: 'Half-year convention',
  gds_200_eligible: 'GDS 200% DB eligibility',
  held_at_year_end: 'Held at year end',
  business_use_bps: 'Business-use percentage',
};

function isValidFullPin(p: unknown): p is Required<A24EvidencePin> {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
  const rec = p as Record<string, unknown>;
  return (
    typeof rec.source_id === 'string' &&
    rec.source_id.length > 0 &&
    typeof rec.document_record_id === 'string' &&
    rec.document_record_id.length > 0 &&
    typeof rec.document_version === 'number' &&
    Number.isSafeInteger(rec.document_version) &&
    rec.document_version > 0 &&
    typeof rec.source_hash === 'string' &&
    rec.source_hash.length > 0
  );
}

function pinMatches(actual: Map<string, Required<A24EvidencePin>>, candidate: unknown, expectedId: string): boolean {
  const expected = actual.get(expectedId);
  if (!expected || !isValidFullPin(candidate)) return false;
  return (
    candidate.source_id === expected.source_id &&
    candidate.document_record_id === expected.document_record_id &&
    candidate.document_version === expected.document_version &&
    candidate.source_hash === expected.source_hash
  );
}

/**
 * Checks whether an A24 payload includes the detailed Cloud A24 fact-evidence
 * fields (`c190c14d`). Legacy MD57 (`57c47044`) advisories omit them.
 */
export function hasA24DetailedEvidenceContract(d: Readonly<Record<string, unknown>> | null | undefined): boolean {
  if (!d || typeof d !== 'object') return false;
  return (
    'fact_evidence' in d ||
    'comparison_review_blockers' in d ||
    'business_use_bps' in d ||
    'engine_reference' in d
  );
}

/**
 * Independently verifies A24 per-fact evidence pins, exact business-use basis
 * allocation (BigInt half-up rounding), non-approval invariants, and optional
 * reported engine reconciliation deltas. Fails closed on any mismatch.
 */
export function verifyA24DetailedEvidence(
  raw: Readonly<Record<string, unknown>> | null | undefined,
  pins: readonly A24EvidencePin[],
): A24EvidenceVerification {
  const hasDetailedContract = hasA24DetailedEvidenceContract(raw);
  if (!hasDetailedContract || !raw) {
    return {
      hasDetailedContract: false,
      valid: false,
      approvalReady: false,
      blockers: [],
      unpinnedFields: [],
      missingFacts: [],
      factsWithoutEvidence: [],
      businessBasisOk: null,
      engineStatus: 'NOT_PROVIDED',
    };
  }

  const d = raw as A24DetailedStructuredData;
  const blockers: string[] = Array.isArray(d.comparison_review_blockers)
    ? d.comparison_review_blockers.filter((x): x is string => typeof x === 'string')
    : [];
  const missingFacts: string[] = Array.isArray(d.missing_facts)
    ? d.missing_facts.filter((x): x is string => typeof x === 'string')
    : [];
  const factsWithoutEvidence: string[] = Array.isArray(d.facts_without_evidence)
    ? d.facts_without_evidence.filter((x): x is string => typeof x === 'string')
    : [];

  const invariantsOk =
    d.reference_only === true &&
    d.return_use === 'BLOCKED' &&
    d.facts_verified === false &&
    d.rule_set_approved === false &&
    d.position_approved === false &&
    d.election_applied === false &&
    d.engine_execution_verified === false;

  const actualPins = new Map<string, Required<A24EvidencePin>>();
  let pinsValid = Array.isArray(pins);
  if (pinsValid) {
    for (const p of pins) {
      if (!isValidFullPin(p) || actualPins.has(p.source_id)) {
        pinsValid = false;
        break;
      }
      actualPins.set(p.source_id, p);
    }
  }

  const requiredFields: string[] = [...REQUIRED_FIELDS];
  let businessBasisOk: boolean | null = null;
  if (d.business_use_bps !== undefined && d.business_use_bps !== null) {
    if (
      typeof d.business_use_bps === 'number' &&
      Number.isSafeInteger(d.business_use_bps) &&
      d.business_use_bps >= 0 &&
      d.business_use_bps <= 10000 &&
      typeof d.cost_basis_cents === 'number' &&
      Number.isSafeInteger(d.cost_basis_cents) &&
      typeof d.depreciable_basis_cents === 'number' &&
      Number.isSafeInteger(d.depreciable_basis_cents)
    ) {
      const allocated = Number((BigInt(d.cost_basis_cents) * BigInt(d.business_use_bps) + 5000n) / 10000n);
      businessBasisOk = d.business_basis_cents === allocated && d.depreciable_basis_cents <= allocated;
      requiredFields.push('business_use_bps');
    } else {
      businessBasisOk = false;
    }
  } else if (d.business_basis_cents !== undefined && d.business_basis_cents !== null) {
    businessBasisOk = false;
  }

  const unpinnedFields: string[] = [];
  const rows = Array.isArray(d.fact_evidence) ? d.fact_evidence : [];
  const seenFields = new Set<string>();
  let rowsValid = Array.isArray(d.fact_evidence);
  for (const row of rows) {
    if (
      !row ||
      typeof row !== 'object' ||
      typeof row.field !== 'string' ||
      seenFields.has(row.field) ||
      !Array.isArray(row.evidence_source_ids) ||
      !Array.isArray(row.evidence_pins) ||
      row.evidence_source_ids.length !== row.evidence_pins.length
    ) {
      rowsValid = false;
      continue;
    }
    seenFields.add(row.field);
    if (row.evidence_source_ids.length === 0) {
      unpinnedFields.push(row.field);
      continue;
    }
    const allMatch =
      new Set(row.evidence_source_ids).size === row.evidence_source_ids.length &&
      row.evidence_source_ids.every((id, idx) => typeof id === 'string' && pinMatches(actualPins, row.evidence_pins[idx], id));
    if (!allMatch) {
      unpinnedFields.push(row.field);
    }
  }
  for (const req of requiredFields) {
    if (!seenFields.has(req) && !unpinnedFields.includes(req)) {
      unpinnedFields.push(req);
    }
  }

  let engineStatus: A24EvidenceVerification['engineStatus'] = 'NOT_PROVIDED';
  if (d.engine_reference !== undefined && d.engine_reference !== null) {
    const eng = d.engine_reference;
    const straight = d.first_year_options?.straight_line_cents;
    const declining = d.first_year_options?.declining_balance_200_cents;
    if (
      eng &&
      typeof eng === 'object' &&
      typeof eng.source_id === 'string' &&
      pinMatches(actualPins, eng.evidence_pin, eng.source_id) &&
      eng.basis === 'FIRST_YEAR_HY_ADJUSTED_BASIS' &&
      typeof eng.straight_line_cents === 'number' &&
      Number.isSafeInteger(eng.straight_line_cents) &&
      typeof eng.declining_balance_200_cents === 'number' &&
      Number.isSafeInteger(eng.declining_balance_200_cents) &&
      typeof straight === 'number' &&
      typeof declining === 'number'
    ) {
      const exactMatch =
        eng.straight_line_cents === straight &&
        eng.declining_balance_200_cents === declining &&
        d.reconciliation === 'MATCH' &&
        d.screening_minus_engine_cents?.straight_line_cents === 0 &&
        d.screening_minus_engine_cents?.declining_balance_200_cents === 0;
      engineStatus = exactMatch ? 'MATCH' : 'MISMATCH';
    } else {
      engineStatus = 'INVALID';
    }
  } else if (d.reconciliation && d.reconciliation !== 'NOT_PROVIDED') {
    engineStatus = 'INVALID';
  }

  const valid =
    invariantsOk &&
    pinsValid &&
    rowsValid &&
    businessBasisOk !== false &&
    engineStatus !== 'INVALID';

  const approvalReady =
    valid &&
    blockers.length === 0 &&
    missingFacts.length === 0 &&
    factsWithoutEvidence.length === 0 &&
    unpinnedFields.length === 0 &&
    engineStatus !== 'MISMATCH';

  return {
    hasDetailedContract: true,
    valid,
    approvalReady,
    blockers,
    unpinnedFields,
    missingFacts,
    factsWithoutEvidence,
    businessBasisOk,
    engineStatus,
  };
}

/**
 * Read-only detailed fact-evidence panel for A24 depreciation comparison reviews
 * (`origin/review/a24-depreciation-evidence-20270101`). Never elects a method,
 * never authorizes filing, and clearly surfaces unpinned facts and blockers.
 */
export function A24DepreciationEvidenceView({
  structuredData,
  evidencePins,
}: {
  structuredData: Readonly<Record<string, unknown>> | null | undefined;
  evidencePins: readonly A24EvidencePin[];
}) {
  const result = verifyA24DetailedEvidence(structuredData, evidencePins);
  if (!result.hasDetailedContract || !structuredData) return null;

  const d = structuredData as A24DetailedStructuredData;
  const rows = Array.isArray(d.fact_evidence) ? d.fact_evidence : [];

  return (
    <div className="mt-3 space-y-3" data-testid="a24-detailed-evidence">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[#A9B7C8]">
          Per-Fact Evidence &amp; Reconciliation (A24)
        </h5>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={result.approvalReady ? 'info' : 'warning'}>
            {result.approvalReady ? 'Comparison Reviewable' : 'Approval Blocked'}
          </Badge>
          <Badge tone="neutral">Reference Only · Return Use Blocked</Badge>
        </div>
      </div>

      {!result.valid && (
        <Alert tone="error" title="Detailed evidence integrity check failed">
          One or more A24 safety flags, evidence pins, business-use basis allocations, or engine reference fields could not be verified. Comparison approval is blocked.
        </Alert>
      )}

      {result.valid && !result.approvalReady && (
        <Alert tone="warning" title="Fact-level review blockers remain open">
          {result.blockers.length > 0 && <span className="block">Blockers: {result.blockers.join(', ')}.</span>}
          {result.missingFacts.length > 0 && <span className="block">Missing facts: {result.missingFacts.join(', ')}.</span>}
          {result.unpinnedFields.length > 0 && (
            <span className="block">Unverified or missing evidence pins: {result.unpinnedFields.join(', ')}.</span>
          )}
          {result.engineStatus === 'MISMATCH' && (
            <span className="block">Reported engine figures do not match the reference calculation.</span>
          )}
        </Alert>
      )}

      {d.business_use_bps !== undefined && d.business_use_bps !== null && (
        <Card surface="deep" className="text-xs text-[#CBD5E1] tabular-nums">
          <span>
            Business use: <strong>{(d.business_use_bps / 100).toFixed(2)}%</strong> ({d.business_use_bps} bps)
          </span>
          {typeof d.business_basis_cents === 'number' && (
            <span className="ml-3">
              Allocated basis: <strong>{formatExactCents(d.business_basis_cents)}</strong> ({d.business_basis_cents} cents)
            </span>
          )}
          {result.businessBasisOk === false && (
            <span className="ml-3 font-semibold text-[#F87171]">Basis allocation mismatch</span>
          )}
        </Card>
      )}

      {rows.length > 0 && (
        <Card surface="elevated" className="space-y-2">
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <caption className="sr-only">A24 per-fact supporting evidence pins</caption>
              <thead className="text-left uppercase tracking-wider text-[#A9B7C8]">
                <tr>
                  <th scope="col" className="py-1.5 pr-3">Fact</th>
                  <th scope="col" className="py-1.5 pr-3">Evidence Pin</th>
                  <th scope="col" className="py-1.5 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(148,163,184,0.14)] text-[#CBD5E1]">
                {rows.map(row => {
                  const unpinned = result.unpinnedFields.includes(row.field);
                  return (
                    <tr key={row.field}>
                      <td className="py-1.5 pr-3 text-[#F8FAFC]">{FIELD_LABELS[row.field] ?? row.field}</td>
                      <td className="py-1.5 pr-3 font-mono text-[#94A3B8]">
                        {Array.isArray(row.evidence_pins) && row.evidence_pins.length > 0
                          ? row.evidence_pins
                              .map(p => `${p.source_id} · v${p.document_version ?? '?'} · ${(p.source_hash ?? '').slice(0, 10)}`)
                              .join('; ')
                          : 'None supplied'}
                      </td>
                      <td className="py-1.5 text-right whitespace-nowrap">
                        <Badge tone={unpinned ? 'error' : 'success'}>
                          {unpinned ? 'Unverified' : 'Pinned'}
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {d.engine_reference && (
        <Card surface="deep" className="text-xs text-[#CBD5E1] tabular-nums space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[#F8FAFC]">Reported Engine Reference Check</strong>
            <Badge tone={result.engineStatus === 'MATCH' ? 'success' : 'error'}>
              {result.engineStatus}
            </Badge>
          </div>
          <p>
            Source: <span className="font-mono">{d.engine_reference.source_id}</span> · Straight line:{' '}
            {formatExactCents(d.engine_reference.straight_line_cents)} · 200% DB:{' '}
            {formatExactCents(d.engine_reference.declining_balance_200_cents)}
          </p>
          {d.screening_minus_engine_cents && (
            <p className="text-[#94A3B8]">
              Delta (SL / 200% DB): {formatExactCents(d.screening_minus_engine_cents.straight_line_cents, { signed: true })} /{' '}
              {formatExactCents(d.screening_minus_engine_cents.declining_balance_200_cents, { signed: true })}
            </p>
          )}
        </Card>
      )}
    </div>
  );
}
