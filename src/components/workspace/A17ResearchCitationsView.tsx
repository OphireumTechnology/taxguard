import React from 'react';
import { Alert, Badge, Card } from '../ui';

/**
 * Exact contract emitted by A17 runA17TaxResearch (`structured_data`)
 * on `origin/claude/master-development-57.0` (`57c47044`).
 */
export interface A17SourceCheck {
  citation: string;
  applicability: 'VERSION_REQUIRED' | 'OUTSIDE_YEAR' | 'PARTIAL_YEAR' | 'FULL_YEAR';
  jurisdiction?: string;
  version?: string;
  effective_from?: string;
  effective_through?: string | null;
  evidence_source_ids?: string[];
}

export interface A17ResearchData {
  tax_issue: string;
  authority_count: number;
  authorities: string[];
  source_checks: A17SourceCheck[];
  applicability_date?: string | null;
  missing_version_citations?: string[];
  missing_evidence_citations?: string[];
  review_gaps?: string[];
  tax_year: number;
  sources_verified: boolean;
  position_approved: boolean;
}

const GAP_LABELS: Record<string, string> = {
  AUTHORITY_VERSION_MISSING: 'A citation has no version.',
  AUTHORITY_EVIDENCE_REQUIRED: 'A citation names no supporting document.',
  AUTHORITY_NOT_YET_EFFECTIVE: 'A source was not yet in force on the given day.',
  AUTHORITY_EXPIRED: 'A source was no longer in force on the given day.',
};

const COVERAGE_LABEL: Record<string, string> = {
  VERSION_REQUIRED: 'Version required',
  OUTSIDE_YEAR: 'Outside year',
  PARTIAL_YEAR: 'Partial year',
  FULL_YEAR: 'Full year',
};

function isValidIsoDate(s: unknown): s is string {
  return (
    typeof s === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}

/**
 * Independently verifies A17 research memo invariants matching Claude `57c47044`
 * (`CaseAiWorkforcePanel.tsx:researchRows`):
 * - `sources_verified === false` and `position_approved === false`
 * - `source_checks` matches `authorities` 1-to-1 and computes exact calendar coverage
 * - `applicability_date` (when present) falls inside `tax_year`
 */
export function verifyA17ResearchData(
  data: A17ResearchData | null | undefined,
  expectedTaxYear?: number,
  evidencePins?: readonly { source_id: string }[],
): { valid: boolean; gaps: string[] } {
  if (!data || typeof data !== 'object') return { valid: false, gaps: ['RESEARCH_INVALID_DATA'] };
  if (data.sources_verified !== false || data.position_approved !== false) {
    return { valid: false, gaps: ['RESEARCH_UNAUTHORIZED_APPROVAL_FLAG'] };
  }
  if (typeof data.tax_issue !== 'string' || !data.tax_issue.trim()) {
    return { valid: false, gaps: ['TAX_RESEARCH_ISSUE_REQUIRED'] };
  }
  if (!Number.isSafeInteger(data.tax_year) || (expectedTaxYear !== undefined && data.tax_year !== expectedTaxYear)) {
    return { valid: false, gaps: ['RESEARCH_TAX_YEAR_MISMATCH'] };
  }
  if (
    !Array.isArray(data.source_checks) ||
    !Array.isArray(data.authorities) ||
    data.authority_count !== data.source_checks.length ||
    data.authorities.length !== data.authority_count
  ) {
    return { valid: false, gaps: ['RESEARCH_INVALID_CITATIONS'] };
  }
  if (data.applicability_date !== undefined && data.applicability_date !== null) {
    if (!isValidIsoDate(data.applicability_date) || Number(data.applicability_date.slice(0, 4)) !== data.tax_year) {
      return { valid: false, gaps: ['TAX_RESEARCH_INVALID_APPLICABILITY_DATE'] };
    }
  }

  const year = data.tax_year;
  const gaps = new Set<string>(Array.isArray(data.review_gaps) ? data.review_gaps.map(String) : []);

  for (const [index, check] of data.source_checks.entries()) {
    const citation = data.authorities[index];
    if (typeof citation !== 'string' || !citation.trim() || check?.citation !== citation) {
      return { valid: false, gaps: ['RESEARCH_INVALID_CITATIONS'] };
    }
    const refs: unknown = check.evidence_source_ids;
    if (refs !== undefined && (!Array.isArray(refs) || refs.some(id => typeof id !== 'string' ||
        (evidencePins && !evidencePins.some(pin => pin?.source_id === id))))) {
      return { valid: false, gaps: ['TAX_RESEARCH_INVALID_EVIDENCE'] };
    }
    if (check.applicability === 'VERSION_REQUIRED') continue;
    const { effective_from: start, effective_through: end, jurisdiction, version } = check;
    if (
      !isValidIsoDate(start) ||
      (end !== null && (!isValidIsoDate(end) || end < start)) ||
      typeof jurisdiction !== 'string' ||
      !/^[A-Z]{2}(-[A-Z]{2})?$/.test(jurisdiction) ||
      typeof version !== 'string' ||
      !version.trim()
    ) {
      return { valid: false, gaps: ['TAX_RESEARCH_INVALID_SOURCE'] };
    }
    const coverage =
      start > `${year}-12-31` || (end && end < `${year}-01-01`)
        ? 'OUTSIDE_YEAR'
        : start > `${year}-01-01` || (end && end < `${year}-12-31`)
          ? 'PARTIAL_YEAR'
          : 'FULL_YEAR';
    if (check.applicability !== coverage) {
      return { valid: false, gaps: ['RESEARCH_COVERAGE_MISMATCH'] };
    }
  }

  return { valid: true, gaps: [...gaps] };
}

/**
 * Read-only presentation component for A17 tax research memos aligned to
 * `origin/claude/master-development-57.0` (`57c47044`). Preserves exact
 * `workforceBrowser.test.ts` accessible region and status strings.
 */
export function A17ResearchCitationsView({
  data,
  expectedTaxYear,
  evidencePins,
}: {
  data: A17ResearchData | null | undefined;
  expectedTaxYear?: number;
  evidencePins?: readonly { source_id: string }[];
}) {
  const verified = verifyA17ResearchData(data, expectedTaxYear, evidencePins);

  if (!verified.valid || !data) {
    return (
      <section aria-label="Tax research memo">
        <Alert tone="error" title="Citation details are inconsistent or missing">
          Citation details are inconsistent or missing. Run A17 again before review.
        </Alert>
      </section>
    );
  }

  return (
    <section aria-label="Tax research memo" className="space-y-3 break-words">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[#CBD5E1] tabular-nums">
          Calendar year {data.tax_year} · Unverified references. CPA/EA review required.
          {data.applicability_date ? ` · Event date ${data.applicability_date}` : ''}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="warning">Unverified Sources</Badge>
          <Badge tone="neutral">Position Not Approved</Badge>
        </div>
      </div>

      <Card surface="elevated" className="space-y-2">
        <p className="text-sm text-[#F8FAFC]">{data.tax_issue}</p>
        <p className="text-xs text-[#94A3B8]">
          Acknowledging this memo approves no tax position.
        </p>
      </Card>

      {data.source_checks.length === 0 ? (
        <p className="text-sm text-[#94A3B8]">No citations supplied.</p>
      ) : (
        <Card surface="deep" className="space-y-2">
          <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
            {data.source_checks.map((check, index) => {
              const detail =
                check.applicability === 'VERSION_REQUIRED'
                  ? 'Version required'
                  : [
                      check.jurisdiction,
                      check.version,
                      `${check.effective_from} to ${check.effective_through ?? 'open'}`,
                      COVERAGE_LABEL[check.applicability] ?? check.applicability,
                    ].join(' · ');
              const refs = check.evidence_source_ids ?? [];
              return (
                <li key={index} className="space-y-0.5 tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong className="text-[#F8FAFC]">{check.citation}</strong> · {detail}
                    </span>
                    <Badge tone={check.applicability === 'FULL_YEAR' ? 'info' : 'warning'}>
                      {COVERAGE_LABEL[check.applicability] ?? check.applicability}
                    </Badge>
                  </div>
                  {refs.length > 0 && (
                    <span className="block font-mono text-[#94A3B8]">Evidence: {refs.join(', ')}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {verified.gaps.length > 0 && (
        <Alert tone="warning" title="Open before anyone relies on it">
          Open before anyone relies on it: {verified.gaps.map(g => GAP_LABELS[g] ?? g).join(' ')}
        </Alert>
      )}
    </section>
  );
}
