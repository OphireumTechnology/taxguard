import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A17ResearchCitationsView,
  verifyA17ResearchData,
  type A17ResearchData,
} from '../components/workspace/A17ResearchCitationsView';

const sample: A17ResearchData = {
  tax_issue: 'Substantiation requirements for business travel under IRC §274(d).',
  authority_count: 1,
  authorities: ['IRC §274(d)'],
  source_checks: [
    {
      citation: 'IRC §274(d)',
      applicability: 'FULL_YEAR',
      jurisdiction: 'US',
      version: '2025-r1',
      effective_from: '2025-01-01',
      effective_through: null,
      evidence_source_ids: ['ev-doc-1'],
    },
  ],
  applicability_date: '2025-06-15',
  missing_version_citations: [],
  missing_evidence_citations: [],
  review_gaps: [],
  tax_year: 2025,
  sources_verified: false,
  position_approved: false,
};

describe('verifyA17ResearchData (Claude 57.0 contract)', () => {
  it('accepts valid unverified research memos matching source_checks and coverage rules', () => {
    expect(verifyA17ResearchData(sample, 2025).valid).toBe(true);
  });

  it('rejects tampered verification flags, year mismatch, coverage mismatch, and out-of-year event date', () => {
    expect(verifyA17ResearchData({ ...sample, sources_verified: true }, 2025).valid).toBe(false);
    expect(verifyA17ResearchData({ ...sample, position_approved: true }, 2025).valid).toBe(false);
    expect(verifyA17ResearchData(sample, 2026).valid).toBe(false);
    expect(verifyA17ResearchData({ ...sample, applicability_date: '2026-01-01' }, 2025).valid).toBe(false);
    expect(
      verifyA17ResearchData(
        {
          ...sample,
          source_checks: [{ ...sample.source_checks[0], applicability: 'PARTIAL_YEAR' }],
        },
        2025,
      ).valid,
    ).toBe(false);
  });
});

describe('A17ResearchCitationsView', () => {
  it('preserves workforceBrowser.test.ts region and wording while displaying citations and gaps', () => {
    const html = renderToStaticMarkup(
      <A17ResearchCitationsView
        data={{ ...sample, review_gaps: ['AUTHORITY_EVIDENCE_REQUIRED'] }}
        expectedTaxYear={2025}
      />,
    );
    expect(html).toContain('aria-label="Tax research memo"');
    expect(html).toContain('Calendar year 2025 · Unverified references. CPA/EA review required.');
    expect(html).toContain('IRC §274(d)');
    expect(html).toContain('Full year');
    expect(html).toContain('ev-doc-1');
    expect(html).toContain('Open before anyone relies on it:');
    expect(html).toContain('A citation names no supporting document.');
  });

  it('matches workforceBrowser.test.ts exact listitem innerText for partial-year citation', () => {
    const browserSample: A17ResearchData = {
      tax_issue: 'Check transition rule',
      authority_count: 1,
      authorities: ['Example'],
      source_checks: [
        {
          citation: 'Example',
          applicability: 'PARTIAL_YEAR',
          jurisdiction: 'US',
          version: 'v2',
          effective_from: '2025-06-01',
          effective_through: null,
          evidence_source_ids: [],
        },
      ],
      tax_year: 2025,
      sources_verified: false,
      position_approved: false,
    };
    const html = renderToStaticMarkup(<A17ResearchCitationsView data={browserSample} expectedTaxYear={2025} />);
    const liMatch = html.match(/<li[^>]*>(.*?)<\/li>/);
    expect(liMatch).not.toBeNull();
    const plainText = liMatch![1].replace(/<[^>]+>/g, '');
    expect(plainText).toBe('Example · US · v2 · 2025-06-01 to open · Partial year');
  });

  it('fails closed on inconsistent citation payloads', () => {
    const html = renderToStaticMarkup(
      <A17ResearchCitationsView data={{ ...sample, position_approved: true }} expectedTaxYear={2025} />,
    );
    expect(html).toContain('Citation details are inconsistent or missing. Run A17 again before review.');
    expect(html).toContain('role="alert"');
  });
});
