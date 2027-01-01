import React from 'react';
import { Alert, Badge, Card } from '../ui';
import { formatExactCents } from './A13PeriodRollforwardView';
import {
  FactEvidenceTable,
  indexValidPins,
  verifyFactEvidenceRows,
  type ScopedEvidencePin,
} from './factEvidenceSupport';

const LABELS: Record<string, string> = {
  form_941_total_wages_cents: 'Form 941 annual wages',
  form_w3_total_wages_cents: 'Form W-3 annual wages',
  form_941_withheld_cents: 'Form 941 federal withholding',
  form_w3_withheld_cents: 'Form W-3 federal withholding',
};

/**
 * Additive A25 payroll fact-evidence & offset variance panel aligned to Cloud Workforce
 * `origin/review/a25-payroll-evidence-20270101` (`063ad6fa`).
 * Returns null for legacy MD57 payloads without `annual_fact_evidence` / `review_blockers`.
 */
export function A25PayrollEvidenceView({
  structuredData,
  evidencePins,
}: {
  structuredData: Readonly<Record<string, unknown>> | null | undefined;
  evidencePins: readonly ScopedEvidencePin[];
}) {
  if (!structuredData || typeof structuredData !== 'object') return null;
  if (!('annual_fact_evidence' in structuredData) && !('review_blockers' in structuredData)) return null;

  const pinIndex = indexValidPins(evidencePins);
  const checked = verifyFactEvidenceRows(structuredData.annual_fact_evidence, pinIndex.map);
  const blockers = Array.isArray(structuredData.review_blockers)
    ? structuredData.review_blockers.filter((x): x is string => typeof x === 'string')
    : [];
  const unsupported = Array.isArray(structuredData.unsupported_quarters)
    ? structuredData.unsupported_quarters.filter((x): x is number => typeof x === 'number')
    : [];
  const missingAnnual = Array.isArray(structuredData.missing_annual_facts)
    ? structuredData.missing_annual_facts.filter((x): x is string => typeof x === 'string')
    : [];
  const overlap = structuredData.annual_sources_overlap === true;
  const offsets = structuredData.offsetting_quarter_variances === true;
  const absWithheld = typeof structuredData.observed_absolute_withholding_variance_cents === 'number' &&
    Number.isSafeInteger(structuredData.observed_absolute_withholding_variance_cents)
    ? structuredData.observed_absolute_withholding_variance_cents
    : null;
  const returnBlocked = structuredData.return_use === undefined || structuredData.return_use === 'BLOCKED';
  const safeFlags =
    structuredData.filing_authorized !== true &&
    structuredData.payment_authorized !== true &&
    structuredData.facts_verified !== true &&
    structuredData.reconciliation_verified !== true &&
    structuredData.rule_set_approved !== true &&
    returnBlocked;

  const clean = safeFlags && checked.valid && blockers.length === 0 && !overlap && unsupported.length === 0 && missingAnnual.length === 0 && checked.unpinnedFields.length === 0;

  return (
    <div className="mt-3 space-y-2" data-testid="a25-detailed-evidence">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[#A9B7C8]">
          Annual &amp; Quarterly Source Separation (A25)
        </h5>
        <Badge tone={clean ? 'info' : 'warning'}>
          {clean ? 'Sources Separated' : 'Review Required'}
        </Badge>
      </div>
      {(!safeFlags || !checked.valid) && (
        <Alert tone="error" title="Payroll evidence invariants failed">
          One or more A25 non-approval flags or annual fact evidence rows failed validation.
        </Alert>
      )}
      {safeFlags && checked.valid && !clean && (
        <Alert tone="warning" title="Payroll source-separation gaps remain open">
          {blockers.length > 0 && <span className="block">Blockers: {blockers.join(', ')}.</span>}
          {overlap && <span className="block">Annual 941 and W-3 roles share an overlapping source document.</span>}
          {unsupported.length > 0 && <span className="block">Quarters lacking separate register sources: {unsupported.map(q => `Q${q}`).join(', ')}.</span>}
          {missingAnnual.length > 0 && <span className="block">Missing annual facts: {missingAnnual.join(', ')}.</span>}
        </Alert>
      )}
      {(offsets || absWithheld !== null) && (
        <Card surface="deep" className="text-xs text-[#CBD5E1] tabular-nums">
          {absWithheld !== null && (
            <span>
              Observed absolute withholding variance: <strong>{formatExactCents(absWithheld)}</strong> ({absWithheld} cents)
            </span>
          )}
          {offsets && (
            <span className="block mt-1 font-semibold text-amber-300">
              Offsetting quarter variances detected — review each quarter individually even if net variance is zero.
            </span>
          )}
        </Card>
      )}
      <FactEvidenceTable
        caption="A25 annual payroll fact evidence pins"
        rows={checked.rows}
        unpinnedFields={checked.unpinnedFields}
        labels={LABELS}
      />
    </div>
  );
}
