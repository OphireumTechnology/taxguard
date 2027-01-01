import React from 'react';
import { Alert, Badge, Card } from '../ui';
import { formatExactCents } from './A13PeriodRollforwardView';
import {
  FactEvidenceTable,
  indexValidPins,
  pinMatchesMap,
  verifyFactEvidenceRows,
  type ScopedEvidencePin,
} from './factEvidenceSupport';

const LABELS: Record<string, string> = {
  filing_status: 'Filing status',
  credit_magi_cents: 'Credit MAGI',
  qualifying_children_under_17: 'Qualifying children (<17)',
  other_qualifying_dependents: 'Other qualifying dependents',
};

/**
 * Additive A23 per-fact evidence & engine reconciliation panel aligned to Cloud Workforce
 * `origin/review/a23-credit-evidence-20270101` (`14a0a78b`).
 * Returns null for legacy MD57 payloads without `fact_evidence` / `review_blockers`.
 */
export function A23CreditEvidenceView({
  structuredData,
  evidencePins,
}: {
  structuredData: Readonly<Record<string, unknown>> | null | undefined;
  evidencePins: readonly ScopedEvidencePin[];
}) {
  if (!structuredData || typeof structuredData !== 'object') return null;
  if (!('fact_evidence' in structuredData) && !('review_blockers' in structuredData) && !('engine_reference' in structuredData)) return null;

  const pinIndex = indexValidPins(evidencePins);
  const checked = verifyFactEvidenceRows(structuredData.fact_evidence, pinIndex.map);
  const blockers = Array.isArray(structuredData.review_blockers)
    ? structuredData.review_blockers.filter((x): x is string => typeof x === 'string')
    : [];
  const missingFacts = Array.isArray(structuredData.missing_facts)
    ? structuredData.missing_facts.filter((x): x is string => typeof x === 'string')
    : [];
  const returnBlocked = structuredData.return_use === undefined || structuredData.return_use === 'BLOCKED';
  const engineFlag = structuredData.engine_execution_verified === undefined || structuredData.engine_execution_verified === false;
  const eng = structuredData.engine_reference as Record<string, unknown> | null | undefined;
  const engPinOk = !eng || (typeof eng.source_id === 'string' && pinMatchesMap(pinIndex.map, eng.evidence_pin, eng.source_id));
  const recon = typeof structuredData.reconciliation === 'string' ? structuredData.reconciliation : 'NOT_PROVIDED';
  const delta = typeof structuredData.screening_minus_engine_cents === 'number' && Number.isSafeInteger(structuredData.screening_minus_engine_cents)
    ? structuredData.screening_minus_engine_cents
    : null;

  const valid = pinIndex.valid && checked.valid && returnBlocked && engineFlag && engPinOk;
  const ready = valid && blockers.length === 0 && missingFacts.length === 0 && checked.unpinnedFields.length === 0 && recon !== 'MISMATCH';

  return (
    <div className="mt-3 space-y-2" data-testid="a23-detailed-evidence">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-xs font-bold uppercase tracking-wider text-[#A9B7C8]">
          Credit Evidence &amp; Reconciliation (A23)
        </h5>
        <Badge tone={ready ? 'info' : 'warning'}>
          {ready ? 'Reference Linked' : 'Review Blocked'}
        </Badge>
      </div>
      {!valid && (
        <Alert tone="error" title="Credit evidence integrity check failed">
          One or more A23 safety invariants or evidence pins could not be verified.
        </Alert>
      )}
      {valid && !ready && (
        <Alert tone="warning" title="Dependent credit review blockers remain open">
          {blockers.length > 0 && <span className="block">Blockers: {blockers.join(', ')}.</span>}
          {missingFacts.length > 0 && <span className="block">Missing facts: {missingFacts.join(', ')}.</span>}
          {checked.unpinnedFields.length > 0 && (
            <span className="block">Unpinned facts: {checked.unpinnedFields.join(', ')}.</span>
          )}
        </Alert>
      )}
      <FactEvidenceTable
        caption="A23 dependent credit per-fact evidence pins"
        rows={checked.rows}
        unpinnedFields={checked.unpinnedFields}
        labels={LABELS}
      />
      {eng && (
        <Card surface="deep" className="text-xs text-[#CBD5E1] tabular-nums space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[#F8FAFC]">Reported Engine Reference</strong>
            <Badge tone={recon === 'MATCH' ? 'success' : recon === 'MISMATCH' ? 'error' : 'warning'}>
              {recon}
            </Badge>
          </div>
          <p>
            Source: <span className="font-mono">{String(eng.source_id)}</span>
            {delta !== null ? ` · Delta: ${formatExactCents(delta, { signed: true })}` : ''}
          </p>
        </Card>
      )}
    </div>
  );
}
