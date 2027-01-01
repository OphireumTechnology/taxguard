import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { A22DeductionEvidenceView } from '../components/workspace/A22DeductionEvidenceView';
import { A23CreditEvidenceView } from '../components/workspace/A23CreditEvidenceView';
import { A25PayrollEvidenceView } from '../components/workspace/A25PayrollEvidenceView';
import type { ScopedEvidencePin } from '../components/workspace/factEvidenceSupport';

const pin = (id: string, v = 1): ScopedEvidencePin => ({
  source_id: id,
  document_record_id: `rec-${id}`,
  document_version: v,
  source_hash: `hash-${id}-123456`,
});

describe('A22 / A23 / A25 additive evidence views', () => {
  it('stays hidden (null) for legacy MD57 payloads', () => {
    const legacy = { tax_year: 2025, filing_status: 'MFJ' };
    expect(renderToStaticMarkup(<A22DeductionEvidenceView structuredData={legacy} evidencePins={[pin('a')]} />)).toBe('');
    expect(renderToStaticMarkup(<A23CreditEvidenceView structuredData={legacy} evidencePins={[pin('a')]} />)).toBe('');
    expect(renderToStaticMarkup(<A25PayrollEvidenceView structuredData={legacy} evidencePins={[pin('a')]} />)).toBe('');
  });

  it('renders A22 deduction evidence pins and surfaces unpinned facts', () => {
    const p = pin('salt-doc', 2);
    const html = renderToStaticMarkup(
      <A22DeductionEvidenceView
        evidencePins={[p]}
        structuredData={{
          fact_evidence: [
            { field: 'state_local_tax_paid_cents', evidence_source_ids: ['salt-doc'], evidence_pins: [p] },
            { field: 'charitable_contributions_cents', evidence_source_ids: [], evidence_pins: [] },
          ],
          missing_facts: ['mortgage_interest_cents'],
          facts_without_evidence: ['charitable_contributions_cents'],
        }}
      />,
    );
    expect(html).toContain('Deduction Evidence Pins (A22)');
    expect(html).toContain('salt-doc');
    expect(html).toContain('Evidence Review Required');
    expect(html).toContain('mortgage_interest_cents');
    expect(html).toContain('Unverified');
  });

  it('renders A23 credit engine mismatch and rejects unauthorized return_use', () => {
    const inc = pin('inc-doc', 3);
    const eng = pin('eng-doc', 1);
    const ok = renderToStaticMarkup(
      <A23CreditEvidenceView
        evidencePins={[inc, eng]}
        structuredData={{
          fact_evidence: [{ field: 'credit_magi_cents', evidence_source_ids: ['inc-doc'], evidence_pins: [inc] }],
          missing_facts: [],
          review_blockers: [],
          return_use: 'BLOCKED',
          engine_execution_verified: false,
          engine_reference: { source_id: 'eng-doc', evidence_pin: eng },
          reconciliation: 'MISMATCH',
          screening_minus_engine_cents: -500,
        }}
      />,
    );
    expect(ok).toContain('MISMATCH');
    expect(ok).toContain('−$5.00');
    expect(ok).toContain('Review Blocked');

    const bad = renderToStaticMarkup(
      <A23CreditEvidenceView
        evidencePins={[inc]}
        structuredData={{ fact_evidence: [], return_use: 'ALLOWED' }}
      />,
    );
    expect(bad).toContain('Credit evidence integrity check failed');
  });

  it('renders A25 annual overlap, unsupported quarters, and offsetting variance alert', () => {
    const f = pin('form941', 1);
    const w = pin('w3', 2);
    const html = renderToStaticMarkup(
      <A25PayrollEvidenceView
        evidencePins={[f, w]}
        structuredData={{
          annual_fact_evidence: [
            { field: 'form_941_total_wages_cents', evidence_source_ids: ['form941'], evidence_pins: [f] },
            { field: 'form_w3_total_wages_cents', evidence_source_ids: ['w3'], evidence_pins: [w] },
          ],
          review_blockers: ['SEPARATE_QUARTER_REGISTER_SOURCES_REQUIRED'],
          annual_sources_overlap: true,
          unsupported_quarters: [1, 3],
          missing_annual_facts: [],
          offsetting_quarter_variances: true,
          observed_absolute_withholding_variance_cents: 400,
          return_use: 'BLOCKED',
        }}
      />,
    );
    expect(html).toContain('Annual &amp; Quarterly Source Separation (A25)');
    expect(html).toContain('Q1, Q3');
    expect(html).toContain('overlapping source document');
    expect(html).toContain('$4.00');
    expect(html).toContain('Offsetting quarter variances detected');
  });
});
