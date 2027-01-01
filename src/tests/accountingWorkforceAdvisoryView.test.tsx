import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccountingWorkforceAdvisoryView } from '../components/workspace/AccountingWorkforceAdvisoryView';

describe('AccountingWorkforceAdvisoryView', () => {
  it('routes A13, A14, A15, and A16 to their respective fail-closed advisory views', () => {
    expect(
      renderToStaticMarkup(
        <AccountingWorkforceAdvisoryView
          agentId="A13"
          structuredData={{
            period_closed: false,
            period_rollforward: {
              bank: { opening_balance_cents: 100, movement_cents: 50, expected_ending_balance_cents: 150, reported_ending_balance_cents: 150, difference_cents: 0 },
              ledger: { opening_balance_cents: 100, movement_cents: 50, expected_ending_balance_cents: 150, reported_ending_balance_cents: 150, difference_cents: 0 },
            },
          }}
        />,
      ),
    ).toContain('Period Roll-Forward Verification (A13)');

    expect(
      renderToStaticMarkup(<AccountingWorkforceAdvisoryView agentId="A14" structuredData={null} />),
    ).toContain('Journal proposal integrity could not be verified');

    expect(
      renderToStaticMarkup(
        <AccountingWorkforceAdvisoryView
          agentId="A15"
          structuredData={{
            equity_rollforward: {
              beginning_equity_cents: 1000,
              net_income_cents: 200,
              owner_contributions_cents: 0,
              owner_distributions_cents: 0,
              other_equity_adjustments_cents: 0,
              reported_ending_equity_cents: 1200,
              expected_ending_equity_cents: 1200,
              difference_cents: 0,
            },
          }}
        />,
      ),
    ).toContain('Equity Roll-Forward Check (A15)');

    expect(
      renderToStaticMarkup(<AccountingWorkforceAdvisoryView agentId="A16" structuredData={null} />),
    ).toContain('Book-to-tax bridge integrity could not be verified');
  });

  it('explicitly refuses reserved agent A39 and unsupported agent IDs', () => {
    const a39 = renderToStaticMarkup(<AccountingWorkforceAdvisoryView agentId="A39" structuredData={{}} />);
    expect(a39).toContain('Agent A39 is reserved');
    expect(a39).toContain('fails closed');

    const unknown = renderToStaticMarkup(<AccountingWorkforceAdvisoryView agentId="A99" structuredData={{}} />);
    expect(unknown).toContain('No accounting advisory view for A99');
  });
});
