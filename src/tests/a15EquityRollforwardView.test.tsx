import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A15EquityRollforwardView,
  type A15EquityRollforwardData,
} from '../components/workspace/A15EquityRollforwardView';

const balanced: A15EquityRollforwardData = {
  beginning_equity_cents: 500_000,
  net_income_cents: 120_000,
  owner_contributions_cents: 50_000,
  owner_distributions_cents: 70_000,
  other_equity_adjustments_cents: -10_000,
  reported_ending_equity_cents: 590_000,
  expected_ending_equity_cents: 590_000,
  difference_cents: 0,
};

describe('A15EquityRollforwardView', () => {
  it('renders a balanced equity roll-forward with exact cents and non-authoritative disclaimer', () => {
    const html = renderToStaticMarkup(<A15EquityRollforwardView data={balanced} />);
    expect(html).toContain('Equity Roll-Forward Check (A15)');
    expect(html).toContain('Balanced');
    expect(html).toContain('$5,000.00');
    expect(html).toContain('+$1,200.00');
    expect(html).toContain('−$700.00');
    expect(html).toContain('$5,900.00');
    expect(html).toContain('not independently verified ledger balances');
  });

  it('flags ENDING_EQUITY_MISMATCH on non-zero difference', () => {
    const mismatch: A15EquityRollforwardData = {
      ...balanced,
      reported_ending_equity_cents: 605_000,
      difference_cents: 15_000,
    };
    const html = renderToStaticMarkup(<A15EquityRollforwardView data={mismatch} />);
    expect(html).toContain('ENDING_EQUITY_MISMATCH');
    expect(html).toContain('+$150.00');
    expect(html).toContain('role="alert"');
  });

  it('fails closed on missing data, negative contributions/distributions, or tampered arithmetic', () => {
    expect(renderToStaticMarkup(<A15EquityRollforwardView data={null} />)).toContain('Equity roll-forward unavailable');
    expect(
      renderToStaticMarkup(<A15EquityRollforwardView data={{ ...balanced, owner_contributions_cents: -1 }} />),
    ).toContain('Equity roll-forward unavailable');
    expect(
      renderToStaticMarkup(<A15EquityRollforwardView data={{ ...balanced, owner_distributions_cents: -1 }} />),
    ).toContain('Equity roll-forward unavailable');
    expect(
      renderToStaticMarkup(<A15EquityRollforwardView data={{ ...balanced, expected_ending_equity_cents: 999_999 }} />),
    ).toContain('Equity roll-forward unavailable');
  });
});
