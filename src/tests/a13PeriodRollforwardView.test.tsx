import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A13PeriodRollforwardView,
  formatExactCents,
  type A13PeriodRollforwardData,
} from '../components/workspace/A13PeriodRollforwardView';

const balancedData: A13PeriodRollforwardData = {
  bank: {
    opening_balance_cents: 125_000,
    movement_cents: 40_250,
    expected_ending_balance_cents: 165_250,
    reported_ending_balance_cents: 165_250,
    difference_cents: 0,
  },
  ledger: {
    opening_balance_cents: 125_000,
    movement_cents: 40_250,
    expected_ending_balance_cents: 165_250,
    reported_ending_balance_cents: 165_250,
    difference_cents: 0,
  },
  period_closed: false,
};

describe('formatExactCents', () => {
  it('formats positive, negative, zero, and signed cent amounts without floating-point drift', () => {
    expect(formatExactCents(0)).toBe('$0.00');
    expect(formatExactCents(123_456_789)).toBe('$1,234,567.89');
    expect(formatExactCents(12_345, { signed: true })).toBe('+$123.45');
    expect(formatExactCents(-12_345, { signed: true })).toBe('−$123.45');
    expect(formatExactCents(-5)).toBe('−$0.05');
  });

  it('rejects non-integer or unsafe cent values', () => {
    expect(() => formatExactCents(12.5)).toThrow(RangeError);
    expect(() => formatExactCents(Number.NaN)).toThrow(RangeError);
    expect(() => formatExactCents(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
  });
});

describe('A13PeriodRollforwardView', () => {
  it('renders balanced bank and ledger roll-forwards while keeping period-not-closed advisory explicit', () => {
    const html = renderToStaticMarkup(<A13PeriodRollforwardView data={balancedData} />);
    expect(html).toContain('Period Roll-Forward Verification (A13)');
    expect(html).toContain('Bank Statement Roll-Forward');
    expect(html).toContain('General Ledger Roll-Forward');
    expect(html).toContain('$1,250.00');
    expect(html).toContain('+$402.50');
    expect(html).toContain('$1,652.50');
    expect(html).toContain('Advisory Balanced');
    expect(html).toContain('does not close the accounting period');
    expect(html).toContain('Independent accountant review');
  });

  it('surfaces offsetting bank and ledger discrepancies independently as review required', () => {
    const offsetting: A13PeriodRollforwardData = {
      bank: {
        opening_balance_cents: 100_000,
        movement_cents: -20_000,
        expected_ending_balance_cents: 80_000,
        reported_ending_balance_cents: 81_500,
        difference_cents: 1_500,
      },
      ledger: {
        opening_balance_cents: 100_000,
        movement_cents: -17_000,
        expected_ending_balance_cents: 83_000,
        reported_ending_balance_cents: 81_500,
        difference_cents: -1_500,
      },
      period_closed: false,
    };
    const html = renderToStaticMarkup(<A13PeriodRollforwardView data={offsetting} />);
    expect(html).toContain('2 Sides Require Review');
    expect(html).toContain('+$15.00');
    expect(html).toContain('−$15.00');
    expect(html).toContain('Discrepancy — Review Required');
    expect(html).toContain('role="alert"');
  });

  it('keeps advisory non-closing warning even when a caller passes periodClosed=true alongside period_closed=false', () => {
    const html = renderToStaticMarkup(<A13PeriodRollforwardView data={balancedData} periodClosed />);
    expect(html).toContain('does not close the accounting period');
  });

  it('fails closed when roll-forward payload is missing or contains unsafe numbers', () => {
    const missingHtml = renderToStaticMarkup(<A13PeriodRollforwardView data={null} />);
    expect(missingHtml).toContain('Period roll-forward unavailable');
    expect(missingHtml).toContain('No balance reconciliation is inferred');

    const badHtml = renderToStaticMarkup(
      <A13PeriodRollforwardView
        data={{
          bank: { ...balancedData.bank, difference_cents: Number.NaN },
          ledger: balancedData.ledger,
        }}
      />,
    );
    expect(badHtml).toContain('Period roll-forward unavailable');
  });
});
