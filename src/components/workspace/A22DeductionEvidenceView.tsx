import React from 'react';
import { Alert, Badge } from '../ui';
import {
  FactEvidenceTable,
  indexValidPins,
  verifyFactEvidenceRows,
  type ScopedEvidencePin,
} from './factEvidenceSupport';

const LABELS: Record<string, string> = {
  filing_status: 'Filing status',
  salt_magi_cents: 'SALT MAGI',
  state_local_tax_paid_cents: 'State & local tax paid',
  mortgage_interest_cents: 'Mortgage interest',
  charitable_contributions_cents: 'Charitable contributions',
};

/**
 * Additive A22 per-fact evidence panel aligned to Cloud Workforce
 * `origin/review/a22-deduction-evidence-20270101` (`c051a54f`).
 * Returns null for legacy MD57 payloads without `fact_evidence` / `missing_facts`.
 */
export function A22DeductionEvidenceView({
  structuredData,
  evidencePins,
}: {
  structuredData: Readonly<Record<string, unknown>> | null | undefined;
  evidencePins: readonly ScopedEvidencePin[];
}) {
  if (!structuredData || typeof structuredData !== 'object') return null;
  if (!('fact_evidence' in structuredData) && !('missing_facts' in structuredData)) return null;

  const pinIndex = indexValidPins(evidencePins);
  const checked = verifyFactEvidenceRows(structuredData.fact_evidence, pinIndex.map);
  const missingFacts = Array.isArray(structuredData.missing_facts)
    ? structuredData.missing_facts.filter((x): x is string => typeof x === 'string')
    : [];
  const withoutEvidence = Array.isArray(structuredData.facts_without_evidence)
    ? structuredData.facts_without_evidence.filter((x): x is string => typeof x === 'string')
    : [];
  const clean = pinIndex.valid && checked.valid && checked.unpinnedFields.length === 0 && missingFacts.length === 0 && withoutEvidence.length === 0;

  return (
    <div className="mt-3 space-y-2" data-testid="a22-detailed-evidence">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[#A9B7C8]">
          Deduction Evidence Pins (A22)
        </h5>
        <Badge tone={clean ? 'info' : 'warning'}>
          {clean ? 'Evidence Linked' : 'Evidence Review Required'}
        </Badge>
      </div>
      {(!pinIndex.valid || !checked.valid) && (
        <Alert tone="error" title="Deduction evidence pins could not be verified">
          One or more A22 evidence references failed version/hash verification.
        </Alert>
      )}
      {pinIndex.valid && checked.valid && !clean && (
        <Alert tone="warning" title="Substantiation gaps remain open">
          {missingFacts.length > 0 && <span className="block">Missing facts: {missingFacts.join(', ')}.</span>}
          {checked.unpinnedFields.length > 0 && (
            <span className="block">Unpinned facts: {checked.unpinnedFields.join(', ')}.</span>
          )}
        </Alert>
      )}
      <FactEvidenceTable
        caption="A22 deduction per-fact evidence pins"
        rows={checked.rows}
        unpinnedFields={checked.unpinnedFields}
        labels={LABELS}
      />
    </div>
  );
}
