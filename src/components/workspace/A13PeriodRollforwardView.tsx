import React from 'react';
import { Alert, Badge, Card } from '../ui';

/**
 * Exact additive contract emitted by A13 runA13Reconciliation (`structured_data.period_rollforward`)
 * on `origin/review/a13-period-rollforward-20261231` (`ba356b29`).
 * All monetary fields are integer cents (never floating-point dollars).
 */
export interface A13PeriodRollforwardSide {
  opening_balance_cents: number;
  movement_cents: number;
  expected_ending_balance_cents: number;
  reported_ending_balance_cents: number;
  difference_cents: number;
}

export interface A13PeriodRollforwardData {
  bank: A13PeriodRollforwardSide;
  ledger: A13PeriodRollforwardSide;
  period_closed?: false;
}

const SIDE_KEYS: readonly (keyof A13PeriodRollforwardSide)[] = [
  'opening_balance_cents',
  'movement_cents',
  'expected_ending_balance_cents',
  'reported_ending_balance_cents',
  'difference_cents',
];

function isValidSide(side: unknown): side is A13PeriodRollforwardSide {
  if (!side || typeof side !== 'object') return false;
  const record = side as Record<string, unknown>;
  return SIDE_KEYS.every(key => typeof record[key] === 'number' && Number.isSafeInteger(record[key]));
}

/**
 * Exact integer-cent formatter using BigInt arithmetic so formatting never loses precision
 * or introduces binary floating-point rounding drift.
 */
export function formatExactCents(cents: number, options?: { signed?: boolean }): string {
  if (!Number.isSafeInteger(cents)) {
    throw new RangeError('Exact cent formatting requires a safe integer.');
  }
  const value = BigInt(cents);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const dollars = abs / 100n;
  const remainder = (abs % 100n).toString().padStart(2, '0');
  const grouped = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = negative ? '−' : options?.signed && value > 0n ? '+' : '';
  return `${sign}$${grouped}.${remainder}`;
}

function RollforwardSideCard({
  label,
  side,
  caption,
}: {
  label: string;
  side: A13PeriodRollforwardSide;
  caption: string;
}) {
  const balanced = side.difference_cents === 0;
  const rows: { key: string; label: string; value: string; emphasize?: boolean }[] = [
    { key: 'opening', label: 'Opening balance', value: formatExactCents(side.opening_balance_cents) },
    { key: 'movement', label: 'Signed movements', value: formatExactCents(side.movement_cents, { signed: true }) },
    { key: 'expected', label: 'Expected closing balance', value: formatExactCents(side.expected_ending_balance_cents), emphasize: true },
    { key: 'reported', label: 'Reported closing balance', value: formatExactCents(side.reported_ending_balance_cents), emphasize: true },
    { key: 'difference', label: 'Discrepancy (reported − expected)', value: formatExactCents(side.difference_cents, { signed: true }), emphasize: true },
  ];

  return (
    <Card surface="elevated" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-bold text-[#F8FAFC]">{label}</h4>
        <Badge tone={balanced ? 'success' : 'error'}>
          {balanced ? 'Balanced' : 'Discrepancy — Review Required'}
        </Badge>
      </div>
      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <tbody>
            {rows.map(row => (
              <tr
                key={row.key}
                className="border-t border-[rgba(148,163,184,0.16)] first:border-t-0"
              >
                <th scope="row" className="py-2 pr-3 text-left font-normal text-[#A9B7C8]">
                  {row.label}
                </th>
                <td
                  className={`py-2 text-right tabular-nums whitespace-nowrap ${
                    row.key === 'difference' && !balanced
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
  );
}

/**
 * Read-only presentation component for A13 reconciliation `period_rollforward` advisories.
 * Displays bank and ledger roll-forwards independently so offsetting discrepancies cannot hide
 * each other. Never represents an advisory as an authoritative accounting-period closure.
 */
export function A13PeriodRollforwardView({
  data,
  periodClosed = false,
}: {
  data: A13PeriodRollforwardData | null | undefined;
  periodClosed?: boolean;
}) {
  if (!data || !isValidSide(data.bank) || !isValidSide(data.ledger)) {
    return (
      <section aria-label="A13 period roll-forward reconciliation">
        <Alert tone="warning" title="Period roll-forward unavailable">
          Complete, valid bank and ledger roll-forward cent values were not supplied. No balance reconciliation is inferred.
        </Alert>
      </section>
    );
  }

  const bankMismatch = data.bank.difference_cents !== 0;
  const ledgerMismatch = data.ledger.difference_cents !== 0;
  const hasMismatch = bankMismatch || ledgerMismatch;
  const mismatchCount = Number(bankMismatch) + Number(ledgerMismatch);
  const effectiveClosed = periodClosed === true && data.period_closed !== false;

  return (
    <section aria-labelledby="a13-rollforward-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="a13-rollforward-heading" className="font-serif text-lg font-bold text-[#F8FAFC]">
          Period Roll-Forward Verification (A13)
        </h3>
        <Badge tone={hasMismatch ? 'error' : 'gold'}>
          {hasMismatch
            ? `${mismatchCount} ${mismatchCount === 1 ? 'Side Requires' : 'Sides Require'} Review`
            : 'Advisory Balanced'}
        </Badge>
      </div>

      <Alert
        tone={hasMismatch ? 'error' : 'warning'}
        title={hasMismatch ? 'Independent accountant review required' : 'Advisory only — period not closed'}
      >
        {hasMismatch
          ? `Detected ${mismatchCount} independent roll-forward ${mismatchCount === 1 ? 'discrepancy' : 'discrepancies'} between opening balance plus signed movements and the reported closing balance. `
          : 'Supplied bank and ledger rows roll forward to the reported closing balances with zero cent discrepancy. '}
        {effectiveClosed
          ? 'Verify authoritative closing evidence before relying on this result.'
          : 'This advisory does not close the accounting period. Independent accountant review and authoritative statements are required.'}
      </Alert>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <RollforwardSideCard
          label="Bank Statement Roll-Forward"
          side={data.bank}
          caption="Bank statement opening balance, signed movements, expected closing balance, reported closing balance, and discrepancy"
        />
        <RollforwardSideCard
          label="General Ledger Roll-Forward"
          side={data.ledger}
          caption="General ledger opening balance, signed movements, expected closing balance, reported closing balance, and discrepancy"
        />
      </div>
    </section>
  );
}
