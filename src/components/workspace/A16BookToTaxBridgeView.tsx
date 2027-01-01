import React from 'react';
import { Alert, Badge, Card } from '../ui';
import { formatExactCents } from './A13PeriodRollforwardView';

/**
 * Exact additive contract emitted by A16 runA16BookToTax (`structured_data`)
 * and validated by `a16BridgeApprovalBlockers` on
 * `origin/review/a16-bridge-approval-evidence-20270101` (`510c327d`).
 */
export interface A16BridgeInput {
  field: string;
  amount_cents: number;
  supplied: boolean;
  evidence_source_ids: string[];
}

export interface A16BridgeRow {
  kind: 'PERMANENT' | 'TEMPORARY';
  effect_cents: number;
  running_income_cents: number;
  inputs: A16BridgeInput[];
}

export interface A16EvidencePin {
  source_id: string;
  document_record_id?: string;
  document_version?: number;
  source_hash?: string;
}

export interface A16BookToTaxBridgeData {
  reported_taxable_income_cents: number | null;
  reported_income_evidence_source_ids: string[];
  reported_minus_bridge_cents: number | null;
  book_net_income_cents: number;
  book_income_evidence_source_ids: string[];
  adjustment_bridge: A16BridgeRow[];
  inputs_without_evidence: string[];
  approval_blockers?: string[];
  permanent_meals_addback_cents: number;
  permanent_penalties_addback_cents: number;
  temporary_depreciation_diff_cents: number;
  advisory_taxable_income_cents: number;
  authoritative_return_updated: boolean;
}

export interface A16VerificationResult {
  valid: boolean;
  blockers: string[];
  missingEvidenceFields: string[];
  unpairedDepreciation: boolean;
  unexplainedVarianceCents: number | null;
}

const EXPECTED_GROUPS: readonly { kind: 'PERMANENT' | 'TEMPORARY'; fields: readonly string[]; label: string; citation: string }[] = [
  { kind: 'PERMANENT', fields: ['business_meals_cents'], label: 'Business meals add-back (50%)', citation: 'IRC §274(n)' },
  { kind: 'PERMANENT', fields: ['penalties_cents'], label: 'Nondeductible fines & penalties', citation: 'IRC §162(f)' },
  { kind: 'TEMPORARY', fields: ['book_depreciation_cents', 'tax_depreciation_cents'], label: 'Depreciation timing difference (book − tax)', citation: 'IRC §168' },
];

const BLOCKER_LABELS: Record<string, string> = {
  BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED: 'One or more supplied inputs (including explicit zero values) lack authorized evidence references.',
  BOOK_TO_TAX_UNPAIRED_DEPRECIATION: 'Book and tax depreciation must both be supplied together for a timing comparison.',
  BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE: 'Reported taxable income does not equal the calculated bridge total.',
  BOOK_TO_TAX_INVALID_STORED_PROPOSAL: 'Stored bridge failed independent arithmetic or evidence verification; do not approve.',
};

function isSafeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v);
}

function isNonNegSafeInt(v: unknown): v is number {
  return isSafeInt(v) && v >= 0;
}

function halfRounded(value: bigint): bigint {
  // Exact match to Math.round(nonNeg * 0.5) for non-negative integers: ceil(v / 2)
  return (value + 1n) / 2n;
}

/**
 * Reconstructs and independently verifies the A16 M-1/M-3 book-to-tax bridge
 * using BigInt arithmetic and authorized evidence pins. Never trusts stored
 * `approval_blockers` or permissive flags alone.
 */
export function verifyA16BookToTaxBridge(
  data: A16BookToTaxBridgeData | null | undefined,
  evidencePins?: readonly A16EvidencePin[],
): A16VerificationResult {
  const fail = (): A16VerificationResult => ({
    valid: false,
    blockers: ['BOOK_TO_TAX_INVALID_STORED_PROPOSAL'],
    missingEvidenceFields: [],
    unpairedDepreciation: false,
    unexplainedVarianceCents: null,
  });

  if (!data || typeof data !== 'object' || data.authoritative_return_updated !== false) {
    return fail();
  }
  if (!isSafeInt(data.book_net_income_cents)) return fail();
  if (!Array.isArray(data.adjustment_bridge) || data.adjustment_bridge.length !== EXPECTED_GROUPS.length) {
    return fail();
  }

  let authorized: Set<string> | null = null;
  if (evidencePins !== undefined) {
    if (!Array.isArray(evidencePins) || evidencePins.some(p => !p || typeof p.source_id !== 'string' || !p.source_id.trim())) {
      return fail();
    }
    authorized = new Set(evidencePins.map(p => p.source_id));
  }

  const checkRefs = (refs: unknown): string[] | null => {
    if (!Array.isArray(refs)) return null;
    if (refs.some(id => typeof id !== 'string' || !id.trim())) return null;
    if (new Set(refs).size !== refs.length) return null;
    if (authorized && refs.some(id => !authorized!.has(id))) return null;
    return refs as string[];
  };

  const bookRefs = checkRefs(data.book_income_evidence_source_ids);
  const reportedRefs = checkRefs(data.reported_income_evidence_source_ids);
  if (!bookRefs || !reportedRefs) return fail();

  if (data.reported_taxable_income_cents === null) {
    if (reportedRefs.length > 0 || data.reported_minus_bridge_cents !== null) return fail();
  } else if (!isSafeInt(data.reported_taxable_income_cents)) {
    return fail();
  }

  const missingEvidenceFields: string[] = [];
  if (bookRefs.length === 0) missingEvidenceFields.push('book_net_income_cents');

  const inputAmounts = new Map<string, bigint>();
  const inputSupplied = new Map<string, boolean>();

  for (let i = 0; i < EXPECTED_GROUPS.length; i++) {
    const group = EXPECTED_GROUPS[i];
    const row = data.adjustment_bridge[i];
    if (!row || row.kind !== group.kind || !Array.isArray(row.inputs) || row.inputs.length !== group.fields.length) {
      return fail();
    }
    for (let j = 0; j < group.fields.length; j++) {
      const expectedField = group.fields[j];
      const inp = row.inputs[j];
      if (!inp || inp.field !== expectedField || typeof inp.supplied !== 'boolean' || !isNonNegSafeInt(inp.amount_cents)) {
        return fail();
      }
      const refs = checkRefs(inp.evidence_source_ids);
      if (!refs) return fail();
      if (!inp.supplied && (inp.amount_cents !== 0 || refs.length > 0)) return fail();
      inputAmounts.set(expectedField, BigInt(inp.amount_cents));
      inputSupplied.set(expectedField, inp.supplied);
      if (inp.supplied && refs.length === 0) missingEvidenceFields.push(expectedField);
    }
  }

  if (data.reported_taxable_income_cents !== null && reportedRefs.length === 0) {
    missingEvidenceFields.push('reported_taxable_income_cents');
  }

  const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);
  const mealsEffect = halfRounded(inputAmounts.get('business_meals_cents')!);
  const penaltiesEffect = inputAmounts.get('penalties_cents')!;
  const deprEffect = inputAmounts.get('book_depreciation_cents')! - inputAmounts.get('tax_depreciation_cents')!;

  const effects = [mealsEffect, penaltiesEffect, deprEffect];
  let running = BigInt(data.book_net_income_cents);

  for (let i = 0; i < effects.length; i++) {
    running += effects[i];
    if (effects[i] > maxSafe || effects[i] < -maxSafe || running > maxSafe || running < -maxSafe) return fail();
    const row = data.adjustment_bridge[i];
    if (row.effect_cents !== Number(effects[i]) || row.running_income_cents !== Number(running)) return fail();
  }

  if (
    data.permanent_meals_addback_cents !== Number(mealsEffect) ||
    data.permanent_penalties_addback_cents !== Number(penaltiesEffect) ||
    data.temporary_depreciation_diff_cents !== Number(deprEffect) ||
    data.advisory_taxable_income_cents !== Number(running)
  ) {
    return fail();
  }

  let varianceCents: number | null = null;
  if (data.reported_taxable_income_cents !== null) {
    const v = BigInt(data.reported_taxable_income_cents) - running;
    if (v > maxSafe || v < -maxSafe) return fail();
    varianceCents = Number(v);
    if (data.reported_minus_bridge_cents !== varianceCents) return fail();
  }

  const unpairedDepreciation = inputSupplied.get('book_depreciation_cents') !== inputSupplied.get('tax_depreciation_cents');
  const blockers: string[] = [];
  if (missingEvidenceFields.length > 0) blockers.push('BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED');
  if (unpairedDepreciation) blockers.push('BOOK_TO_TAX_UNPAIRED_DEPRECIATION');
  if (varianceCents !== null && varianceCents !== 0) blockers.push('BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE');

  return {
    valid: true,
    blockers,
    missingEvidenceFields,
    unpairedDepreciation,
    unexplainedVarianceCents: varianceCents,
  };
}

/**
 * Read-only presentation component for A16 M-1/M-3 book-to-tax bridge advisories.
 * Never certifies tax authority, never mutates a return, and fails closed when stored
 * arithmetic, evidence references, or non-authoritative invariants fail validation.
 */
export function A16BookToTaxBridgeView({
  data,
  evidencePins,
  reviewStatus = 'REVIEW_REQUIRED',
  clientScopeLabel,
}: {
  data: A16BookToTaxBridgeData | null | undefined;
  evidencePins?: readonly A16EvidencePin[];
  reviewStatus?: string;
  clientScopeLabel?: string;
}) {
  const verification = verifyA16BookToTaxBridge(data, evidencePins);

  if (!verification.valid || !data) {
    return (
      <section aria-label="A16 book-to-tax bridge">
        <Alert tone="error" title="Book-to-tax bridge integrity could not be verified">
          Stored bridge adjustments, running totals, evidence references, or return-safety invariants failed independent validation. Approval is blocked; regenerate the bridge before review.
        </Alert>
      </section>
    );
  }

  const blocked = verification.blockers.length > 0;
  return (
    <section aria-labelledby="a16-bridge-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="a16-bridge-heading" className="font-serif text-lg font-bold text-[#F8FAFC]">
            Book-to-Tax Bridge Advisory (A16)
          </h3>
          {clientScopeLabel && (
            <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">Scope: {clientScopeLabel}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={blocked ? 'error' : 'gold'}>{reviewStatus.replaceAll('_', ' ')}</Badge>
          <Badge tone="neutral">Return Not Updated</Badge>
        </div>
      </div>

      <Alert
        tone={blocked ? 'error' : 'warning'}
        title={blocked ? 'Approval blocked pending correction' : 'Advisory only — CPA verification required'}
      >
        {blocked ? (
          <ul className="list-disc pl-4 space-y-1">
            {verification.blockers.map(code => (
              <li key={code}>
                <strong>{code}</strong>: {BLOCKER_LABELS[code] ?? 'Independent tax review required.'}
              </li>
            ))}
          </ul>
        ) : (
          <span>
            Bridge reconciles book income ({formatExactCents(data.book_net_income_cents)}) to advisory taxable income ({formatExactCents(data.advisory_taxable_income_cents)}) with authorized evidence references.{' '}
          </span>
        )}
        <span className="block mt-1">
          Uses legacy unapproved tax assumptions for advisory review only. This is not a CPA-certified tax position and does not update any tax return.
        </span>
      </Alert>

      <Card surface="elevated" className="space-y-3">
        <h4 className="text-sm font-bold text-[#F8FAFC]">Schedule M-1 / M-3 Bridge Breakdown</h4>
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">A16 book-to-tax bridge adjustments and running taxable income in exact cents</caption>
            <thead className="bg-[#102D4F] text-xs uppercase tracking-wider text-[#A9B7C8]">
              <tr>
                <th scope="col" className="px-3 py-2 text-left">Line / Adjustment</th>
                <th scope="col" className="px-3 py-2 text-left">Type</th>
                <th scope="col" className="px-3 py-2 text-right">Adjustment</th>
                <th scope="col" className="px-3 py-2 text-right">Running Income</th>
                <th scope="col" className="px-3 py-2 text-left">Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(148,163,184,0.16)] text-[#F8FAFC]">
              <tr>
                <td className="px-3 py-2 font-semibold">Book net income</td>
                <td className="px-3 py-2 text-xs text-[#94A3B8]">BASE</td>
                <td className="px-3 py-2 text-right tabular-nums">—</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatExactCents(data.book_net_income_cents)}</td>
                <td className="px-3 py-2 text-xs">
                  {data.book_income_evidence_source_ids.length > 0 ? (
                    <span className="font-mono text-[#CBD5E1]">{data.book_income_evidence_source_ids.join(', ')}</span>
                  ) : (
                    <Badge tone="error">Evidence Missing</Badge>
                  )}
                </td>
              </tr>
              {data.adjustment_bridge.map((row, idx) => {
                const meta = EXPECTED_GROUPS[idx];
                const allRefs = [...new Set(row.inputs.flatMap(inp => inp.evidence_source_ids))];
                const missingAny = row.inputs.some(inp => inp.supplied && inp.evidence_source_ids.length === 0);
                return (
                  <tr key={meta.label}>
                    <td className="px-3 py-2">
                      <div>{meta.label}</div>
                      <div className="text-xs text-[#94A3B8]">{meta.citation}</div>
                    </td>
                    <td className="px-3 py-2">
                      <Badge tone={row.kind === 'PERMANENT' ? 'info' : 'neutral'}>{row.kind}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {formatExactCents(row.effect_cents, { signed: true })}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap font-semibold">
                      {formatExactCents(row.running_income_cents)}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {missingAny ? (
                        <Badge tone="error">Evidence Missing</Badge>
                      ) : allRefs.length > 0 ? (
                        <span className="font-mono text-[#CBD5E1]">{allRefs.join(', ')}</span>
                      ) : (
                        <span className="text-[#94A3B8]">Omitted</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              <tr className="bg-[#071A2E]/60">
                <td className="px-3 py-2 font-bold">Advisory taxable income</td>
                <td className="px-3 py-2 text-xs text-[#94A3B8]">TOTAL</td>
                <td className="px-3 py-2 text-right tabular-nums">—</td>
                <td className="px-3 py-2 text-right tabular-nums font-bold text-[#E1BB60]">
                  {formatExactCents(data.advisory_taxable_income_cents)}
                </td>
                <td className="px-3 py-2 text-xs text-[#94A3B8]">Non-authoritative</td>
              </tr>
              {data.reported_taxable_income_cents !== null && (
                <tr>
                  <td className="px-3 py-2 font-semibold">Reported taxable income (variance)</td>
                  <td className="px-3 py-2">
                    <Badge tone={verification.unexplainedVarianceCents === 0 ? 'success' : 'error'}>
                      {verification.unexplainedVarianceCents === 0 ? 'Matched' : 'Variance'}
                    </Badge>
                  </td>
                  <td className={`px-3 py-2 text-right tabular-nums font-bold ${verification.unexplainedVarianceCents === 0 ? 'text-emerald-300' : 'text-[#F87171]'}`}>
                    {formatExactCents(verification.unexplainedVarianceCents ?? 0, { signed: true })}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">
                    {formatExactCents(data.reported_taxable_income_cents)}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {data.reported_income_evidence_source_ids.length > 0 ? (
                      <span className="font-mono text-[#CBD5E1]">{data.reported_income_evidence_source_ids.join(', ')}</span>
                    ) : (
                      <Badge tone="error">Evidence Missing</Badge>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </section>
  );
}
