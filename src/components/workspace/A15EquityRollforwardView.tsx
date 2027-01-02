import React from 'react';
import { Alert, Badge, Card } from '../ui';
import { formatExactCents } from './A13PeriodRollforwardView';

/**
 * Exact additive contract emitted by A15 runA15FinancialStatement (`structured_data.equity_rollforward`)
 * on `origin/review/a15-equity-rollforward-20270101` (`a8a3ca67`).
 */
export interface A15EquityRollforwardData {
  beginning_equity_cents: number;
  net_income_cents: number;
  owner_contributions_cents: number;
  owner_distributions_cents: number;
  other_equity_adjustments_cents: number;
  reported_ending_equity_cents: number;
  expected_ending_equity_cents: number;
  difference_cents: number;
}

const KEYS: readonly (keyof A15EquityRollforwardData)[] = [
  'beginning_equity_cents',
  'net_income_cents',
  'owner_contributions_cents',
  'owner_distributions_cents',
  'other_equity_adjustments_cents',
  'reported_ending_equity_cents',
  'expected_ending_equity_cents',
  'difference_cents',
];

function isValidEquityRollforward(data: unknown): data is A15EquityRollforwardData {
  if (!data || typeof data !== 'object') return false;
  const r = data as Record<string, unknown>;
  if (!KEYS.every(k => typeof r[k] === 'number' && Number.isSafeInteger(r[k]))) return false;
  const beg = BigInt(r.beginning_equity_cents as number);
  const ni = BigInt(r.net_income_cents as number);
  const contrib = BigInt(r.owner_contributions_cents as number);
  const dist = BigInt(r.owner_distributions_cents as number);
  const other = BigInt(r.other_equity_adjustments_cents as number);
  const reported = BigInt(r.reported_ending_equity_cents as number);
  const expected = BigInt(r.expected_ending_equity_cents as number);
  const diff = BigInt(r.difference_cents as number);
  if (contrib < 0n || dist < 0n) return false;
  const calcExpected = beg + ni + contrib - dist + other;
  const calcDiff = reported - calcExpected;
  return calcExpected === expected && calcDiff === diff;
}

/**
 * Read-only presentation component for A15 `structured_data.equity_rollforward`.
 * Recomputes expected ending equity and signed difference with BigInt exact cent arithmetic
 * and fails closed when any value is missing, negative where prohibited, or tampered.
 */
export function A15EquityRollforwardView({
  data,
}: {
  data: A15EquityRollforwardData | null | undefined;
}) {
  if (!isValidEquityRollforward(data)) {
    return (
      <section aria-label="A15 equity roll-forward reconciliation">
        <Alert tone="warning" title="Equity roll-forward unavailable">
          Complete, consistent equity roll-forward cent values were not supplied. No statement tie-out is inferred.
        </Alert>
      </section>
    );
  }

  const balanced = data.difference_cents === 0;
  const rows: { key: string; label: string; value: string; emphasize?: boolean }[] = [
    { key: 'beg', label: 'Beginning equity', value: formatExactCents(data.beginning_equity_cents) },
    { key: 'ni', label: 'Net income / (loss)', value: formatExactCents(data.net_income_cents, { signed: true }) },
    { key: 'contrib', label: 'Owner contributions', value: formatExactCents(data.owner_contributions_cents, { signed: true }) },
    { key: 'dist', label: 'Less: owner distributions', value: formatExactCents(-data.owner_distributions_cents, { signed: true }) },
    { key: 'other', label: 'Other equity adjustments', value: formatExactCents(data.other_equity_adjustments_cents, { signed: true }) },
    { key: 'exp', label: 'Expected ending equity', value: formatExactCents(data.expected_ending_equity_cents), emphasize: true },
    { key: 'rep', label: 'Reported ending equity', value: formatExactCents(data.reported_ending_equity_cents), emphasize: true },
    { key: 'diff', label: 'Discrepancy (reported − expected)', value: formatExactCents(data.difference_cents, { signed: true }), emphasize: true },
  ];

  return (
    <section aria-labelledby="a15-equity-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="a15-equity-heading" className="font-serif text-lg font-bold text-[#F8FAFC]">
          Equity Roll-Forward Check (A15)
        </h3>
        <Badge tone={balanced ? 'success' : 'error'}>
          {balanced ? 'Balanced' : 'Ending Equity Mismatch'}
        </Badge>
      </div>

      <Alert
        tone={balanced ? 'warning' : 'error'}
        title={balanced ? 'Advisory only — supplied statement amounts' : 'ENDING_EQUITY_MISMATCH — review required'}
      >
        {balanced
          ? 'Ending equity agrees with opening equity plus net income, contributions, and adjustments less distributions. '
          : `Reported ending equity differs from the calculated ending equity by ${formatExactCents(data.difference_cents, { signed: true })}. `}
        Values are caller-supplied statement amounts, not independently verified ledger balances.
      </Alert>

      <Card surface="elevated">
        <div className="w-full overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <caption className="sr-only">A15 equity roll-forward reconciliation in exact cents</caption>
            <tbody>
              {rows.map(row => (
                <tr key={row.key} className="border-t border-[rgba(148,163,184,0.16)] first:border-t-0">
                  <th scope="row" className="py-2 pr-3 text-left font-normal text-[#A9B7C8]">
                    {row.label}
                  </th>
                  <td
                    className={`py-2 text-right tabular-nums whitespace-nowrap ${
                      row.key === 'diff' && !balanced
                        ? 'font-bold text-[#F87171]'
                        : row.emphasize
                          ? 'font-semibold text-[#F8FAFC]'
                          : 'text-[#CBD5E1]'
                    }`}
                  >
                    {row.value}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </section>
  );
}
