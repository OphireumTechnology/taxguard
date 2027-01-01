import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A24DepreciationEvidenceView,
  hasA24DetailedEvidenceContract,
  verifyA24DetailedEvidence,
  type A24EvidencePin,
} from '../components/workspace/A24DepreciationEvidenceView';

const pin: A24EvidencePin = {
  source_id: 'doc-a24-1',
  document_record_id: 'rec-a24-1',
  document_version: 2,
  source_hash: 'deadbeef01234567',
};

const requiredFields = [
  'cost_basis_cents',
  'recovery_period_years',
  'placed_in_service',
  'depreciable_basis_cents',
  'full_calendar_year',
  'half_year_convention',
  'gds_200_eligible',
  'held_at_year_end',
  'business_use_bps',
];

const validDetailed = {
  tax_year: 2025,
  cost_basis_cents: 100_000,
  business_use_bps: 8000,
  business_basis_cents: 80_000,
  depreciable_basis_cents: 80_000,
  first_year_options: { straight_line_cents: 8_000, declining_balance_200_cents: 16_000 },
  fact_evidence: requiredFields.map(field => ({
    field,
    evidence_source_ids: [pin.source_id],
    evidence_pins: [pin],
  })),
  missing_facts: [],
  facts_without_evidence: [],
  comparison_review_blockers: [],
  reference_only: true,
  return_use: 'BLOCKED',
  facts_verified: false,
  rule_set_approved: false,
  position_approved: false,
  election_applied: false,
  engine_execution_verified: false,
  engine_reference: {
    source_id: pin.source_id,
    evidence_pin: pin,
    basis: 'FIRST_YEAR_HY_ADJUSTED_BASIS',
    straight_line_cents: 8_000,
    declining_balance_200_cents: 16_000,
  },
  reconciliation: 'MATCH',
  screening_minus_engine_cents: { straight_line_cents: 0, declining_balance_200_cents: 0 },
};

describe('A24DepreciationEvidenceView', () => {
  it('stays hidden for legacy MD57 payloads without detailed fact_evidence fields', () => {
    const legacy = { tax_year: 2025, cost_basis_cents: 100_000 };
    expect(hasA24DetailedEvidenceContract(legacy)).toBe(false);
    expect(renderToStaticMarkup(<A24DepreciationEvidenceView structuredData={legacy} evidencePins={[pin]} />)).toBe('');
  });

  it('validates complete per-fact pins, business-use allocation, and engine match', () => {
    const res = verifyA24DetailedEvidence(validDetailed, [pin]);
    expect(res.valid).toBe(true);
    expect(res.approvalReady).toBe(true);
    expect(res.businessBasisOk).toBe(true);
    expect(res.engineStatus).toBe('MATCH');

    const html = renderToStaticMarkup(<A24DepreciationEvidenceView structuredData={validDetailed} evidencePins={[pin]} />);
    expect(html).toContain('Per-Fact Evidence');
    expect(html).toContain('80.00%');
    expect(html).toContain('$800.00');
    expect(html).toContain('doc-a24-1');
    expect(html).toContain('Comparison Reviewable');
    expect(html).toContain('MATCH');
  });

  it('blocks approval on tampered source hash, wrong business basis, or unsafe approval flag', () => {
    const badHash = verifyA24DetailedEvidence(
      {
        ...validDetailed,
        fact_evidence: validDetailed.fact_evidence.map((row, idx) =>
          idx === 0 ? { ...row, evidence_pins: [{ ...pin, source_hash: 'tampered' }] } : row,
        ),
      },
      [pin],
    );
    expect(badHash.approvalReady).toBe(false);
    expect(badHash.unpinnedFields).toContain('cost_basis_cents');

    const badBasis = verifyA24DetailedEvidence({ ...validDetailed, business_basis_cents: 90_000 }, [pin]);
    expect(badBasis.valid).toBe(false);
    expect(badBasis.businessBasisOk).toBe(false);

    const badFlag = verifyA24DetailedEvidence({ ...validDetailed, election_applied: true }, [pin]);
    expect(badFlag.valid).toBe(false);
    expect(badFlag.approvalReady).toBe(false);
  });

  it('surfaces engine reference mismatch clearly', () => {
    const mismatch = {
      ...validDetailed,
      engine_reference: { ...validDetailed.engine_reference, straight_line_cents: 8_500 },
      reconciliation: 'MISMATCH',
      screening_minus_engine_cents: { straight_line_cents: -500, declining_balance_200_cents: 0 },
    };
    const res = verifyA24DetailedEvidence(mismatch, [pin]);
    expect(res.valid).toBe(true);
    expect(res.engineStatus).toBe('MISMATCH');
    expect(res.approvalReady).toBe(false);

    const html = renderToStaticMarkup(<A24DepreciationEvidenceView structuredData={mismatch} evidencePins={[pin]} />);
    expect(html).toContain('Approval Blocked');
    expect(html).toContain('MISMATCH');
    expect(html).toContain('−$5.00');
  });
});
