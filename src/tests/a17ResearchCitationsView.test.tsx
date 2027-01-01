import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  A17ResearchCitationsView,
  verifyA17ResearchData,
  type A17ResearchData,
} from '../components/workspace/A17ResearchCitationsView';

const sample: A17ResearchData = {
  tax_issue: 'Deductibility of business travel expenses under IRC §162.',
  tax_year: 2025,
  jurisdiction: 'US-FED',
  research_date: '2026-02-15',
  applicability_date: '2025-12-31',
  candidate_version_checks: [
    {
      citation: 'IRC §162(a)',
      jurisdiction: 'US-FED',
      effective_from: '2025-01-01',
      effective_through: null,
      evidence_source_ids: ['ev-res-1'],
      conflicts: [],
    },
  ],
  missing_version_citations: [],
  missing_evidence_citations: [],
  review_gaps: ['AUTHORITY_VERSION_UNVERIFIED'],
  authority_count: 1,
  authorities: ['IRC §162(a)'],
  authority_verified: false,
  position_approved: false,
};

describe('verifyA17ResearchData', () => {
  it('accepts unverified advisory memos with valid dates and authorized evidence refs', () => {
    const res = verifyA17ResearchData(sample, [{ source_id: 'ev-res-1' }]);
    expect(res.valid).toBe(true);
    expect(res.gaps).toContain('AUTHORITY_VERSION_UNVERIFIED');
  });

  it('rejects tampered authority_verified or position_approved flags, out-of-year applicability date, and unauthorized refs', () => {
    expect(verifyA17ResearchData({ ...sample, authority_verified: true }).valid).toBe(false);
    expect(verifyA17ResearchData({ ...sample, position_approved: true }).valid).toBe(false);
    expect(verifyA17ResearchData({ ...sample, applicability_date: '2026-01-01' }).valid).toBe(false);
    expect(verifyA17ResearchData(sample, [{ source_id: 'ev-other' }]).valid).toBe(false);
  });
});

describe('A17ResearchCitationsView', () => {
  it('renders unverified advisory memo, version checks, dates, and acknowledgement-only warning', () => {
    const html = renderToStaticMarkup(
      <A17ResearchCitationsView data={sample} evidencePins={[{ source_id: 'ev-res-1' }]} />,
    );
    expect(html).toContain('Tax Research Citation Review (A17)');
    expect(html).toContain('Authority Unverified');
    expect(html).toContain('Position Not Approved');
    expect(html).toContain('acknowledgement does not verify authority');
    expect(html).toContain('IRC §162(a)');
    expect(html).toContain('2025-12-31');
    expect(html).toContain('2026-02-15');
    expect(html).toContain('ev-res-1');
  });

  it('fails closed on tampered approval flags', () => {
    const html = renderToStaticMarkup(
      <A17ResearchCitationsView data={{ ...sample, position_approved: true }} />,
    );
    expect(html).toContain('Tax research memo integrity could not be verified');
    expect(html).toContain('role="alert"');
  });
});
