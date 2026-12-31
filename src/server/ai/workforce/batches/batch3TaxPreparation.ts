import type { Json } from '../../../../ai/types';
import {
  WorkforceError,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
} from '../contracts';

const SRC = 'src/server/ai/workforce/batches/batch3TaxPreparation.ts';

function intOr(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : fallback;
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
}

/** Deterministic standard deduction lookup (2024/2025/2026 IRS Rev. Proc. reference constants, integer cents). */
const STANDARD_DEDUCTION_CENTS: Record<number, Record<string, number>> = {
  2024: { SINGLE: 1_460_000, MFJ: 2_920_000, MFS: 1_460_000, HOH: 2_190_000 },
  // https://www.irs.gov/newsroom/working-families-tax-cuts-individuals-and-workers
  2025: { SINGLE: 1_575_000, MFJ: 3_150_000, MFS: 1_575_000, HOH: 2_362_500 },
  2026: { SINGLE: 1_610_000, MFJ: 3_220_000, MFS: 1_610_000, HOH: 2_415_000 },
};

/** A17: Tax Research Agent — verifies versioned authority citations & routes missing/ambiguous authority to CPA/EA. */
export function runA17TaxResearch(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const issue = typeof payload.tax_issue === 'string' ? payload.tax_issue.trim() : '';
  if (!issue) throw new WorkforceError('TAX_RESEARCH_ISSUE_REQUIRED', 400);
  if (issue.length > 4000) throw new WorkforceError('TAX_RESEARCH_INVALID_ISSUE', 400);
  const raw = payload.authority_citations;
  if (raw !== undefined && (!Array.isArray(raw) || raw.length > 50 ||
      Array.from(raw).some(x => typeof x !== 'string' || !x.trim() || x.length > 300))) {
    throw new WorkforceError('TAX_RESEARCH_INVALID_CITATIONS', 400);
  }
  const authorities = [...new Set(strArray(raw).map(x => x.trim()))];
  const year = ctx.scope.tax_year;
  const jurisdiction = payload.jurisdiction;
  if (jurisdiction !== undefined && (typeof jurisdiction !== 'string' || !/^[A-Z][A-Z0-9_-]{1,31}$/.test(jurisdiction))) {
    throw new WorkforceError('TAX_RESEARCH_INVALID_JURISDICTION', 400);
  }
  const validDate = (v: unknown): v is string => typeof v === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 10) === v;
  const date = payload.research_date;
  const requestedApplicability = payload.applicability_date;
  if (requestedApplicability !== undefined &&
      (!validDate(requestedApplicability) || Number(requestedApplicability.slice(0, 4)) !== year)) {
    throw new WorkforceError('TAX_RESEARCH_INVALID_APPLICABILITY_DATE', 400);
  }
  // Legacy requests supplying only research_date retain their case-year rule.
  // An explicit case-year applicability date lets later research assess the
  // historical version rather than accidentally applying the current version.
  if (date !== undefined && (!validDate(date) ||
      (requestedApplicability === undefined && Number(date.slice(0, 4)) !== year))) {
    throw new WorkforceError('TAX_RESEARCH_INVALID_DATE', 400);
  }
  const applicability = requestedApplicability ?? date;
  const gaps = ['AUTHORITY_VERSION_UNVERIFIED'];
  if (!jurisdiction) gaps.push('JURISDICTION_REQUIRED');
  if (!date) gaps.push('RESEARCH_DATE_REQUIRED');
  if (typeof date === 'string' && typeof applicability === 'string' && applicability > date) {
    gaps.push('APPLICABILITY_AFTER_RESEARCH');
  }

  // Selected case evidence is not an approved authority registry. Record only
  // the references actually linked to each candidate; never infer verification
  // from the caller's metadata or from the presence of a selected document.
  const authorized = new Set(ctx.evidence.map(e => e.source_id));
  const cited = new Set<string>();
  const versions = payload.candidate_versions;
  const checks: Json[] = [];
  const seen = new Set<string>();
  const evidenced = new Set<string>();
  if (versions !== undefined) {
    const invalid = () => new WorkforceError('TAX_RESEARCH_INVALID_VERSION', 400);
    if (!Array.isArray(versions) || versions.length > 50) throw invalid();
    for (const version of versions) {
      if (!version || typeof version !== 'object' || Array.isArray(version)) throw invalid();
      const { citation, jurisdiction: region, effective_from: start, effective_through: end } = version;
      if (!authorities.includes(citation) || seen.has(citation) ||
          typeof region !== 'string' || !/^[A-Z][A-Z0-9_-]{1,31}$/.test(region) ||
          !validDate(start) || (end != null && (!validDate(end) || end < start))) throw invalid();
      seen.add(citation);
      const refs = version.evidence_source_ids;
      if (refs !== undefined && (!Array.isArray(refs) || refs.length > 50 ||
        Array.from(refs).some(id => typeof id !== 'string' || !authorized.has(id)))) {
        throw new WorkforceError('TAX_RESEARCH_INVALID_EVIDENCE', 400);
      }
      const linked = refs === undefined ? [] : [...new Set<string>(refs)];
      if (linked.length) evidenced.add(citation);
      for (const id of linked) cited.add(id);
      const conflicts: string[] = [];
      if (jurisdiction && jurisdiction !== region) conflicts.push('AUTHORITY_JURISDICTION_MISMATCH');
      if (typeof applicability === 'string' && applicability < start) conflicts.push('AUTHORITY_NOT_YET_EFFECTIVE');
      if (typeof applicability === 'string' && end != null && applicability > end) conflicts.push('AUTHORITY_EXPIRED');
      for (const conflict of conflicts) if (!gaps.includes(conflict)) gaps.push(conflict);
      checks.push({ citation, jurisdiction: region, effective_from: start, effective_through: end ?? null,
        evidence_source_ids: linked, conflicts });
    }
  }

  const missingVersions = authorities.filter(citation => !seen.has(citation));
  const missingEvidence = authorities.filter(citation => !evidenced.has(citation));
  if (missingVersions.length) gaps.push('AUTHORITY_VERSION_MISSING');
  if (missingEvidence.length) gaps.push('AUTHORITY_EVIDENCE_REQUIRED');
  const missing = !authorities.length;
  if (missing) gaps.push('CITATION_REQUIRED');
  return {
    status: missing ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: `Tax year ${year} research has ${authorities.length} candidate citations. Independent authority verification is required; research acknowledgement is not position approval.`,
    findings: [{
      code: missing ? 'AUTHORITY_CITATION_REQUIRED' : 'RESEARCH_AUTHORITY_UNVERIFIED',
      severity: missing ? 'HIGH' : 'WARNING',
      summary: gaps.join(', '),
      evidence_source_ids: [...cited],
      authority_citations: authorities,
      recommended_human_action: 'Confirm jurisdiction, applicability dates, cited workpapers and approved source versions before adopting a position. Acknowledgement does not certify tax authority.',
    }],
    structured_data: { tax_issue: issue, tax_year: year, jurisdiction: jurisdiction ?? null,
      research_date: date ?? null, applicability_date: applicability ?? null,
      candidate_version_checks: checks, missing_version_citations: missingVersions,
      missing_evidence_citations: missingEvidence, review_gaps: gaps, authority_count: authorities.length,
      authorities, authority_verified: false, position_approved: false },
    authority_citations: authorities,
  };
}

/** A18: Reference-only federal scenarios, with case-fact evidence and a CPA/EA review gate. */
export function runA18FederalTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const filingStatus = typeof payload.filing_status === 'string' ? payload.filing_status.trim().toUpperCase() : 'UNKNOWN';
  if (filingStatus.length > 32) throw new WorkforceError('FEDERAL_TAX_INVALID_FILING_STATUS', 400);
  const grossIncome = intOr(payload.gross_income_cents, -1);
  if (grossIncome < 0) throw new WorkforceError('FEDERAL_TAX_INVALID_INCOME', 400);
  function optionalCents(field: string): number {
    if (payload[field] === undefined) return 0;
    const cents = intOr(payload[field], -1);
    if (cents < 0) throw new WorkforceError('FEDERAL_TAX_INVALID_DEDUCTION', 400);
    return cents;
  }
  const adjustments = optionalCents('above_the_line_adjustments_cents');
  const itemized = optionalCents('itemized_deductions_cents');

  // The dispatcher resolves document versions in the current authorized case.
  // A selected document is not proof of a particular fact unless the caller
  // explicitly links it, and a link itself never verifies the fact or tax law.
  const factFields = ['filing_status', 'gross_income_cents', 'above_the_line_adjustments_cents',
    'itemized_deductions_cents'] as const;
  const present = (field: typeof factFields[number]): boolean =>
    field === 'filing_status' ? filingStatus !== 'UNKNOWN' && filingStatus.length > 0 : payload[field] !== undefined;
  const sourceMap = new Map(ctx.evidence.map(e => [e.source_id, e]));
  const links = new Map<string, string[]>();
  const rawLinks = payload.fact_evidence;
  if (rawLinks !== undefined) {
    if (!rawLinks || typeof rawLinks !== 'object' || Array.isArray(rawLinks)) {
      throw new WorkforceError('FEDERAL_TAX_INVALID_FACT_EVIDENCE', 400);
    }
    for (const [field, raw] of Object.entries(rawLinks)) {
      const fact = factFields.find(f => f === field);
      if (!fact || !present(fact) || !Array.isArray(raw) || raw.length > 50 ||
          Array.from(raw).some(id => typeof id !== 'string' || !sourceMap.has(id))) {
        throw new WorkforceError('FEDERAL_TAX_INVALID_FACT_EVIDENCE', 400);
      }
      links.set(field, [...new Set(raw as string[])].sort());
    }
  }
  const missingFacts = factFields.filter(field => !present(field));
  const missingEvidence = factFields.filter(field => present(field) && !links.get(field)?.length);
  const factEvidence = factFields.filter(present).map(field => ({
    field,
    evidence_source_ids: links.get(field) ?? [],
    evidence_pins: (links.get(field) ?? []).map(id => {
      const e = sourceMap.get(id)!;
      return { source_id: e.source_id, document_record_id: e.document_record_id,
        document_version: e.document_version, source_hash: e.source_hash };
    }),
  }));
  const citedIds = [...new Set(factEvidence.flatMap(f => f.evidence_source_ids))].sort();
  const gaps = ['APPROVED_FEDERAL_RULE_SET_REQUIRED', 'DEDUCTION_ELIGIBILITY_UNVERIFIED'];
  if (missingFacts.length) gaps.push('FEDERAL_FACTS_MISSING');
  if (missingEvidence.length) gaps.push('FEDERAL_FACT_EVIDENCE_REQUIRED');
  const facts = {
    fact_evidence: factEvidence, missing_facts: missingFacts, facts_without_evidence: missingEvidence,
    assumed_zero_inputs: missingFacts.filter(f => f !== 'filing_status'),
    review_gaps: gaps, facts_verified: false, authority_verified: false,
    rule_set_approved: false, position_approved: false, eligibility_verified: false,
    calculation_mode: 'REFERENCE_ONLY', return_use: 'BLOCKED',
  };
  const yearTable = STANDARD_DEDUCTION_CENTS[ctx.scope.tax_year];
  if (!yearTable || !yearTable[filingStatus]) {
    return {
      status: 'REVIEW_REQUIRED',
      summary: `Federal reference table unavailable for tax year ${ctx.scope.tax_year} / filing status ${filingStatus}; routed to CPA/EA.`,
      findings: [
        {
          code: 'MISSING_FEDERAL_YEAR_AUTHORITY',
          severity: 'HIGH',
          summary: `No applicable reference standard deduction value available for ${ctx.scope.tax_year} (${filingStatus}).`,
          evidence_source_ids: citedIds,
          recommended_human_action: 'CPA/EA must confirm filing status and commission an approved rule set for this case year.',
        },
      ],
      structured_data: { tax_year: ctx.scope.tax_year, filing_status: filingStatus, authority_missing: true,
        ...facts, review_gaps: [...gaps, 'FEDERAL_REFERENCE_TABLE_UNAVAILABLE'] },
    };
  }
  const stdDed = yearTable[filingStatus];
  const agi = grossIncome - adjustments;
  const chosenDeduction = Math.max(stdDed, itemized);
  const deductionMethod = itemized > stdDed ? 'ITEMIZED' : 'STANDARD';
  // Clamp before subtracting: even valid cents at the signed safe-integer
  // boundary must not produce an unsafe intermediate.
  const standardResult = Math.max(0, Math.max(0, agi) - stdDed);
  const itemizedResult = Math.max(0, Math.max(0, agi) - itemized);
  const taxableIncome = Math.min(standardResult, itemizedResult);
  const tied = standardResult === itemizedResult;
  const comparison = tied
    ? 'Both reference scenarios produce the same taxable income. Review eligibility before selecting a method.'
    : `Reference-only deduction comparison favors ${deductionMethod} under the supplied assumptions. Confirm facts, eligibility and approved rules before use.`;
  const citations = ['IRC §61', 'IRC §62', 'IRC §63'];
  if (ctx.scope.tax_year >= 2025) {
    citations.push('https://www.irs.gov/newsroom/working-families-tax-cuts-individuals-and-workers');
  }

  return {
    status: 'REVIEW_REQUIRED',
    summary: tied ? comparison : `Unapproved federal scenario (${ctx.scope.tax_year}, ${filingStatus}): AGI ${agi} cents, ${deductionMethod} deduction ${chosenDeduction} cents, taxable income ${taxableIncome} cents. Not for return use.`,
    findings: [
      {
        code: tied ? 'FEDERAL_DEDUCTION_TIE' : 'FEDERAL_TREATMENT_ANALYZED',
        severity: 'INFO',
        summary: comparison,
        evidence_source_ids: citedIds,
        authority_citations: citations,
        recommended_human_action: 'Preparer/CPA must confirm the facts and run the independently approved deterministic tax engine before using these scenarios.',
      },
      {
        code: 'FEDERAL_RULE_SET_UNAPPROVED',
        severity: 'HIGH',
        summary: 'Reference constants and case-document links are not an approved federal rule set or verified facts.',
        evidence_source_ids: [],
        recommended_human_action: 'Commission and independently approve the correct case-year rule set; do not use this output in a return.',
      },
      ...(missingFacts.length || missingEvidence.length ? [{
        code: 'FEDERAL_FACT_REVIEW_REQUIRED',
        severity: 'HIGH' as const,
        summary: 'One or more facts were omitted or lack linked case evidence.',
        evidence_source_ids: citedIds,
        recommended_human_action: 'Confirm missing inputs (including explicit zero) and attach supporting evidence to each provided fact.',
      }] : []),
    ],
    structured_data: {
      filing_status: filingStatus,
      gross_income_cents: grossIncome,
      agi_cents: agi,
      tax_year: ctx.scope.tax_year,
      standard_taxable_income_cents: standardResult,
      itemized_taxable_income_cents: itemizedResult,
      standard_deduction_cents: stdDed,
      itemized_deductions_cents: itemized,
      above_the_line_adjustments_cents: adjustments,
      taxable_income_difference_cents: Math.abs(standardResult - itemizedResult),
      recommended_method: tied ? null : deductionMethod,
      taxable_income_cents: taxableIncome,
      ...facts,
    },
    authority_citations: citations,
  };
}

/** A19: State jurisdiction review — evidence-bound facts and reference-only adjustments. */
export function runA19StateTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const codes = new Set(('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT ' +
    'NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VA VT WA WI WV WY').split(' '));
  function normalize(value: unknown): string {
    const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!codes.has(code)) throw new WorkforceError('STATE_INVALID_JURISDICTION', 400);
    return code;
  }
  const residentState = payload.resident_state == null ||
    (typeof payload.resident_state === 'string' && !payload.resident_state.trim())
    ? '' : normalize(payload.resident_state);
  const raw = payload.income_source_states === undefined ? [] : payload.income_source_states;
  if (!Array.isArray(raw) || raw.length > 200) throw new WorkforceError('STATE_INVALID_SOURCES', 400);
  // Array.from makes sparse arrays fail instead of silently adding undefined.
  const sourceStates = [...new Set<string>(Array.from(raw, normalize))];
  const nonResidentStates = residentState ? sourceStates.filter(s => s !== residentState) : [];
  const states = new Set(sourceStates);
  if (residentState) states.add(residentState);
  const adjustments = payload.state_adjustments === undefined ? [] : payload.state_adjustments;
  if (!Array.isArray(adjustments) || adjustments.length > 200) throw new WorkforceError('STATE_INVALID_ADJUSTMENTS', 400);

  const evidence = new Map(ctx.evidence.map(e => [e.source_id, e]));
  function refs(value: unknown): string[] {
    if (!Array.isArray(value) || value.length > 50 ||
        Array.from(value).some(id => typeof id !== 'string' || !evidence.has(id))) {
      throw new WorkforceError('STATE_INVALID_EVIDENCE', 400);
    }
    return [...new Set(value as string[])].sort();
  }
  const pins = (ids: string[]) => ids.map(id => {
    const e = evidence.get(id)!;
    return { source_id: e.source_id, document_record_id: e.document_record_id,
      document_version: e.document_version, source_hash: e.source_hash };
  });
  const objectRow = (row: unknown): row is Record<string, unknown> =>
    !!row && typeof row === 'object' && !Array.isArray(row);
  const owns = (row: Record<string, unknown>, key: string): boolean =>
    Object.prototype.hasOwnProperty.call(row, key);

  // Case evidence is a link to a claimed fact, not proof of legal domicile,
  // source attribution, approved adjustment authority or filing obligations.
  const factLinks = new Map<string, { residency: string[]; income: string[] }>();
  const factRows = payload.jurisdiction_evidence;
  if (factRows !== undefined) {
    if (!Array.isArray(factRows) || factRows.length > 51) throw new WorkforceError('STATE_INVALID_EVIDENCE', 400);
    for (const row of factRows) {
      if (!objectRow(row)) throw new WorkforceError('STATE_INVALID_EVIDENCE', 400);
      const state = normalize(row.state);
      if (!states.has(state) || factLinks.has(state) ||
          (owns(row, 'residency_source_ids') && state !== residentState) ||
          (owns(row, 'income_source_ids') && !sourceStates.includes(state)) ||
          (!owns(row, 'residency_source_ids') && !owns(row, 'income_source_ids'))) {
        throw new WorkforceError('STATE_INVALID_EVIDENCE', 400);
      }
      factLinks.set(state, {
        residency: owns(row, 'residency_source_ids') ? refs(row.residency_source_ids) : [],
        income: owns(row, 'income_source_ids') ? refs(row.income_source_ids) : [],
      });
    }
  }

  const totals = new Map<string, { additions: number; subtractions: number }>();
  const formats = new Map<string, 'LINE' | 'AGGREGATE'>();
  const adjustmentLinks = new Map<string, Set<string>>();
  const ids = new Set<string>();
  const proposals: Json[] = [];
  const aggregateProposals: Json[] = [];
  const linkAdjustments = (state: string, sources: string[]) => {
    const linked = adjustmentLinks.get(state) ?? new Set<string>();
    for (const source of sources) linked.add(source);
    adjustmentLinks.set(state, linked);
  };
  for (const row of adjustments) {
    if (!objectRow(row)) throw new WorkforceError('STATE_INVALID_ADJUSTMENT', 400);
    const state = normalize(row.state);
    if (!states.has(state)) throw new WorkforceError('STATE_INVALID_ADJUSTMENT', 400);
    const aggregate = owns(row, 'additions_cents') || owns(row, 'subtractions_cents');
    if (aggregate) {
      // Compatibility with the published MD56 UI aggregate contract. Never
      // sum an aggregate plus its individual rows for the same jurisdiction.
      if (formats.has(state) || ['adjustment_id', 'kind', 'amount_cents', 'source_id'].some(k => owns(row, k)) ||
          typeof row.additions_cents !== 'number' || !Number.isSafeInteger(row.additions_cents) || row.additions_cents < 0 ||
          typeof row.subtractions_cents !== 'number' || !Number.isSafeInteger(row.subtractions_cents) || row.subtractions_cents < 0) {
        throw new WorkforceError('STATE_INVALID_ADJUSTMENT', 400);
      }
      const sources = owns(row, 'evidence_source_ids') ? refs(row.evidence_source_ids) : [];
      formats.set(state, 'AGGREGATE');
      totals.set(state, { additions: row.additions_cents, subtractions: row.subtractions_cents });
      linkAdjustments(state, sources);
      aggregateProposals.push({ state, additions_cents: row.additions_cents, subtractions_cents: row.subtractions_cents,
        net_adjustment_cents: row.additions_cents - row.subtractions_cents,
        evidence_source_ids: sources, evidence_pins: pins(sources) });
      continue;
    }
    const id = typeof row.adjustment_id === 'string' ? row.adjustment_id.trim() : '';
    if (formats.get(state) === 'AGGREGATE' || !id || id.length > 160 || ids.has(id) ||
        typeof row.amount_cents !== 'number' || !Number.isSafeInteger(row.amount_cents) || row.amount_cents <= 0 ||
        (row.kind !== 'ADDITION' && row.kind !== 'SUBTRACTION') || owns(row, 'evidence_source_ids')) {
      throw new WorkforceError('STATE_INVALID_ADJUSTMENT', 400);
    }
    const sources = refs([row.source_id]);
    ids.add(id);
    formats.set(state, 'LINE');
    const effect = row.kind === 'ADDITION' ? row.amount_cents : -row.amount_cents;
    const gross = totals.get(state) ?? { additions: 0, subtractions: 0 };
    const category = row.kind === 'ADDITION' ? 'additions' : 'subtractions';
    gross[category] += row.amount_cents;
    if (!Number.isSafeInteger(gross[category])) throw new WorkforceError('STATE_ADJUSTMENT_OVERFLOW', 400);
    totals.set(state, gross);
    linkAdjustments(state, sources);
    proposals.push({ state, adjustment_id: id, kind: row.kind, effect_cents: effect,
      source_id: sources[0], evidence_pins: pins(sources) });
  }

  const missingState = !residentState;
  const jurisdictionEvidence = [...states].map(state => {
    const fact = factLinks.get(state) ?? { residency: [], income: [] };
    const adjustment = [...(adjustmentLinks.get(state) ?? [])].sort();
    const missing = [
      ...(state === residentState && !fact.residency.length ? ['RESIDENCY_EVIDENCE_REQUIRED'] : []),
      ...(sourceStates.includes(state) && !fact.income.length ? ['INCOME_SOURCE_EVIDENCE_REQUIRED'] : []),
      ...(totals.has(state) && !adjustment.length ? ['ADJUSTMENT_EVIDENCE_REQUIRED'] : []),
    ];
    return { state, residency_source_ids: fact.residency, residency_evidence_pins: pins(fact.residency),
      income_source_ids: fact.income, income_evidence_pins: pins(fact.income),
      adjustment_source_ids: adjustment, adjustment_evidence_pins: pins(adjustment), missing_evidence: missing };
  });
  const cited = [...new Set(jurisdictionEvidence.flatMap(e =>
    [...e.residency_source_ids, ...e.income_source_ids, ...e.adjustment_source_ids]))].sort();
  const reviewGaps = ['APPROVED_STATE_RULE_SET_REQUIRED'];
  if (missingState) reviewGaps.push('STATE_RESIDENCY_MISSING');
  if (payload.income_source_states === undefined) reviewGaps.push('INCOME_SOURCES_NOT_SUPPLIED');
  if (jurisdictionEvidence.some(e => e.missing_evidence.length)) reviewGaps.push('STATE_FACT_EVIDENCE_REQUIRED');

  // Retain the cloud checklist and individual proposals. Explicitly label
  // missing adjustments, so zero in this legacy checklist is not a fact.
  const checklist = [...states].map(state => ({
    state,
    adjustments_supplied: totals.has(state),
    additions_cents: totals.get(state)?.additions ?? 0,
    subtractions_cents: totals.get(state)?.subtractions ?? 0,
    net_adjustment_cents: (totals.get(state)?.additions ?? 0) - (totals.get(state)?.subtractions ?? 0),
    review_items: [
      ...(missingState ? ['CONFIRM_RESIDENCY'] : state !== residentState ? ['CHECK_SOURCE_FILING_THRESHOLD'] :
        nonResidentStates.length ? ['CHECK_OTHER_STATE_CREDIT'] : []),
      ...(totals.has(state) ? ['VERIFY_ADJUSTMENT_AUTHORITY'] : []),
      ...(totals.get(state)?.additions && totals.get(state)?.subtractions ? ['RECONCILE_OFFSETTING_ADJUSTMENTS'] : []),
      'VERIFY_CONFORMITY',
    ],
  }));
  // Preserve exact review_items and nullable totals expected by MD56 StateChecklist.
  // These are a second projection of the same validated facts, not extra amounts.
  const jurisdictionChecks = [...states].map(state => {
    const amount = totals.get(state);
    const resident = state === residentState;
    return { state, income_source: sourceStates.includes(state),
      residency: missingState ? 'UNRESOLVED' : resident ? 'RESIDENT' : 'NONRESIDENT_CANDIDATE',
      review_items: [missingState ? 'CONFIRM_DOMICILE' : resident ? 'VERIFY_RESIDENCY' : 'CHECK_SOURCE_THRESHOLD',
        'VERIFY_CONFORMITY', ...(resident && nonResidentStates.length ? ['CHECK_OTHER_STATE_CREDIT'] : [])],
      additions_cents: amount?.additions ?? null, subtractions_cents: amount?.subtractions ?? null,
      net_adjustment_cents: amount ? amount.additions - amount.subtractions : null };
  });

  return {
    status: 'REVIEW_REQUIRED',
    summary: missingState
      ? 'Resident state not specified; routed to human preparer/CPA.'
      : `State reference review: resident ${residentState}, ${nonResidentStates.length} other source state(s). Unverified; not for return use.`,
    findings: [
      {
        code: missingState ? 'STATE_RESIDENCY_MISSING' : nonResidentStates.length ? 'MULTI_STATE_NEXUS_REVIEW' : adjustments.length ? 'STATE_ADJUSTMENT_REVIEW' : 'SINGLE_STATE_RESIDENT_SCOPE',
        severity: missingState ? 'HIGH' : nonResidentStates.length ? 'WARNING' : 'INFO',
        summary: missingState
          ? 'Taxpayer domicile/resident state is required for state return determination.'
          : `Verify ${proposals.length} line adjustments and ${aggregateProposals.length} aggregate proposals across ${states.size} jurisdictions.`,
        evidence_source_ids: cited,
        recommended_human_action: 'Preparer/CPA must verify state nexus thresholds and state-specific federal conformity adjustments.',
      },
      { code: 'STATE_RULE_SET_UNAPPROVED', severity: 'HIGH',
        summary: 'Jurisdiction facts and adjustment links are not an approved state rule set or a filing determination.',
        evidence_source_ids: [], recommended_human_action: 'Verify case facts and independently approve applicable case-year rules before return use.' },
      ...(reviewGaps.length > 1 ? [{ code: 'STATE_FACT_REVIEW_REQUIRED', severity: 'HIGH' as const,
        summary: 'One or more jurisdiction facts or adjustment evidence links are missing.',
        evidence_source_ids: cited, recommended_human_action: 'Confirm domicile, income-source facts and per-jurisdiction supporting evidence.' }] : []),
    ],
    structured_data: { tax_year: ctx.scope.tax_year, checklist, proposals, aggregate_proposals: aggregateProposals,
      resident_state: residentState || null, non_resident_states: nonResidentStates, income_source_states: sourceStates,
      jurisdiction_checks: jurisdictionChecks, jurisdiction_evidence: jurisdictionEvidence,
      income_sources_supplied: payload.income_source_states !== undefined, review_gaps: reviewGaps,
      filing_determined: false, filing_obligation_determined: false, state_rules_verified: false,
      facts_verified: false, position_approved: false, return_use: 'BLOCKED' },
    authority_citations: [],
  };
}

/** A20: Evidence-linked entity and election review; never an approved filing position. */
export function runA20EntityTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const rawType = payload.entity_type;
  if (rawType !== undefined && typeof rawType !== 'string') {
    throw new WorkforceError('ENTITY_INVALID_CLASSIFICATION', 400);
  }
  const entityType = typeof rawType === 'string' ? rawType.trim().toUpperCase() || 'UNKNOWN' : 'UNKNOWN';
  if (!/^[A-Z][A-Z0-9_]{0,39}$/.test(entityType)) throw new WorkforceError('ENTITY_INVALID_CLASSIFICATION', 400);
  const shareholderCount = intOr(payload.owner_count, 0);
  if (payload.owner_count !== undefined && shareholderCount < 1) {
    throw new WorkforceError('ENTITY_INVALID_OWNER_COUNT', 400);
  }
  for (const amount of [payload.officer_compensation_cents, payload.distributions_cents]) {
    if (amount !== undefined && intOr(amount, -1) < 0) throw new WorkforceError('ENTITY_INVALID_AMOUNT', 400);
  }
  const compensation = payload.officer_compensation_cents === undefined ? null : intOr(payload.officer_compensation_cents);
  const distributions = payload.distributions_cents === undefined ? null : intOr(payload.distributions_cents);
  const proposed = payload.llc_tax_classification;
  const families = new Map([['S_CORP', '1120-S'], ['C_CORP', '1120'],
    ['PARTNERSHIP', '1065'], ['DISREGARDED', 'OWNER_RETURN']]);
  if (proposed !== undefined && (entityType !== 'LLC' || typeof proposed !== 'string' || !families.has(proposed))) {
    throw new WorkforceError('ENTITY_INVALID_CLASSIFICATION', 400);
  }
  // Preserve an unresolved classification rather than inferring a filing family
  // from the legal entity label or a missing LLC election.
  const classification = entityType === 'LLC' ? (typeof proposed === 'string' ? proposed : 'UNKNOWN') :
    entityType !== 'DISREGARDED' && families.has(entityType) ? entityType : 'UNKNOWN';
  const electionForm = classification === 'S_CORP' ? '2553' :
    entityType === 'LLC' && classification === 'C_CORP' ? '8832' : null;
  const needsElection = electionForm !== null;
  const evidence = new Map(ctx.evidence.map(e => [e.source_id, e]));
  const source = payload.election_source_id;
  const document = typeof source === 'string' ? evidence.get(source) : undefined;
  if (source !== undefined && (!needsElection || !document)) {
    throw new WorkforceError('ENTITY_INVALID_ELECTION_SOURCE', 400);
  }
  const pin = (e: WorkforceAgentContext['evidence'][number]) => ({
    source_id: e.source_id, document_record_id: e.document_record_id,
    document_version: e.document_version, source_hash: e.source_hash,
  });

  const facts = ['entity_type', 'owner_count', 'llc_tax_classification',
    'officer_compensation_cents', 'distributions_cents'] as const;
  const present = (field: typeof facts[number]): boolean =>
    field === 'entity_type' ? entityType !== 'UNKNOWN' : payload[field] !== undefined;
  const rawLinks = payload.entity_fact_evidence;
  const links = new Map<string, string[]>();
  if (rawLinks !== undefined) {
    if (!rawLinks || typeof rawLinks !== 'object' || Array.isArray(rawLinks)) {
      throw new WorkforceError('ENTITY_INVALID_FACT_EVIDENCE', 400);
    }
    for (const [key, value] of Object.entries(rawLinks)) {
      const field = facts.find(f => f === key);
      if (!field || !present(field) || !Array.isArray(value) || value.length > 50 ||
          Array.from(value).some(id => typeof id !== 'string' || !evidence.has(id))) {
        throw new WorkforceError('ENTITY_INVALID_FACT_EVIDENCE', 400);
      }
      links.set(field, [...new Set(value as string[])].sort());
    }
  }
  const factEvidence = facts.filter(present).map(field => {
    const sources = links.get(field) ?? [];
    return { field, evidence_source_ids: sources, evidence_pins: sources.map(id => pin(evidence.get(id)!)) };
  });
  const factsWithoutEvidence = facts.filter(field => present(field) && !links.get(field)?.length);
  const requiredFacts: (typeof facts[number])[] = ['entity_type', 'owner_count'];
  if (entityType === 'LLC') requiredFacts.push('llc_tax_classification');
  if (classification === 'S_CORP') requiredFacts.push('officer_compensation_cents', 'distributions_cents');
  const missingFacts = requiredFacts.filter(field => !present(field));
  const cited = [...new Set([...factEvidence.flatMap(f => f.evidence_source_ids),
    ...(document ? [document.source_id] : [])])].sort();

  const issues: string[] = [];
  if (!shareholderCount) issues.push('OWNER_COUNT_REQUIRED', 'OWNER_COUNT_MISSING');
  if (entityType === 'LLC') issues.push(proposed ? 'VERIFY_LLC_CLASSIFICATION' : 'LLC_CLASSIFICATION_REQUIRED');
  const effective = payload.election_effective_date;
  let timing = 'UNKNOWN';
  if (effective !== undefined) {
    if (!needsElection || !document || typeof effective !== 'string' ||
        !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(effective) ||
        !Number.isFinite(Date.parse(effective)) || new Date(effective).toISOString().slice(0, 10) !== effective) {
      throw new WorkforceError('ENTITY_INVALID_ELECTION_DATE', 400);
    }
    const year = Number(effective.slice(0, 4));
    timing = year > ctx.scope.tax_year ? 'AFTER_YEAR' : year < ctx.scope.tax_year ? 'BEFORE_YEAR' : 'IN_YEAR';
    if (timing === 'AFTER_YEAR') issues.push('ELECTION_AFTER_TAX_YEAR_REVIEW');
    if (timing === 'IN_YEAR' && !effective.endsWith('-01-01')) issues.push('VERIFY_ELECTION_PERIOD_BOUNDARIES');
  }
  if (needsElection) {
    // Keep legacy cloud issue plus published MD56 label for compatibility.
    issues.push(...(document ? ['VERIFY_ELECTION_EFFECTIVE_DATE'] : ['ELECTION_EVIDENCE_REQUIRED', 'ELECTION_EVIDENCE_MISSING']));
    if (document && effective === undefined) issues.push('ELECTION_EFFECTIVE_DATE_REQUIRED');
  }
  if (classification === 'DISREGARDED' && shareholderCount > 1) issues.push('VERIFY_DISREGARDED_OWNER_COUNT', 'VERIFY_DISREGARDED_OWNERSHIP');
  const family = families.get(classification) ?? null;
  if (classification === 'S_CORP' && compensation === null && (distributions ?? 0) > 0) {
    issues.push('OFFICER_COMPENSATION_REQUIRED', 'OFFICER_COMPENSATION_MISSING');
  }
  if (classification === 'S_CORP' && shareholderCount > 100) issues.push('IRC_1361_SHAREHOLDER_LIMIT_EXCEEDED');
  if (classification === 'S_CORP' && compensation === 0 && (distributions ?? 0) > 0) {
    issues.push('REASONABLE_COMPENSATION_REVIEW_REQUIRED');
  }
  if (classification === 'PARTNERSHIP' && shareholderCount === 1) issues.push('PARTNERSHIP_REQUIRES_AT_LEAST_TWO_PARTNERS');
  if (classification === 'UNKNOWN') issues.push('ENTITY_CLASSIFICATION_AMBIGUOUS');
  if (missingFacts.length) issues.push('ENTITY_FACTS_MISSING');
  if (factsWithoutEvidence.length) issues.push('ENTITY_FACT_EVIDENCE_REQUIRED');
  issues.push('APPROVED_ENTITY_RULE_SET_REQUIRED');

  return {
    status: 'REVIEW_REQUIRED',
    summary: `Entity reference review (${entityType}, ${shareholderCount || 'unknown'} owner(s)): ${issues.length} review flags. Unverified; not for return use.`,
    findings: [
      {
        code: 'ENTITY_COMPLIANCE_ISSUE_FLAGGED',
        severity: 'HIGH',
        summary: `Flagged: ${issues.join(', ')}.`,
        evidence_source_ids: cited,
        authority_citations: ['IRC §1361 (S-Corp Eligibility)', 'IRC §701 (Partnerships)', 'Treas. Reg. §301.7701-3'],
        recommended_human_action: 'CPA/EA must review entity elections, K-1 allocations, basis schedules and approved case-year rules.',
      },
      { code: 'ENTITY_RULE_SET_UNAPPROVED', severity: 'HIGH',
        summary: 'A document link and structural issue screen do not verify an entity election, classification or filing position.',
        evidence_source_ids: document ? [document.source_id] : [],
        recommended_human_action: 'Confirm source and effective period, verify facts and independently approve applicable rules before return use.' },
    ],
    structured_data: { entity_type: entityType, owner_count: shareholderCount || null, issues,
      tax_year: ctx.scope.tax_year, reported_classification: classification,
      proposed_return_family: timing === 'AFTER_YEAR' ? null : family,
      officer_compensation_cents: compensation, distributions_cents: distributions,
      election_effective_date: typeof effective === 'string' ? effective : null, election_calendar_timing: timing,
      election_form_for_review: electionForm, election_source_id: document?.source_id ?? null,
      election_document_version: document?.document_version ?? null, election_evidence_pin: document ? pin(document) : null,
      fact_evidence: factEvidence, missing_entity_facts: missingFacts, facts_without_evidence: factsWithoutEvidence,
      election_verified: false, filing_authorized: false, classification_verified: false,
      facts_verified: false, position_approved: false, rule_set_approved: false, return_use: 'BLOCKED' },
    authority_citations: ['IRC §1361', 'IRC §701', 'Treas. Reg. §301.7701-3'],
  };
}

/** A21: Individual Tax Agent — evaluates Form 1040 income streams, filing status dependencies, and required schedules. */
export function runA21IndividualTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const fields = ['w2_wages_cents', 'schedule_c_net_cents', 'investment_income_cents',
    'net_se_earnings_cents', 'schedule_se_line_4c_cents', 'church_employee_income_cents',
    'reported_income_subtotal_cents'] as const;
  type Field = typeof fields[number];
  function cents(field: Field): number | null {
    const value = payload[field];
    if (value === undefined) return null;
    const nonnegative = field === 'w2_wages_cents' || field === 'church_employee_income_cents';
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || (nonnegative && value < 0)) {
      throw new WorkforceError('INDIVIDUAL_INVALID_CENTS', 400);
    }
    return value;
  }
  const amounts = {
    w2_wages_cents: cents('w2_wages_cents'),
    schedule_c_net_cents: cents('schedule_c_net_cents'),
    investment_income_cents: cents('investment_income_cents'),
    net_se_earnings_cents: cents('net_se_earnings_cents'),
    schedule_se_line_4c_cents: cents('schedule_se_line_4c_cents'),
    church_employee_income_cents: cents('church_employee_income_cents'),
    reported_income_subtotal_cents: cents('reported_income_subtotal_cents'),
  };
  const incomeFields = ['w2_wages_cents', 'schedule_c_net_cents', 'investment_income_cents'] as const;
  const missingIncome = incomeFields.filter(f => amounts[f] === null);
  const incomeComplete = missingIncome.length === 0;
  // Work in exact integer cents; screening amounts may overlap these categories.
  const exactSubtotal = incomeFields.reduce<bigint>((sum, f) => sum + BigInt(amounts[f] ?? 0), 0n);
  const totalIncome = Number(exactSubtotal);
  if (!Number.isSafeInteger(totalIncome)) throw new WorkforceError('INDIVIDUAL_INCOME_OVERFLOW', 400);
  const reported = amounts.reported_income_subtotal_cents;
  const difference = reported !== null && incomeComplete ? Number(exactSubtotal - BigInt(reported)) : null;
  if (difference !== null && !Number.isSafeInteger(difference)) {
    throw new WorkforceError('INDIVIDUAL_DIFFERENCE_OVERFLOW', 400);
  }
  const reconciliation = reported === null ? 'NOT_REPORTED' : !incomeComplete ? 'INCOMPLETE_INPUTS' :
    difference === 0 ? 'MATCHED' : 'MISMATCH';

  // Preserve both existing reference screens, but don't infer one input from the other
  // or imply that a threshold comparison determines Schedule SE applicability.
  const year = ctx.scope.tax_year;
  const screeningField = year === 2025 ? 'net_se_earnings_cents' : year === 2026 ? 'schedule_se_line_4c_cents' : null;
  const supported = screeningField !== null;
  const screeningAmount = screeningField ? amounts[screeningField] : null;
  const church = amounts.church_employee_income_cents;
  const missing: Field[] = [...missingIncome];
  const triggers: string[] = [];
  if (screeningField) {
    if (screeningAmount === null) missing.push(screeningField);
    else if (screeningAmount >= 40000) triggers.push(year === 2025 ? 'NET_SE_EARNINGS_THRESHOLD' : 'SE_LINE_4C');
    if (church === null) missing.push('church_employee_income_cents');
    else if (church >= 10828) triggers.push(year === 2025 ? 'CHURCH_EMPLOYEE_THRESHOLD' : 'CHURCH_EMPLOYEE_INCOME');
  }
  const referenceScreen = triggers.length > 0 ? true :
    !supported || screeningAmount === null || church === null ? null : false;
  // MD56 UI checks these 2025-only fields. Non-2025 rule support remains
  // unresolved in that projection; its legacy 2026 screen is separate.
  const unresolved: string[] = year === 2025 ? [...missing] : [...missingIncome, 'SCHEDULE_SE_YEAR_RULES'];

  const selected = new Map(ctx.evidence.map(e => [e.source_id, e]));
  const links = new Map<Field, string[]>();
  const raw = payload.income_fact_evidence;
  if (raw !== undefined) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null)) {
      throw new WorkforceError('INDIVIDUAL_INVALID_FACT_EVIDENCE', 400);
    }
    for (const [key, value] of Object.entries(raw)) {
      const field = fields.find(f => f === key);
      if (!field || amounts[field] === null || !Array.isArray(value) || value.length > 50 ||
          Array.from(value).some(id => typeof id !== 'string' || !selected.has(id))) {
        throw new WorkforceError('INDIVIDUAL_INVALID_FACT_EVIDENCE', 400);
      }
      links.set(field, [...new Set(value as string[])].sort());
    }
  }
  const factEvidence = fields.filter(field => amounts[field] !== null).map(field => {
    const sources = links.get(field) ?? [];
    return { field, evidence_source_ids: sources, evidence_pins: sources.map(id => {
      const e = selected.get(id)!;
      return { source_id: e.source_id, document_record_id: e.document_record_id,
        document_version: e.document_version, source_hash: e.source_hash };
    }) };
  });
  const factsWithoutEvidence = factEvidence.filter(f => !f.evidence_source_ids.length).map(f => f.field);
  const cited = [...new Set(factEvidence.flatMap(f => f.evidence_source_ids))].sort();
  const comparisonSources = [...new Set([...incomeFields, 'reported_income_subtotal_cents' as const]
    .flatMap(f => links.get(f) ?? []))].sort();
  const checklist = missing.map(field => 'CONFIRM_' + field.toUpperCase());
  if (reconciliation === 'MISMATCH') checklist.push('RECONCILE_INCOME_SUBTOTAL');
  if (!supported) checklist.push('VERIFY_SCHEDULE_SE_YEAR_RULES');
  if (triggers.length) checklist.push('REVIEW_SCHEDULE_SE_EXCEPTIONS');
  if (factsWithoutEvidence.length) checklist.push('INDIVIDUAL_FACT_EVIDENCE_REQUIRED');
  checklist.push('APPROVED_INDIVIDUAL_RULE_SET_REQUIRED');
  const citations = year === 2025 ? ['2025 Instructions for Schedule SE (Form 1040), Who Must File'] :
    year === 2026 ? ['https://www.irs.gov/instructions/i1040sse', 'Form 1040 Instructions'] : ['Form 1040 Instructions'];

  return {
    status: 'REVIEW_REQUIRED',
    summary: `Reported ${incomeComplete ? 'three-category' : 'partial'} income subtotal is ${totalIncome} cents. Schedule SE reference screen is ${referenceScreen === null ? 'unresolved' : referenceScreen ? 'triggered' : 'below both reference thresholds'}. Not a filing determination.`,
    findings: [{
      code: triggers.length ? 'SCHEDULE_SE_TRIGGERED' : reconciliation === 'MISMATCH' ? 'INDIVIDUAL_RECONCILIATION_REQUIRED' : 'INDIVIDUAL_INPUT_REVIEW',
      severity: 'WARNING',
      summary: `Missing inputs: ${missing.join(', ') || 'none'}. Review checklist: ${checklist.join(', ')}.`,
      evidence_source_ids: cited,
      authority_citations: citations,
      recommended_human_action: 'Reconcile reported facts and independently verify applicable rules and exceptions before filing.',
    }, ...(reconciliation === 'MISMATCH' ? [{
      code: 'INDIVIDUAL_SUBTOTAL_MISMATCH', severity: 'WARNING' as const,
      summary: `Calculated income minus reported subtotal is ${difference} cents.`,
      evidence_source_ids: comparisonSources,
      recommended_human_action: 'Reconcile wages, Schedule C net and investment income against the reported subtotal.',
    }] : []), {
      code: 'INDIVIDUAL_RULE_SET_UNAPPROVED', severity: 'HIGH',
      summary: 'Referenced documents and screening comparisons do not verify income facts or approve a return rule.',
      evidence_source_ids: [],
      recommended_human_action: 'Review the evidence and obtain independently approved case-year return rules.',
    }],
    structured_data: { tax_year: year, ...amounts, total_income_cents: totalIncome,
      subtotal_difference_cents: difference, subtotal_reconciliation_status: reconciliation,
      review_checklist: checklist, income_inputs_complete: incomeComplete, missing_inputs: missing,
      unresolved_inputs: unresolved, schedule_se_triggers: year === 2025 ? triggers : [],
      schedule_se_required: null, threshold_reasons: triggers, schedule_se_year_supported: supported,
      schedule_se_reference_screen: referenceScreen, schedule_se_reference_input: screeningField,
      schedule_se_reference_only: true, fact_evidence: factEvidence, facts_without_evidence: factsWithoutEvidence,
      facts_verified: false, rule_set_approved: false, position_approved: false,
      filing_authorized: false, return_use: 'BLOCKED' },
    authority_citations: citations,
  };
}

/** A22: Deduction Agent — identifies potential above-the-line and itemized deductions with statutory caps (e.g., SALT). */
export function runA22Deduction(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const year = ctx.scope.tax_year;
  const status = typeof payload.filing_status === 'string' ? payload.filing_status.trim().toUpperCase() : '';
  const divisor = status === 'MFS' ? 2 : 1;
  const magi = payload.modified_agi_cents;
  if (magi !== undefined && (typeof magi !== 'number' || !Number.isSafeInteger(magi))) {
    throw new WorkforceError('DEDUCTION_INVALID_MAGI', 400);
  }
  const gaps: string[] = [];
  const candidates: Json[] = [];
  let total = 0;
  let linkedSubtotal = 0;
  let unlinkedSubtotal = 0;
  let cap: number | null = null;
  let saltPaid = 0;
  let allowable: number | null = 0;
  const fields = ['state_local_tax_paid_cents', 'mortgage_interest_cents', 'charitable_contributions_cents'];
  const links = payload.deduction_evidence === undefined ? {} : payload.deduction_evidence;
  if (!links || typeof links !== 'object' || Array.isArray(links) ||
      Object.keys(links).some(key => !fields.includes(key) || payload[key] === undefined)) {
    throw new WorkforceError('DEDUCTION_INVALID_EVIDENCE', 400);
  }
  for (const field of fields) {
    if (payload[field] === undefined) continue;
    const paid = intOr(payload[field], -1);
    if (paid < 0) throw new WorkforceError('DEDUCTION_INVALID_AMOUNT', 400);
    const source = (links as Record<string, unknown>)[field];
    if (source !== undefined && (typeof source !== 'string' || !ctx.evidence.some(e => e.source_id === source))) {
      throw new WorkforceError('DEDUCTION_INVALID_EVIDENCE', 400);
    }
    if (paid && !source) gaps.push('MISSING_EVIDENCE_' + field);
    let amount: number | null = paid;
    if (field === 'state_local_tax_paid_cents' && paid > 0) {
      saltPaid = paid;
      if (!['SINGLE', 'MFJ', 'MFS', 'HOH', 'QSS'].includes(status)) gaps.push('VERIFY_FILING_STATUS');
      else if (year === 2024) cap = 1000000 / divisor;
      else if (year === 2025 || year === 2026) {
        if (typeof magi !== 'number') gaps.push('MISSING_MODIFIED_AGI');
        else {
          const base = year === 2025 ? 4000000 : 4040000;
          const threshold = (year === 2025 ? 50000000 : 50500000) / divisor;
          // Bound excess after the floor is reached. Round only the final cap to cents.
          const excess = Math.min(11000000, Math.max(0, magi - threshold));
          cap = Math.round(Math.max(10000000, base * 10 - excess * 3) / (10 * divisor));
        }
      } else gaps.push('UNSUPPORTED_SALT_YEAR');
      allowable = amount = cap === null ? null : Math.min(cap, paid);
    }
    total += amount ?? 0;
    if (!Number.isSafeInteger(total)) throw new WorkforceError('DEDUCTION_OVERFLOW', 400);
    const reasons: string[] = [];
    if (paid && !source) reasons.push('MISSING_EVIDENCE');
    if (amount === null) reasons.push('UNRESOLVED_SALT_CAP');
    else {
      if (amount < paid) reasons.push('SALT_CAP_APPLIED');
      if (source) linkedSubtotal += amount;
      else unlinkedSubtotal += amount;
    }
    candidates.push({ review_reasons: reasons, field, paid_cents: paid, candidate_cents: amount, source_id: source ?? null,
      excluded_by_cap_cents: amount === null ? null : paid - amount });
  }
  if (!candidates.length) gaps.push('MISSING_EXPENSES');
  const citations = ['IRC §164(b)(6)-(7)', 'IRC §163(h)', 'IRC §170'];
  return {
    status: gaps.length ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: `Tax year ${year} deduction worksheet has ${candidates.length} candidates and ${gaps.length} unresolved inputs.`,
    findings: [{
      code: gaps.length ? 'DEDUCTION_INPUTS_REQUIRED' : saltPaid > (cap ?? 0) ? 'SALT_CAP_APPLIED' : 'DEDUCTIONS_EVALUATED',
      severity: gaps.length ? 'WARNING' : 'INFO',
      summary: gaps.join(', ') || 'Expense eligibility requires preparer verification.',
      evidence_source_ids: [...new Set(Object.values(links).filter((id): id is string => typeof id === 'string'))],
      authority_citations: citations,
      recommended_human_action: 'Verify expense eligibility, documentation and applicable limits before itemizing.',
    }],
    structured_data: { tax_year: year, salt_paid_cents: saltPaid, salt_cap_cents: cap,
      allowable_salt_cents: allowable, total_itemized_cents: allowable === null || !candidates.length ? null : total,
      linked_candidate_subtotal_cents: linkedSubtotal, unlinked_candidate_subtotal_cents: unlinkedSubtotal,
      candidate_amounts_complete: allowable !== null && candidates.length > 0,
      candidates, gaps, filing_authorized: false, eligibility_verified: false },
    authority_citations: citations,
  };
}

/** A23: Schedule 8812 child-only screening before tax liability and refundability tests. */
export function runA23Credit(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const year = ctx.scope.tax_year;
  const children = payload.qualifying_children_under_17;
  const income = payload.modified_agi_cents;
  const status = typeof payload.filing_status === 'string' ? payload.filing_status.trim().toUpperCase() : '';
  if (children !== undefined && (typeof children !== 'number' || !Number.isSafeInteger(children) || children < 0)) {
    throw new WorkforceError('CREDIT_INVALID_CHILD_COUNT', 400);
  }
  for (const value of [income, payload.agi_cents]) {
    if (value !== undefined && !Number.isSafeInteger(value)) throw new WorkforceError('CREDIT_INVALID_INCOME', 400);
  }
  const gaps: string[] = [];
  const perChild = year === 2024 ? 200000 : year === 2025 || year === 2026 ? 220000 : null;
  if (!perChild) gaps.push('UNSUPPORTED_CREDIT_YEAR');
  if (children === undefined) gaps.push('CHILD_COUNT_REQUIRED');
  if (income === undefined) gaps.push('MODIFIED_AGI_REQUIRED');
  if (!['SINGLE', 'MFS', 'MFJ', 'HOH', 'QSS'].includes(status)) gaps.push('FILING_STATUS_REQUIRED');
  const threshold = status === 'MFJ' ? 40000000 : 20000000;
  let maximum: number | null = null;
  let reduction: number | null = null;
  let candidate: number | null = null;
  if (!gaps.length && perChild && typeof children === 'number' && typeof income === 'number') {
    maximum = children * perChild;
    if (!Number.isSafeInteger(maximum)) throw new WorkforceError('CREDIT_AMOUNT_OVERFLOW', 400);
    const units = income > threshold ? Math.ceil((income - threshold) / 100000) : 0;
    reduction = Math.min(maximum, units * 5000);
    candidate = maximum - reduction;
  }
  // Compare like-for-like child-only estimates before liability limits.
  const reference = payload.engine_source_id;
  const estimate = payload.engine_pre_limit_ctc_cents;
  let delta: number | null = null;
  if (reference !== undefined || estimate !== undefined) {
    if (typeof reference !== 'string' || !reference.trim() ||
        !ctx.evidence.some(e => e.source_id === reference)) {
      throw new WorkforceError('CREDIT_INVALID_ENGINE_SOURCE', 400);
    }
    if (typeof estimate !== 'number' || !Number.isSafeInteger(estimate) || estimate < 0) {
      throw new WorkforceError('CREDIT_INVALID_ENGINE_AMOUNT', 400);
    }
    if (candidate !== null) delta = candidate - estimate;
  }
  const mismatch = delta !== null && delta !== 0;
  const references = ['IRC §24', 'IRC §6695(g)'];
  if (perChild) references.push('Schedule 8812 (' + year + '), Part I');
  return {
    status: gaps.length ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: gaps.length ? 'Child credit screening requires ' + gaps.join(', ') : mismatch ?
      `Child-only estimate differs from the referenced calculation by ${delta} cents. Reconcile before claiming.` :
      `Child-only estimate before liability limits is ${candidate} cents after a ${reduction} cent reduction.`,
    findings: [{
      code: gaps.length ? 'CREDIT_INPUTS_REQUIRED' : mismatch ? 'CTC_ENGINE_MISMATCH' : reduction ? 'CTC_PHASEOUT_APPLIED' : 'TAX_CREDITS_SCREENED',
      severity: gaps.length || mismatch || reduction ? 'WARNING' : 'INFO',
      summary: 'Verify qualifying children, modified AGI, other dependents and liability limits before claiming a credit.',
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      authority_citations: references,
      recommended_human_action: 'Preparer must verify eligibility and complete applicable due diligence.',
    }],
    structured_data: { tax_year: year, qualifying_children: typeof children === 'number' ? children : null,
      maximum_ctc_cents: maximum, phaseout_reduction_cents: reduction, advisory_ctc_cents: candidate,
      form_8867_due_diligence_required: typeof children === 'number' ? children > 0 : null,
      engine_source_id: typeof reference === 'string' ? reference : null,
      engine_pre_limit_ctc_cents: typeof estimate === 'number' ? estimate : null,
      screening_minus_engine_cents: delta,
      reconciliation: delta === null ? 'UNRESOLVED' : mismatch ? 'MISMATCH' : 'MATCH',
      gaps, eligibility_verified: false, filing_authorized: false },
    authority_citations: references,
  };
}

/** A24: Depreciation Agent — validates asset basis, placed-in-service date, recovery period, and straight-line/MACRS check. */
export function runA24Depreciation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const costBasis = intOr(payload.cost_basis_cents, -1);
  const recoveryYears = intOr(payload.recovery_period_years, 0);
  if (costBasis < 0 || recoveryYears <= 0 || recoveryYears > 40) {
    throw new WorkforceError('DEPRECIATION_INVALID_ASSET_PARAMS', 400);
  }
  const date = payload.placed_in_service_date;
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) {
    throw new WorkforceError('DEPRECIATION_INVALID_DATE', 400);
  }
  const source = payload.asset_source_id;
  if (source !== undefined && (typeof source !== 'string' || !ctx.evidence.some(e => e.source_id === source))) {
    throw new WorkforceError('DEPRECIATION_INVALID_SOURCE', 400);
  }
  const convention = payload.convention;
  if (convention !== undefined && convention !== 'HY' && convention !== 'MQ' && convention !== 'MM') {
    throw new WorkforceError('DEPRECIATION_INVALID_CONVENTION', 400);
  }
  const gaps: string[] = [];
  if (!source) gaps.push('ASSET_EVIDENCE_REQUIRED');
  if (typeof date !== 'string') gaps.push('SERVICE_DATE_REQUIRED');
  else if (Number(date.slice(0, 4)) !== ctx.scope.tax_year) gaps.push('OUTSIDE_FIRST_YEAR');
  if (convention !== 'HY') gaps.push('VERIFY_CONVENTION');
  if (![5, 7].includes(recoveryYears)) gaps.push('VERIFY_RECOVERY_CLASS');
  const use = payload.business_use_bps;
  if (use !== undefined && (typeof use !== 'number' || !Number.isSafeInteger(use) || use < 0 || use > 10000)) {
    throw new WorkforceError('DEPRECIATION_INVALID_BUSINESS_USE', 400);
  }
  // Allocate to cents without multiplying a potentially large basis by 10000.
  const rate = typeof use === 'number' ? use : 10000;
  const remainderCents = costBasis % 10000;
  const businessBasis = ((costBasis - remainderCents) / 10000) * rate +
    Math.round(remainderCents * rate / 10000);
  if (rate !== 10000) gaps.push(rate === 0 ? 'NO_BUSINESS_USE' : 'VERIFY_MIXED_USE_TREATMENT');
  const options: Json[] = [];
  // Full calendar tax year, hypothetical 100% business use, no bonus or section 179.
  // Divide once per option so the annual reference never introduces double rounding.
  function roundedShare(divisor: number): number {
    const remainder = businessBasis % divisor;
    return (businessBasis - remainder) / divisor + (2 * remainder >= divisor ? 1 : 0);
  }
  const annualStraightLine = roundedShare(recoveryYears);
  if (!gaps.length) {
    options.push(
      { method: 'SL_HY', first_year_cents: roundedShare(2 * recoveryYears), basis_divisor: 2 * recoveryYears },
      { method: 'DB_200_HY', first_year_cents: roundedShare(recoveryYears), basis_divisor: recoveryYears },
    );
  }
  return {
    status: 'REVIEW_REQUIRED',
    summary: gaps.length ? gaps.join(', ') : `Asset depreciation advisory: basis ${costBasis} cents over ${recoveryYears} yr → straight-line baseline ${annualStraightLine} cents/yr (verify MACRS convention & §179/bonus eligibility).`,
    findings: [
      {
        code: gaps.length ? 'DEPRECIATION_REVIEW_GAPS' : 'DEPRECIATION_SCHEDULE_PROPOSED',
        severity: gaps.length ? 'WARNING' : 'INFO',
        summary: `${rate === 10000 ? "Scenarios assume a full calendar year, 100% business use and no bonus or section 179." : "First-year options withheld pending business-use review."} Straight-line reference ${annualStraightLine} cents/yr. Confirm placed-in-service convention (HY/MQ/MM) and §179 limits.`,
        evidence_source_ids: typeof source === 'string' ? [source] : [],
        authority_citations: ['IRC §168 (MACRS)', 'IRC §179', 'IRS Pub. 946'],
        recommended_human_action: 'Preparer must confirm MACRS table convention and Form 4562 elections.',
      },
    ],
    structured_data: { tax_year: ctx.scope.tax_year, placed_in_service_date: date ?? null,
      asset_source_id: source ?? null, convention: convention ?? null, first_year_options: options,
      business_use_bps: rate, business_use_assumed: use === undefined,
      business_basis_cents: businessBasis, nonbusiness_basis_cents: costBasis - businessBasis,
      review_gaps: gaps, election_applied: false, cost_basis_cents: costBasis, recovery_period_years: recoveryYears, annual_straight_line_cents: annualStraightLine },
    authority_citations: ['IRC §168', 'IRC §179', 'IRS Pub. 946'],
  };
}

/** A25: Payroll Tax Agent — reconciles Form 941 quarterly wages vs. Form W-3/W-2 totals in integer cents. */
export function runA25PayrollTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const form941Wages = intOr(payload.form_941_total_wages_cents, -1);
  const w3Wages = intOr(payload.form_w3_total_wages_cents, -1);
  if (form941Wages < 0 || w3Wages < 0) throw new WorkforceError('PAYROLL_INVALID_WAGE_TOTALS', 400);
  const variance = form941Wages - w3Wages;
  const rows = payload.quarterly_payroll;
  const w3Tax = payload.form_w3_federal_withholding_cents;
  const periods: Json[] = [];
  const seen = new Set<number>();
  const affected: number[] = [];
  const sources = new Set(ctx.evidence.map(e => e.source_id));
  let wages = 0;
  let withholding = 0;
  let registerWages = 0;
  let registerTax = 0;
  let grossWageVariance = 0;
  let grossTaxVariance = 0;
  function cents(value: unknown): number {
    const n = intOr(value, -1);
    if (n < 0) throw new WorkforceError('PAYROLL_INVALID_CENTS', 400);
    return n;
  }
  if (w3Tax !== undefined) cents(w3Tax);
  if (rows !== undefined) {
    if (!Array.isArray(rows) || rows.length > 4) throw new WorkforceError('PAYROLL_INVALID_PERIODS', 400);
    for (const row of rows) {
      const q = intOr(row?.quarter);
      if (q < 1 || q > 4 || seen.has(q) || row.tax_year !== ctx.scope.tax_year) {
        throw new WorkforceError('PAYROLL_INVALID_PERIOD', 400);
      }
      seen.add(q);
      if (!sources.has(row.form_941_source_id) || !sources.has(row.payroll_source_id)) {
        throw new WorkforceError('PAYROLL_INVALID_EVIDENCE', 400);
      }
      const reported = cents(row.form_941_wages_cents);
      const tax = cents(row.form_941_federal_withholding_cents);
      wages = cents(wages + reported);
      withholding = cents(withholding + tax);
      const payrollWages = cents(row.payroll_wages_cents);
      const payrollTax = cents(row.payroll_federal_withholding_cents);
      registerWages = cents(registerWages + payrollWages);
      registerTax = cents(registerTax + payrollTax);
      const wageDiff = reported - payrollWages;
      const taxDiff = tax - payrollTax;
      grossWageVariance = cents(grossWageVariance + Math.abs(wageDiff));
      grossTaxVariance = cents(grossTaxVariance + Math.abs(taxDiff));
      if (wageDiff || taxDiff) affected.push(q);
      periods.push({ quarter: q, wage_variance_cents: wageDiff, federal_withholding_variance_cents: taxDiff,
        form_941_source_id: row.form_941_source_id, payroll_source_id: row.payroll_source_id });
    }
  }
  const missing = [1, 2, 3, 4].filter(q => !seen.has(q));
  const rollupDiff = missing.length ? null : wages - form941Wages;
  const taxVariance = missing.length || w3Tax === undefined ? null : withholding - cents(w3Tax);
  const registerWageDiff = missing.length ? null : registerWages - w3Wages;
  const registerTaxDiff = missing.length || w3Tax === undefined ? null : registerTax - cents(w3Tax);
  const offsets = grossWageVariance > Math.abs(wages - registerWages) ||
    grossTaxVariance > Math.abs(withholding - registerTax);
  const mismatch = Boolean(variance || rollupDiff || taxVariance || affected.length);
  const incomplete = taxVariance === null;
  const summary = `Annual wage variance: ${variance} cents. Federal withholding variance: ${taxVariance === null ? 'unverified' : taxVariance + ' cents'}. Quarterly wage rollup difference: ${rollupDiff ?? 'unverified'}. Flagged quarters: ${affected.join(', ') || 'none'}. ${offsets ? "Opposing quarterly differences require separate review. " : ""}Missing quarters: ${missing.join(', ') || 'none'}.`;
  const citations = ['Form 941 Instructions', 'Form W-2/W-3 General Instructions'];
  return {
    status: mismatch ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: variance ? 'PAYROLL_941_W3_VARIANCE' : mismatch ? 'PAYROLL_PERIOD_VARIANCE' :
        incomplete ? 'PAYROLL_EVIDENCE_REQUIRED' : 'PAYROLL_RECONCILED_ADVISORY',
      severity: mismatch ? 'HIGH' : incomplete ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      authority_citations: citations,
      recommended_human_action: 'Verify annual W-3 amounts and reconcile each quarter against payroll before filing.',
    }],
    structured_data: { form_941_wages_cents: form941Wages, form_w3_wages_cents: w3Wages, variance_cents: variance,
      tax_year: ctx.scope.tax_year, periods, affected_quarters: affected, missing_quarters: missing,
      quarterly_rollup_variance_cents: rollupDiff, federal_withholding_variance_cents: taxVariance,
      register_minus_w3_wages_cents: registerWageDiff,
      register_minus_w3_withholding_cents: registerTaxDiff,
      observed_absolute_wage_variance_cents: grossWageVariance,
      observed_absolute_withholding_variance_cents: grossTaxVariance,
      offsetting_quarter_variances: offsets,
      filing_authorized: false },
    authority_citations: citations,
  };
}

/** A26: Estimated Tax Agent — projects IRC §6654 safe-harbor quarterly estimated tax installments. */
export function runA26EstimatedTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const gaps: string[] = [];
  function cents(key: string) {
    const value = payload[key];
    if (value === undefined) {
      gaps.push(key);
      return 0;
    }
    if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
        (value < 0 && key !== 'prior_year_agi_cents') || Math.abs(value) > Number.MAX_SAFE_INTEGER / 12)
      throw new WorkforceError('ESTIMATED_TAX_INVALID_AMOUNT', 400);
    return value;
  }
  for (const key of ['married_filing_separately', 'prior_return_full_year']) {
    if (payload[key] === undefined) gaps.push(key);
    else if (typeof payload[key] !== 'boolean') throw new WorkforceError('ESTIMATED_TAX_INVALID_FLAG', 400);
  }
  const projected = cents('projected_current_tax_cents');
  const withholding = cents('expected_withholding_cents');
  const paid = cents('estimated_payments_cents');
  const receipts = payload.payment_receipts;
  let receiptTotal: number | null = null;
  const receiptSources = new Set<string>();
  if (receipts !== undefined) {
    if (!Array.isArray(receipts)) throw new WorkforceError('ESTIMATED_TAX_INVALID_RECEIPTS', 400);
    const sources = new Set(ctx.evidence.map(e => e.source_id));
    receiptTotal = 0;
    for (const row of receipts) {
      const id = row?.source_id;
      if (typeof id !== 'string' || !id.trim() || !sources.has(id) || receiptSources.has(id) ||
          row.tax_year !== ctx.scope.tax_year || !Number.isSafeInteger(row.amount_cents) || row.amount_cents <= 0) {
        throw new WorkforceError('ESTIMATED_TAX_INVALID_RECEIPT', 400);
      }
      receiptSources.add(id);
      receiptTotal += row.amount_cents;
      if (!Number.isSafeInteger(receiptTotal)) throw new WorkforceError('ESTIMATED_TAX_INVALID_AMOUNT', 400);
    }
    if (payload.estimated_payments_cents !== undefined && receiptTotal !== paid) gaps.push('payment_receipt_mismatch');
  }
  const priorEligible = payload.prior_return_full_year === true;
  const prior = priorEligible ? cents('prior_year_tax_cents') : 0;
  const agi = priorEligible ? cents('prior_year_agi_cents') : 0;
  const factor = agi > (payload.married_filing_separately ? 7_500_000 : 15_000_000) ? 11 : 10;
  const currentTarget = Math.ceil(projected * 9 / 10);
  const target = priorEligible ? Math.min(currentTarget, Math.ceil(prior * factor / 10)) : currentTarget;
  const annual = projected - withholding < 100_000 ? 0 : Math.max(0, target - withholding);
  const balance = Math.max(0, annual - paid);
  let allocated = 0;
  const schedule = [1, 2, 3, 4].map(period => {
    const cumulative = Math.max(0, Math.ceil(annual * period / 4) - paid);
    const amount = cumulative - allocated;
    allocated = cumulative;
    return amount;
  });
  if (allocated !== balance || schedule.some(v => !Number.isSafeInteger(v) || v < 0))
    throw new WorkforceError('ESTIMATED_TAX_INVALID_SCHEDULE', 500);
  if (!ctx.evidence.length) gaps.push('case_evidence');
  const summary = gaps.includes('payment_receipt_mismatch') ? 'Receipt amounts disagree with reported payments. Reconcile before preparing vouchers.' : gaps.length ? 'Estimated tax worksheet incomplete. Verify missing inputs before proposing payments.'
    : `Estimated tax remaining after withholding and payments is ${balance} cents. Professional review required.`;
  const citations = ['IRC §6654(d), (e)'];
  return {
    status: gaps.length ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary,
    findings: [{
      code: gaps.length ? 'ESTIMATED_TAX_DATA_REQUIRED' : 'ESTIMATED_TAX_VOUCHERS_PROPOSED',
      severity: gaps.length ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      authority_citations: citations,
      recommended_human_action: 'Confirm approved totals, prior return eligibility, special rules and payment dates before preparing vouchers.',
    }],
    structured_data: {
      receipt_source_ids: [...receiptSources], receipt_total_cents: receiptTotal,
      receipt_minus_reported_cents: receiptTotal === null || payload.estimated_payments_cents === undefined
        ? null : receiptTotal - paid,
      missing_inputs: gaps, payment_authorized: false,
      assumptions: 'Regular individual method, projected tax net of credits, even withholding, payments applied earliest first. No penalty calculation.',
      safe_harbor_target_cents: gaps.length ? null : target,
      remaining_due_cents: gaps.length ? null : balance,
      quarterly_installment_cents: gaps.length ? null : schedule[0] ?? 0,
      installments_cents: gaps.length ? [] : schedule,
      estimated_payments_cents: payload.estimated_payments_cents === undefined ? null : paid,
    },
    authority_citations: citations,
  };
}

/** A27: Tax Planning Agent — compares deterministic baseline vs. scenario tax outcomes for CPA/EA advisory. */
export function runA27TaxPlanning(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const baselineTax = intOr(payload.baseline_tax_cents, -1);
  const scenarioTax = intOr(payload.scenario_tax_cents, -1);
  function label(value: unknown, limit: number) {
    if (typeof value !== 'string' || !value.trim() || value.length > limit || Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
      throw new WorkforceError('TAX_PLANNING_INVALID_LABEL', 400);
    return value.trim();
  }
  const strategyName = payload.strategy_name === undefined ? 'Unnamed Strategy' : label(payload.strategy_name, 100);
  const rules = payload.rule_set === undefined ? null : label(payload.rule_set, 100);
  const assumptions = payload.assumptions === undefined ? null : label(payload.assumptions, 500);
  const rows: Json[] = [];
  const missingCosts: string[] = [];
  const combinedCosts: { strategy_name: string; total_cost_cents: number }[] = [];
  const names = new Set<string>();
  function compare(name: string, tax: number, cost: unknown) {
    const expense = cost === undefined ? null : intOr(cost, -1);
    const key = name.toLowerCase();
    if (baselineTax < 0 || tax < 0 || names.has(key) ||
        (expense !== null && (expense < 0 || !Number.isSafeInteger(tax + expense))))
      throw new WorkforceError('TAX_PLANNING_INVALID_SCENARIO', 400);
    names.add(key);
    if (expense === null) missingCosts.push(name);
    else combinedCosts.push({ strategy_name: name, total_cost_cents: tax + expense });
    const savings = baselineTax - tax;
    rows.push({ strategy_name: name, scenario_tax_cents: tax, estimated_savings_cents: savings,
      implementation_cost_cents: expense, net_benefit_cents: expense === null ? null : savings - expense,
      tax_change: savings > 0 ? 'DECREASE' : savings < 0 ? 'INCREASE' : 'UNCHANGED' });
  }
  compare(strategyName, scenarioTax, payload.implementation_cost_cents);
  const alternatives = payload.alternatives === undefined ? [] : payload.alternatives;
  if (!Array.isArray(alternatives) || alternatives.length > 9)
    throw new WorkforceError('TAX_PLANNING_INVALID_ALTERNATIVES', 400);
  for (const row of alternatives) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        Object.keys(row).some(k => !['strategy_name', 'scenario_tax_cents', 'implementation_cost_cents'].includes(k)))
      throw new WorkforceError('TAX_PLANNING_INVALID_ALTERNATIVE', 400);
    compare(label(row.strategy_name, 100), intOr(row.scenario_tax_cents, -1), row.implementation_cost_cents);
  }
  const gaps: string[] = [];
  if (!rules) gaps.push('rule_set');
  if (!assumptions) gaps.push('assumptions');
  if (!ctx.evidence.length) gaps.push('baseline_evidence');
  // Keep the unchanged baseline in contention and never impute zero cost.
  const comparable = !gaps.length && !missingCosts.length;
  const lowest = comparable ? Math.min(baselineTax, ...combinedCosts.map(row => row.total_cost_cents)) : null;
  const leaders = combinedCosts.filter(row => row.total_cost_cents === lowest).map(row => row.strategy_name);
  const delta = baselineTax - scenarioTax;
  const change = delta === 0 ? 'unchanged' : `${Math.abs(delta)} cents ${delta > 0 ? 'lower' : 'higher'}`;
  const summary = `${rows.length} scenario(s) compared. Tax under "${strategyName}" is ${change}. ${missingCosts.length ? "Some implementation costs are missing. " : ""}CPA/EA review required.`;
  return {
    status: 'REVIEW_REQUIRED',
    summary,
    findings: [{
      code: 'PLANNING_SCENARIO_COMPARED',
      severity: gaps.length || missingCosts.length ? 'WARNING' : 'INFO',
      summary: gaps.length ? `Incomplete comparison. Verify ${gaps.join(', ')}.` : summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: 'Verify the approved baseline, calculator results, common assumptions and incremental costs before client presentation.',
    }],
    structured_data: { strategy_name: strategyName, baseline_tax_cents: baselineTax,
      scenario_tax_cents: scenarioTax, estimated_savings_cents: delta, comparisons: rows,
      combined_costs: combinedCosts, missing_costs_for: missingCosts,
      lowest_total_cost_cents: lowest, lowest_cost_strategies: leaders,
      baseline_among_lowest: lowest === null ? null : lowest === baselineTax,
      maximum_net_benefit_cents: lowest === null ? null : baselineTax - lowest,
      rule_set: rules, assumptions, missing_inputs: gaps, presentation_authorized: false },
  };
}

/** A28: Tax Calculation Verification Agent — independently verifies deterministic tax calculation engine sums & invariants. */
export function runA28CalculationVerification(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const gaps: string[] = [];
  const differences: string[] = [];
  function amount(value: unknown) {
    const result = intOr(value, -1);
    if (result < 0) throw new WorkforceError('CALC_VERIFICATION_INVALID_INPUTS', 400);
    return result;
  }
  function reported(key: string) {
    if (payload[key] !== undefined) return amount(payload[key]);
    gaps.push(key);
    return null;
  }
  function reference(key: string) {
    const value = payload[key];
    if (value === undefined) {
      gaps.push(key);
      return null;
    }
    if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(value))
      throw new WorkforceError('CALC_INVALID_REFERENCE', 400);
    return value;
  }
  const sources = ctx.evidence.map(e => e.source_id);
  const snapshot = reference('snapshot_source_id');
  if (snapshot !== null && !sources.includes(snapshot))
    throw new WorkforceError('CALC_SNAPSHOT_OUT_OF_SCOPE', 403);
  const engine = reference('engine_version');
  const rules = reference('rule_set_id');
  const tax = amount(payload.computed_total_tax_cents);
  const paid = amount(payload.total_payments_and_credits_cents);
  const due = reported('reported_balance_due_cents');
  const refund = reported('reported_refund_cents');
  const expectedDue = Math.max(0, tax - paid);
  const expectedRefund = Math.max(0, paid - tax);
  if (due !== null && due !== expectedDue) differences.push('balance_due');
  if (refund !== null && refund !== expectedRefund) differences.push('refund');

  function reconcile(key: string, total: number) {
    const lines = payload[key];
    if (lines === undefined) {
      gaps.push(key);
      return null;
    }
    if (!Array.isArray(lines) || !lines.length || lines.length > 256)
      throw new WorkforceError('CALC_INVALID_COMPONENTS', 400);
    let sum = 0;
    for (const line of lines) sum = amount(sum + amount(line));
    if (sum !== total) differences.push(key);
    return sum;
  }
  const taxSum = reconcile('tax_components_cents', tax);
  const paidSum = reconcile('payment_components_cents', paid);
  const comparison = payload.comparison_output;
  let comparisonSource: string | null = null;
  const variances: Record<string, number> = {};
  if (comparison !== undefined) {
    if (!comparison || typeof comparison !== 'object' || Array.isArray(comparison))
      throw new WorkforceError('CALC_INVALID_COMPARISON', 400);
    const other = comparison as Record<string, unknown>;
    const id = other.source_id;
    if (typeof id !== 'string' || !id.trim() || id === snapshot || !sources.includes(id))
      throw new WorkforceError('CALC_COMPARISON_OUT_OF_SCOPE', 403);
    if (!snapshot || !engine || !rules || other.snapshot_source_id !== snapshot ||
        other.engine_version !== engine || other.rule_set_id !== rules)
      throw new WorkforceError('CALC_COMPARISON_CONTEXT_MISMATCH', 400);
    comparisonSource = id;
    const expected = { computed_total_tax_cents: tax, total_payments_and_credits_cents: paid,
      balance_due_cents: expectedDue, refund_cents: expectedRefund };
    for (const [key, value] of Object.entries(expected)) {
      variances[key] = amount(other[key]) - value;
      if (variances[key] !== 0) differences.push('comparison_output.' + key);
    }
  }
  const mismatch = differences.length > 0;
  const complete = !mismatch && gaps.length === 0;
  const summary = mismatch ? `Calculation discrepancies in ${differences.join(', ')}.`
    : complete ? 'Supplied component sums and reported balances agree to the cent. Reviewer confirmation required.'
    : `Incomplete verification. Supply ${gaps.join(', ')}.`;
  return {
    status: complete ? 'ADVISORY' : 'REVIEW_REQUIRED',
    summary,
    findings: [{
      code: mismatch ? 'CALCULATION_VERIFICATION_MISMATCH' : complete ? 'CALCULATION_VERIFIED_ADVISORY' : 'CALCULATION_VERIFICATION_INCOMPLETE',
      severity: mismatch ? 'CRITICAL' : complete ? 'INFO' : 'WARNING',
      summary,
      evidence_source_ids: [snapshot, comparisonSource].filter((id): id is string => id !== null),
      recommended_human_action: 'Confirm snapshot approval and reproduce the calculation using the recorded engine and rules before accepting.',
    }],
    structured_data: {
      verified_tie_out: due === expectedDue && refund === expectedRefund,
      components_and_balances_match: complete, engine_replayed: false, filing_authorized: false,
      snapshot_source_id: snapshot, engine_version: engine, rule_set_id: rules,
      comparison_source_id: comparisonSource,
      comparison_minus_expected_cents: comparisonSource ? variances : null,
      missing_inputs: gaps, discrepancies: differences,
      tax_component_sum_cents: taxSum, payment_component_sum_cents: paidSum,
      computed_total_tax_cents: tax, total_payments_and_credits_cents: paid,
      reported_balance_due_cents: due, reported_refund_cents: refund,
      expected_balance_due_cents: expectedDue, expected_refund_cents: expectedRefund,
    },
  };
}

/** A29: Return Preparation Agent — checks assembly prerequisites (verified facts, calc run, mapped schedules) without writing return. */
export function runA29ReturnPreparation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  function confirmed(key: string) {
    if (payload[key] !== undefined && typeof payload[key] !== 'boolean')
      throw new WorkforceError('RETURN_INVALID_CONFIRMATION', 400);
    return payload[key] === true;
  }
  const count = intOr(payload.open_blocking_exceptions, -1);
  if (payload.open_blocking_exceptions !== undefined && count < 0)
    throw new WorkforceError('RETURN_INVALID_EXCEPTION_COUNT', 400);
  function formId(value: unknown) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,47}$/.test(value))
      throw new WorkforceError('RETURN_INVALID_FORM', 400);
    return value.trim().replace(/ +/g, ' ').toUpperCase();
  }
  const rows = payload.selected_forms === undefined ? [] : payload.selected_forms;
  if (!Array.isArray(rows) || rows.length > 100) throw new WorkforceError('RETURN_INVALID_FORM_SET', 400);
  const sources = new Set(ctx.evidence.map(e => e.source_id));
  const forms = new Map<string, { dependencies: string[]; source: string | null }>();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        Object.keys(row).some(k => !['form_id', 'depends_on', 'mapping_source_id'].includes(k)))
      throw new WorkforceError('RETURN_INVALID_FORM_ROW', 400);
    const id = formId(row.form_id);
    const deps = row.depends_on === undefined ? [] : row.depends_on;
    if (forms.has(id) || !Array.isArray(deps) || deps.length > 20)
      throw new WorkforceError('RETURN_INVALID_FORM_DEPENDENCIES', 400);
    const source = row.mapping_source_id;
    if (source !== undefined && (typeof source !== 'string' || !source.trim() || !sources.has(source)))
      throw new WorkforceError('RETURN_MAPPING_OUT_OF_SCOPE', 403);
    forms.set(id, { dependencies: [...new Set(deps.map(formId))], source: source ?? null });
  }

  const required = payload.required_forms;
  if (required !== undefined && (!Array.isArray(required) || !required.length || required.length > 100))
    throw new WorkforceError('RETURN_INVALID_REQUIRED_FORMS', 400);
  const requiredIds = new Set<string>(Array.isArray(required) ? required.map(formId) : []);
  const blockers = new Map<string, string[]>();
  const visiting = new Set<string>();
  const resolved = new Map<string, boolean>();
  const missing = new Set<string>();
  const checklist: Json[] = [];
  function visit(id: string): boolean {
    if (visiting.has(id)) throw new WorkforceError('RETURN_CYCLIC_DEPENDENCY', 400);
    if (resolved.has(id)) return resolved.get(id) === true;
    const form = forms.get(id);
    if (!form) {
      missing.add(id);
      blockers.set(id, [id]);
      return false;
    }
    visiting.add(id);
    const blocked = form.dependencies.filter(dep => !visit(dep));
    visiting.delete(id);
    const mapped = form.source !== null && blocked.length === 0;
    const roots = new Set(blocked.flatMap(dep => blockers.get(dep) ?? []));
    if (!form.source) roots.add(id);
    blockers.set(id, [...roots]);
    resolved.set(id, mapped);
    checklist.push({ form_id: id, depends_on: form.dependencies, blocked_by: blocked, root_blockers: [...roots],
      mapping_source_id: form.source, mapping_chain_complete: mapped });
    return mapped;
  }
  for (const id of forms.keys()) visit(id);
  const omitted = [...requiredIds].filter(id => !forms.has(id));
  for (const id of omitted) missing.add(id);
  const checks = {
    required_forms_selected: omitted.length === 0,
    verified_facts_complete: confirmed('verified_facts_complete'),
    approved_calculation_run: confirmed('approved_calculation_run'),
    form_mapping_complete: confirmed('form_mapping_complete'),
    open_blocking_exceptions: count === 0,
    case_available: !!ctx.caseRecord && ['ACTIVE', 'IN_REVIEW', 'READY'].includes(ctx.caseRecord.status),
    selected_forms: forms.size > 0,
    mapping_dependencies: forms.size > 0 && [...resolved.values()].every(Boolean),
  };
  const unmet = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  const summary = unmet.length ? `Assembly blocked by ${unmet.join(', ')}.`
    : 'Draft checklist ready for preparer review. Confirm case approvals and selected forms.';
  return {
    status: unmet.length ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: unmet.length ? 'RETURN_ASSEMBLY_PREREQUISITES_UNMET' : 'RETURN_ASSEMBLY_READY',
      severity: unmet.length ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: [...new Set([...forms.values()].flatMap(f => f.source ? [f.source] : []))],
      recommended_human_action: 'Verify the approved calculation and facts against the case, then review dependencies in checklist order.',
    }],
    structured_data: { checks, unmet_prerequisites: unmet, checklist, missing_forms: [...missing],
      required_forms_checked: required !== undefined, omitted_required_forms: omitted,
      unmapped_forms: [...forms].filter(([, form]) => !form.source).map(([id]) => id),
      return_written: false, filing_authorized: false },
  };
}

/** A30: Form Mapping Agent — maps validated case facts to canonical IRS form lines with explicit schema verification. */
export function runA30FormMapping(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const formId = payload.form_id ?? 'FORM_1040';
  if (payload.form_id === null || typeof formId !== 'string' || !/^[A-Z0-9_-]{1,40}$/.test(formId))
    throw new WorkforceError('MAPPING_INVALID_FORM', 400);
  function fields(input: unknown): Record<string, unknown> {
    if (input === undefined) return {};
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 100)
      throw new WorkforceError('MAPPING_INVALID_FIELDS', 400);
    return input as Record<string, unknown>;
  }
  const facts = fields(payload.fact_values);
  const prior = fields(payload.previous_values);
  const refs = fields(payload.fact_source_ids);
  const versions = fields(payload.fact_source_versions);
  for (const [key, version] of Object.entries(versions)) {
    if (!Object.prototype.hasOwnProperty.call(refs, key) || typeof version !== 'number' ||
        !Number.isSafeInteger(version) || version < 1)
      throw new WorkforceError('MAPPING_INVALID_VERSION', 400);
  }
  const conflicts: Json[] = [];
  const scope = ctx.scope;
  const year = scope.tax_year;
  const supported = formId === 'FORM_1040' && (year === 2024 || year === 2025);
  const lines = new Map<string, string>([
    ['w2_wages_cents', '1a'], ['taxable_interest_cents', '2b'], ['ordinary_dividends_cents', '3b'],
    ['agi_cents', year === 2025 ? '11a' : '11'], ['deduction_cents', year === 2025 ? '12e' : '12'],
    ['taxable_income_cents', '15'], ['total_tax_cents', '24'],
  ]);
  const mapped: Json[] = [];
  const unresolved: string[] = [];
  const used = new Set<string>();
  for (const key of [...new Set([...Object.keys(facts), ...Object.keys(prior), ...Object.keys(refs)])].sort()) {
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(key)) throw new WorkforceError('MAPPING_INVALID_KEY', 400);
    const line = lines.get(key);
    const value = facts[key];
    const previous = prior[key];
    const source = refs[key];
    const matches = ctx.evidence.filter(e => e.source_id === source && e.tenant_id === scope.tenant_id &&
      e.tax_case_id === scope.tax_case_id && e.client_id === scope.client_id && e.tax_year === year &&
      e.quarantine_status === 'CLEAN' && e.document_status === 'VERIFIED' &&
      Number.isSafeInteger(e.document_version) && e.document_version > 0);
    const evidence = matches[0];
    if (source !== undefined && (typeof source !== 'string' || !source.trim() || !evidence)) throw new WorkforceError('MAPPING_SOURCE_UNAVAILABLE', 403);
    if (evidence && source !== undefined) {
      const expected = versions[key];
      const reason = matches.length > 1 ? 'AMBIGUOUS_SOURCE' :
        payload.fact_source_versions === undefined ? null :
        expected === undefined ? 'VERSION_REQUIRED' :
        expected !== evidence.document_version ? 'VERSION_CHANGED' : null;
      if (reason) {
        conflicts.push({ fact_key: key, source_id: evidence.source_id, reason,
          expected_version: typeof expected === 'number' ? expected : null,
          available_version: matches.length === 1 ? evidence.document_version : null });
        unresolved.push(key);
        continue;
      }
    }
    if (source === undefined || !supported || !line || !evidence || typeof value !== 'number' || !Number.isSafeInteger(value) ||
        (previous !== undefined && (typeof previous !== 'number' || !Number.isSafeInteger(previous)))) {
      unresolved.push(key);
      continue;
    }
    used.add(evidence.source_id);
    mapped.push({ fact_key: key, form_line: 'Line ' + line, value, previous_value: previous ?? null,
      change: previous === undefined ? 'ADD' : previous === value ? 'UNCHANGED' : 'UPDATE',
      source_id: evidence.source_id, document_version: evidence.document_version });
  }
  const review = !mapped.length || unresolved.length > 0;
  const summary = supported ? `Staged ${mapped.length} mapping(s), ${unresolved.length} unresolved. Preparer review required.`
    : 'No supported schema for this form and case year. Manual mapping required.';
  return {
    status: review ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: review ? 'UNMAPPED_FORM_FIELDS' : 'FORM_MAPPING_PROPOSED',
      severity: review ? 'WARNING' : 'INFO',
      summary, evidence_source_ids: [...used],
      recommended_human_action: 'Check amounts against the cited document versions and confirm the current return before applying changes.',
    }],
    structured_data: { form_id: formId, schema_version: supported ? `FORM_1040:${year}:v1` : null,
      version_conflicts: conflicts, version_check_requested: payload.fact_source_versions !== undefined,
      mapped_lines: mapped, unmapped_keys: unresolved, return_mutated: false },
  };
}

/** A31: Return Diagnostics Agent — detects incomplete/inconsistent return fields, missing schedules, and cross-form mismatches. */
export function runA31ReturnDiagnostics(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const issues: Array<{ code: string; severity: 'WARNING' | 'CRITICAL'; message: string }> = [];
  const missing: string[] = [];
  function flag(key: string) {
    const value = payload[key];
    if (value === undefined) missing.push(key);
    else if (typeof value !== 'boolean') throw new WorkforceError('DIAG_INVALID_FLAG', 400);
    return value;
  }
  function amount(key: string) {
    if (payload[key] === undefined) {
      missing.push(key);
      return null;
    }
    const value = intOr(payload[key], -1);
    if (value < 0) throw new WorkforceError('DIAG_INVALID_AMOUNT', 400);
    return value;
  }
  const status = payload.filing_status;
  if (status === undefined) missing.push('filing_status');
  else if (typeof status !== 'string' || !['SINGLE', 'S', 'MFJ', 'MFS', 'HOH', 'QSS', 'QW'].includes(status))
    throw new WorkforceError('DIAG_INVALID_FILING_STATUS', 400);
  const income = amount('taxable_income_cents');
  const tax = amount('total_tax_cents');
  const withheld = flag('has_w2_withholding');
  const count = amount('w2_count');
  const cited = new Map<string, number>();
  function cite(id: unknown) {
    if (id === undefined) {
      missing.push('snapshot_source_id');
      return;
    }
    const matches = ctx.evidence.filter(e => e.source_id === id && e.tenant_id === ctx.scope.tenant_id &&
      e.client_id === ctx.scope.client_id && e.tax_case_id === ctx.scope.tax_case_id && e.tax_year === ctx.scope.tax_year &&
      e.quarantine_status === 'CLEAN' && e.document_status === 'VERIFIED' &&
      Number.isSafeInteger(e.document_version) && e.document_version > 0);
    const doc = matches[0];
    if (matches.length !== 1 || !doc || typeof id !== 'string' || !id.trim()) throw new WorkforceError('DIAG_SOURCE_UNAVAILABLE', 403);
    if (cited.has(id)) throw new WorkforceError('DIAG_DUPLICATE_SOURCE', 400);
    cited.set(id, doc.document_version);
  }
  cite(payload.snapshot_source_id);
  const rows = payload.w2_workpapers;
  let sum: number | null = null;
  const checkWages = payload.w2_wages_cents !== undefined ||
    (Array.isArray(rows) && rows.some(row => row?.wages_cents !== undefined));
  const wages = checkWages ? amount('w2_wages_cents') : null;
  let wageSum: number | null = null;
  if (checkWages || rows !== undefined || withheld === true || (count ?? 0) > 0 || payload.reported_w2_withholding_cents !== undefined) {
    const reported = amount('reported_w2_withholding_cents');
    if (rows === undefined) missing.push('w2_workpapers');
    else {
      if (!Array.isArray(rows) || rows.length > 100) throw new WorkforceError('DIAG_INVALID_WORKPAPERS', 400);
      sum = 0;
      let subtotal = 0;
      let complete = true;
      for (const row of rows) {
        if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.source_id !== 'string' ||
            Object.keys(row).some(k => !['source_id', 'withholding_cents', 'wages_cents'].includes(k)))
          throw new WorkforceError('DIAG_INVALID_WORKPAPER', 400);
        cite(row.source_id);
        const cents = intOr(row.withholding_cents, -1);
        if (cents < 0 || !Number.isSafeInteger(sum + cents)) throw new WorkforceError('DIAG_INVALID_AMOUNT', 400);
        sum += cents;
        if (checkWages) {
          if (row.wages_cents === undefined) complete = false;
          else {
            const value = intOr(row.wages_cents, -1);
            if (value < 0 || !Number.isSafeInteger(subtotal + value))
              throw new WorkforceError('DIAG_INVALID_AMOUNT', 400);
            subtotal += value;
          }
        }
      }
      if (checkWages && !complete) missing.push('w2_workpapers.wages_cents');
      if (checkWages && complete) {
        wageSum = subtotal;
        if (wages !== null && wages !== subtotal)
          issues.push({ code: 'DIAG_W2_WAGE_MISMATCH', severity: 'CRITICAL',
            message: 'Reconcile reported W-2 wages against the verified workpapers.' });
      }
      if ((count !== null && rows.length !== count) || (reported !== null && sum !== reported) ||
          (withheld !== undefined && withheld !== (sum > 0)))
        issues.push({ code: 'DIAG_W2_MISMATCH', severity: 'CRITICAL', message: 'Reconcile the W-2 count, withholding indicator and total against workpapers.' });
    }
  }
  if (flag('has_schedule_c_income') && flag('schedule_c_attached') === false) {
    issues.push({ code: 'DIAG_MISSING_SCHEDULE_C', severity: 'CRITICAL', message: 'Business income reported without Schedule C attached.' });
  }
  if (withheld && count === 0) {
    issues.push({ code: 'DIAG_WITHHOLDING_WITHOUT_W2', severity: 'CRITICAL', message: 'Federal W-2 withholding present with zero W-2 source records.' });
  }
  if (payload.filing_status === 'MFJ' && flag('spouse_present') === false) {
    issues.push({ code: 'DIAG_MFJ_MISSING_SPOUSE', severity: 'CRITICAL', message: 'Married Filing Jointly selected without spouse record.' });
  }
  if (income !== null && income > 0 && tax === 0) {
    issues.push({ code: 'DIAG_ZERO_TAX_ON_POSITIVE_INCOME', severity: 'WARNING', message: 'Positive taxable income shows zero computed tax; verify credits/capital-gains worksheets.' });
  }

  if (missing.length) issues.push({ code: 'DIAG_INCOMPLETE', severity: 'CRITICAL', message: 'Missing inputs: ' + missing.join(', ') });
  const sources = [...cited.keys()];
  const criticalCount = issues.filter(i => i.severity === 'CRITICAL').length;
  return {
    status: issues.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: issues.length
      ? `Return diagnostics found ${issues.length} issue(s) (${criticalCount} blocking/critical).`
      : 'Return diagnostics passed baseline consistency checks; reviewer confirmation required.',
    findings: issues.length
      ? issues.map(i => ({
          code: i.code,
          severity: i.severity,
          summary: i.message,
          evidence_source_ids: sources,
          recommended_human_action: 'Resolve diagnostic finding before advancing to reviewer sign-off.',
        }))
      : [
          {
            code: 'DIAGNOSTICS_CLEAR_ADVISORY',
            severity: 'INFO',
            summary: 'No baseline return diagnostic errors detected.',
            evidence_source_ids: sources,
            recommended_human_action: 'Proceed to human reviewer inspection.',
          },
        ],
    structured_data: { diagnostic_count: issues.length, blocking_count: criticalCount, diagnostics: issues,
      blocking_codes: issues.filter(i => i.severity === 'CRITICAL').map(i => i.code),
      warning_codes: issues.filter(i => i.severity === 'WARNING').map(i => i.code),
      w2_wage_sum_cents: wageSum,
      w2_wage_variance_cents: wageSum === null || wages === null ? null : wageSum - wages,
      missing_inputs: missing, w2_withholding_sum_cents: sum, filing_authorized: false,
      evidence_versions: [...cited].map(([source_id, document_version]) => ({ source_id, document_version })) },
  };
}

const TAX_ROLES = ['accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea'] as const;

export const BATCH_3_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A17', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Tax Research Agent', workflow_stages: [7, 8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'CPA_EA',
    // No verified authority provider is connected to this handler. Reviewers may
    // acknowledge this evidence-gathering memo but not approve a tax position.
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'tax_issue', 'authority_citations', 'jurisdiction', 'research_date', 'applicability_date', 'candidate_versions'], authorized_tools: ['tax_authority.search'],
    data_classes: ['INTERNAL', 'TAX_DATA'], output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA17TaxResearch',
    handler: runA17TaxResearch,
  },
  {
    agent_id: 'A18', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Federal Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'filing_status', 'gross_income_cents', 'above_the_line_adjustments_cents', 'itemized_deductions_cents', 'fact_evidence'],
    authorized_tools: ['tax_authority.search', 'calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA18FederalTax',
    handler: runA18FederalTax,
  },
  {
    agent_id: 'A19', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'State Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'resident_state', 'income_source_states', 'state_adjustments', 'jurisdiction_evidence'],
    authorized_tools: ['tax_authority.search'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA19StateTax',
    handler: runA19StateTax,
  },
  {
    agent_id: 'A20', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Entity Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'entity_type', 'owner_count', 'officer_compensation_cents', 'distributions_cents', 'llc_tax_classification', 'election_source_id', 'election_effective_date', 'entity_fact_evidence'],
    authorized_tools: ['tax_authority.search'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA20EntityTax',
    handler: runA20EntityTax,
  },
  {
    agent_id: 'A21', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Individual Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'w2_wages_cents', 'schedule_c_net_cents', 'investment_income_cents', 'schedule_se_line_4c_cents', 'net_se_earnings_cents', 'church_employee_income_cents', 'reported_income_subtotal_cents', 'income_fact_evidence'],
    authorized_tools: ['calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA21IndividualTax',
    handler: runA21IndividualTax,
  },
  {
    agent_id: 'A22', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Deduction Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'filing_status', 'state_local_tax_paid_cents', 'mortgage_interest_cents', 'charitable_contributions_cents', 'modified_agi_cents', 'deduction_evidence'],
    authorized_tools: ['tax_authority.search'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA22Deduction',
    handler: runA22Deduction,
  },
  {
    agent_id: 'A23', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Credit Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'qualifying_children_under_17', 'agi_cents', 'modified_agi_cents', 'filing_status'],
    authorized_tools: ['tax_authority.search', 'calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA23Credit',
    handler: runA23Credit,
  },
  {
    agent_id: 'A24', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Depreciation Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'cost_basis_cents', 'recovery_period_years', 'placed_in_service_date', 'asset_source_id', 'convention'],
    authorized_tools: ['calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA', 'FINANCIAL_DATA'],
    output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA24Depreciation',
    handler: runA24Depreciation,
  },
  {
    agent_id: 'A25', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Payroll Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'form_941_total_wages_cents', 'form_w3_total_wages_cents', 'quarterly_payroll', 'form_w3_federal_withholding_cents'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'TAX_DATA', 'FINANCIAL_DATA'],
    output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA25PayrollTax',
    handler: runA25PayrollTax,
  },
  {
    agent_id: 'A26', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Estimated Tax Agent', workflow_stages: [9, 10, 11],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'prior_year_tax_cents', 'prior_year_agi_cents', 'projected_current_tax_cents', 'expected_withholding_cents', 'estimated_payments_cents', 'prior_return_full_year', 'married_filing_separately'],
    authorized_tools: ['calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_REVIEWER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA26EstimatedTax',
    handler: runA26EstimatedTax,
  },
  {
    agent_id: 'A27', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Tax Planning Agent', workflow_stages: [9, 10, 11],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'REJECT_PROPOSAL'],
    authorized_inputs: ['scope', 'strategy_name', 'baseline_tax_cents', 'scenario_tax_cents', 'rule_set', 'assumptions', 'implementation_cost_cents', 'alternatives'],
    authorized_tools: ['calculation.execute', 'tax_authority.search'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA27TaxPlanning',
    handler: runA27TaxPlanning,
  },
  {
    agent_id: 'A28', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Tax Calculation Verification Agent', workflow_stages: [10, 11, 12],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'computed_total_tax_cents', 'total_payments_and_credits_cents', 'reported_balance_due_cents', 'reported_refund_cents',
      'snapshot_source_id', 'engine_version', 'rule_set_id', 'tax_components_cents', 'payment_components_cents'],
    authorized_tools: ['calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA28CalculationVerification',
    handler: runA28CalculationVerification,
  },
  {
    agent_id: 'A29', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Return Preparation Agent', workflow_stages: [10, 11],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'verified_facts_complete', 'approved_calculation_run', 'form_mapping_complete', 'open_blocking_exceptions', 'selected_forms'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA29ReturnPreparation',
    handler: runA29ReturnPreparation,
  },
  {
    agent_id: 'A30', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Form Mapping Agent', workflow_stages: [10, 11],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'form_id', 'fact_values', 'previous_values', 'fact_source_ids'],
    authorized_tools: ['workflow.read', 'workflow.propose'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA30FormMapping',
    handler: runA30FormMapping,
  },
  {
    agent_id: 'A31', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Return Diagnostics Agent', workflow_stages: [11, 12],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'],
    authorized_inputs: ['scope', 'has_schedule_c_income', 'schedule_c_attached', 'has_w2_withholding', 'w2_count', 'filing_status', 'spouse_present', 'taxable_income_cents', 'total_tax_cents',
      'snapshot_source_id', 'w2_workpapers', 'reported_w2_withholding_cents'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA31ReturnDiagnostics',
    handler: runA31ReturnDiagnostics,
  },
]);
