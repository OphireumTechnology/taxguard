import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A16BookToTaxBridgeView,
  verifyA16BookToTaxBridge,
  type A16BookToTaxBridgeData,
  type A16EvidencePin,
} from '../components/workspace/A16BookToTaxBridgeView';

const pins: A16EvidencePin[] = [
  { source_id: 'ev-book' },
  { source_id: 'ev-meals' },
  { source_id: 'ev-pen' },
  { source_id: 'ev-depr' },
  { source_id: 'ev-rep' },
];

const validBridge: A16BookToTaxBridgeData = {
  book_net_income_cents: 1_000_000,
  book_income_evidence_source_ids: ['ev-book'],
  reported_taxable_income_cents: 1_055_000,
  reported_income_evidence_source_ids: ['ev-rep'],
  reported_minus_bridge_cents: 0,
  adjustment_bridge: [
    {
      kind: 'PERMANENT',
      effect_cents: 15_000,
      running_income_cents: 1_015_000,
      inputs: [{ field: 'business_meals_cents', amount_cents: 30_000, supplied: true, evidence_source_ids: ['ev-meals'] }],
    },
    {
      kind: 'PERMANENT',
      effect_cents: 20_000,
      running_income_cents: 1_035_000,
      inputs: [{ field: 'penalties_cents', amount_cents: 20_000, supplied: true, evidence_source_ids: ['ev-pen'] }],
    },
    {
      kind: 'TEMPORARY',
      effect_cents: 20_000,
      running_income_cents: 1_055_000,
      inputs: [
        { field: 'book_depreciation_cents', amount_cents: 100_000, supplied: true, evidence_source_ids: ['ev-depr'] },
        { field: 'tax_depreciation_cents', amount_cents: 80_000, supplied: true, evidence_source_ids: ['ev-depr'] },
      ],
    },
  ],
  inputs_without_evidence: [],
  approval_blockers: [],
  permanent_meals_addback_cents: 15_000,
  permanent_penalties_addback_cents: 20_000,
  temporary_depreciation_diff_cents: 20_000,
  advisory_taxable_income_cents: 1_055_000,
  authoritative_return_updated: false,
};

describe('verifyA16BookToTaxBridge', () => {
  it('accepts a reconciled, evidenced, non-authoritative bridge', () => {
    const res = verifyA16BookToTaxBridge(validBridge, pins);
    expect(res.valid).toBe(true);
    expect(res.blockers).toEqual([]);
    expect(res.unexplainedVarianceCents).toBe(0);
  });

  it('blocks explicit zero input without evidence, unpaired depreciation, and unexplained variance', () => {
    const zeroMissing: A16BookToTaxBridgeData = {
      ...validBridge,
      adjustment_bridge: [
        {
          kind: 'PERMANENT',
          effect_cents: 0,
          running_income_cents: 1_000_000,
          inputs: [{ field: 'business_meals_cents', amount_cents: 0, supplied: true, evidence_source_ids: [] }],
        },
        {
          kind: 'PERMANENT',
          effect_cents: 20_000,
          running_income_cents: 1_020_000,
          inputs: validBridge.adjustment_bridge[1].inputs,
        },
        {
          kind: 'TEMPORARY',
          effect_cents: 100_000,
          running_income_cents: 1_120_000,
          inputs: [
            { field: 'book_depreciation_cents', amount_cents: 100_000, supplied: true, evidence_source_ids: ['ev-depr'] },
            { field: 'tax_depreciation_cents', amount_cents: 0, supplied: false, evidence_source_ids: [] },
          ],
        },
      ],
      permanent_meals_addback_cents: 0,
      temporary_depreciation_diff_cents: 100_000,
      advisory_taxable_income_cents: 1_120_000,
      reported_minus_bridge_cents: -65_000,
      approval_blockers: [],
    };
    const res = verifyA16BookToTaxBridge(zeroMissing, pins);
    expect(res.valid).toBe(true);
    expect(res.blockers).toEqual([
      'BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED',
      'BOOK_TO_TAX_UNPAIRED_DEPRECIATION',
      'BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE',
    ]);
  });

  it('fails closed on tampered return flag, arithmetic drift, or unauthorized evidence refs', () => {
    expect(verifyA16BookToTaxBridge({ ...validBridge, authoritative_return_updated: true }, pins).valid).toBe(false);
    expect(verifyA16BookToTaxBridge({ ...validBridge, advisory_taxable_income_cents: 999_999 }, pins).valid).toBe(false);
    expect(verifyA16BookToTaxBridge({ ...validBridge, book_income_evidence_source_ids: ['ev-evil'] }, pins).valid).toBe(false);
  });
});

describe('A16BookToTaxBridgeView', () => {
  it('renders IRC citations, exact totals, matched variance badge, and non-certification notice', () => {
    const html = renderToStaticMarkup(
      <A16BookToTaxBridgeView data={validBridge} evidencePins={pins} clientScopeLabel="CLIENT-1001 / 2025" />,
    );
    expect(html).toContain('Book-to-Tax Bridge Advisory (A16)');
    expect(html).toContain('Return Not Updated');
    expect(html).toContain('IRC §274(n)');
    expect(html).toContain('IRC §162(f)');
    expect(html).toContain('IRC §168');
    expect(html).toContain('$10,000.00');
    expect(html).toContain('$10,550.00');
    expect(html).toContain('not a CPA-certified tax position');
  });

  it('fails closed on malformed or tampered bridge payloads', () => {
    const html = renderToStaticMarkup(
      <A16BookToTaxBridgeView data={{ ...validBridge, authoritative_return_updated: true }} evidencePins={pins} />,
    );
    expect(html).toContain('Book-to-tax bridge integrity could not be verified');
    expect(html).toContain('role="alert"');
  });
});
