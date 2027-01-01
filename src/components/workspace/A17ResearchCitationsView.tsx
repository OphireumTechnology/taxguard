import React from 'react';
import { Alert, Badge, Card } from '../ui';

/**
 * Exact additive contract emitted by A17 runA17TaxResearch (`structured_data`)
 * on `origin/review/a17-research-evidence-integrity-20270101` (`de1ad2ec`).
 */
export interface A17CandidateVersionCheck {
  citation: string;
  jurisdiction: string;
  effective_from: string;
  effective_through: string | null;
  evidence_source_ids: string[];
  conflicts: string[];
}

export interface A17EvidencePin {
  source_id: string;
}

export interface A17ResearchData {
  tax_issue: string;
  tax_year: number;
  jurisdiction: string | null;
  research_date: string | null;
  applicability_date: string | null;
  candidate_version_checks: A17CandidateVersionCheck[];
  missing_version_citations: string[];
  missing_evidence_citations: string[];
  review_gaps: string[];
  authority_count: number;
  authorities: string[];
  authority_verified: boolean;
  position_approved: boolean;
}

function validIsoDate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

/**
 * Independently verifies A17 research memo invariants:
 * - No authority may be presented as verified (`authority_verified === false`).
 * - No tax position may be presented as approved (`position_approved === false`).
 * - Applicability date (when supplied) must be within the case tax year.
 * - Linked evidence references must belong to authorized `evidencePins` when provided.
 */
export function verifyA17ResearchData(
  data: A17ResearchData | null | undefined,
  evidencePins?: readonly A17EvidencePin[],
): { valid: boolean; gaps: string[] } {
  if (!data || typeof data !== 'object') return { valid: false, gaps: ['RESEARCH_INVALID_DATA'] };
  if (data.authority_verified !== false || data.position_approved !== false) {
    return { valid: false, gaps: ['RESEARCH_UNAUTHORIZED_APPROVAL_FLAG'] };
  }
  if (typeof data.tax_issue !== 'string' || !data.tax_issue.trim()) {
    return { valid: false, gaps: ['TAX_RESEARCH_ISSUE_REQUIRED'] };
  }
  if (!Number.isSafeInteger(data.tax_year) || data.tax_year < 1900 || data.tax_year > 2100) {
    return { valid: false, gaps: ['RESEARCH_INVALID_TAX_YEAR'] };
  }
  if (data.research_date !== null && !validIsoDate(data.research_date)) {
    return { valid: false, gaps: ['TAX_RESEARCH_INVALID_DATE'] };
  }
  if (data.applicability_date !== null) {
    if (!validIsoDate(data.applicability_date) || Number(data.applicability_date.slice(0, 4)) !== data.tax_year) {
      return { valid: false, gaps: ['TAX_RESEARCH_INVALID_APPLICABILITY_DATE'] };
    }
  }
  if (!Array.isArray(data.authorities) || !Array.isArray(data.candidate_version_checks)) {
    return { valid: false, gaps: ['RESEARCH_INVALID_CITATIONS'] };
  }

  let authorized: Set<string> | null = null;
  if (evidencePins !== undefined) {
    if (!Array.isArray(evidencePins) || evidencePins.some(p => !p || typeof p.source_id !== 'string' || !p.source_id.trim())) {
      return { valid: false, gaps: ['TAX_RESEARCH_INVALID_EVIDENCE'] };
    }
    authorized = new Set(evidencePins.map(p => p.source_id));
  }

  const gaps = new Set<string>(Array.isArray(data.review_gaps) ? data.review_gaps.filter(g => typeof g === 'string') : []);
  gaps.add('AUTHORITY_VERSION_UNVERIFIED');
  if (data.research_date && data.applicability_date && data.applicability_date > data.research_date) {
    gaps.add('APPLICABILITY_AFTER_RESEARCH');
  }

  for (const check of data.candidate_version_checks) {
    if (
      !check ||
      typeof check.citation !== 'string' ||
      !check.citation.trim() ||
      !validIsoDate(check.effective_from) ||
      (check.effective_through !== null && (!validIsoDate(check.effective_through) || check.effective_through < check.effective_from)) ||
      !Array.isArray(check.evidence_source_ids)
    ) {
      return { valid: false, gaps: ['TAX_RESEARCH_INVALID_VERSION'] };
    }
    if (authorized && check.evidence_source_ids.some(id => !authorized!.has(id))) {
      return { valid: false, gaps: ['TAX_RESEARCH_INVALID_EVIDENCE'] };
    }
  }

  if (data.authorities.length === 0) gaps.add('CITATION_REQUIRED');
  if (Array.isArray(data.missing_version_citations) && data.missing_version_citations.length > 0) {
    gaps.add('AUTHORITY_VERSION_MISSING');
  }
  if (Array.isArray(data.missing_evidence_citations) && data.missing_evidence_citations.length > 0) {
    gaps.add('AUTHORITY_EVIDENCE_REQUIRED');
  }

  return { valid: true, gaps: [...gaps] };
}

/**
 * Read-only presentation component for A17 tax research memos (`origin/review/a17-research-evidence-integrity-20270101`).
 * Never represents candidate citations as verified tax authority or approved positions.
 * Acknowledgement is strictly an evidence-gathering review disposition.
 */
export function A17ResearchCitationsView({
  data,
  evidencePins,
}: {
  data: A17ResearchData | null | undefined;
  evidencePins?: readonly A17EvidencePin[];
}) {
  const check = verifyA17ResearchData(data, evidencePins);

  if (!check.valid || !data) {
    return (
      <section aria-label="A17 tax research citations">
        <Alert tone="error" title="Tax research memo integrity could not be verified">
          Authority verification flags, dates, candidate version checks, or evidence references failed validation. Do not rely on this memo.
        </Alert>
      </section>
    );
  }

  return (
    <section aria-labelledby="a17-research-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="a17-research-heading" className="font-serif text-lg font-bold text-[#F8FAFC]">
            Tax Research Citation Review (A17)
          </h3>
          <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
            Tax year {data.tax_year}
            {data.jurisdiction ? ` · ${data.jurisdiction}` : ' · Jurisdiction unspecified'}
            {data.applicability_date ? ` · Applicability ${data.applicability_date}` : ''}
            {data.research_date ? ` · Researched ${data.research_date}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="warning">Authority Unverified</Badge>
          <Badge tone="neutral">Position Not Approved</Badge>
        </div>
      </div>

      <Alert tone="warning" title="Acknowledgement only — position approval is disabled">
        No verified official authority provider is connected to A17. Reviewers may acknowledge, return for correction, or reject this memo, but acknowledgement does not verify authority or approve a tax position.
      </Alert>

      <Card surface="elevated" className="space-y-2">
        <h4 className="text-sm font-bold text-[#F8FAFC]">Research Issue</h4>
        <p className="text-sm text-[#CBD5E1] whitespace-pre-wrap">{data.tax_issue}</p>
      </Card>

      {check.gaps.length > 0 && (
        <Card surface="deep" className="space-y-2">
          <h4 className="text-sm font-bold text-[#F8FAFC]">Review Gaps</h4>
          <div className="flex flex-wrap gap-2">
            {check.gaps.map(gap => (
              <Badge key={gap} tone={gap === 'CITATION_REQUIRED' || gap.includes('MISMATCH') || gap.includes('EXPIRED') ? 'error' : 'warning'}>
                {gap}
              </Badge>
            ))}
          </div>
        </Card>
      )}

      <Card surface="elevated" className="space-y-3">
        <h4 className="text-sm font-bold text-[#F8FAFC]">Candidate Version Checks</h4>
        {data.candidate_version_checks.length === 0 ? (
          <p className="text-sm text-[#94A3B8]">No candidate authority version metadata supplied.</p>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">A17 candidate authority versions, effective windows, evidence links, and conflicts</caption>
              <thead className="bg-[#102D4F] text-xs uppercase tracking-wider text-[#A9B7C8]">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left">Citation</th>
                  <th scope="col" className="px-3 py-2 text-left">Jurisdiction</th>
                  <th scope="col" className="px-3 py-2 text-left">Effective Window</th>
                  <th scope="col" className="px-3 py-2 text-left">Evidence</th>
                  <th scope="col" className="px-3 py-2 text-left">Conflicts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(148,163,184,0.16)] text-[#F8FAFC]">
                {data.candidate_version_checks.map((v, idx) => (
                  <tr key={`${v.citation}-${idx}`}>
                    <td className="px-3 py-2 font-medium">{v.citation}</td>
                    <td className="px-3 py-2 font-mono text-xs">{v.jurisdiction}</td>
                    <td className="px-3 py-2 tabular-nums text-xs">
                      {v.effective_from} → {v.effective_through ?? 'open'}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {v.evidence_source_ids.length > 0 ? (
                        <span className="font-mono text-[#CBD5E1]">{v.evidence_source_ids.join(', ')}</span>
                      ) : (
                        <Badge tone="error">Evidence Missing</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2 text-xs">
                      {v.conflicts.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {v.conflicts.map(c => (
                            <Badge key={c} tone="error">{c}</Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-[#94A3B8]">None flagged</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  );
}
