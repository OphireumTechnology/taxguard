import { STANDARD_DEDUCTION_CENTS_BY_YEAR } from '../../../tax/federalStandardDeduction';
import { estimateTax } from '../../../../ai/estimatedTax';
import type { Json } from '../../../../ai/types';
import { assemblyFormId, checkReturnAssemblyEvidence } from './returnAssemblyEvidence';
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
const STANDARD_DEDUCTION_CENTS: Record<number, Record<string, number>> = Object.fromEntries(
  Object.entries(STANDARD_DEDUCTION_CENTS_BY_YEAR).map(([year, t]) => [year, {
    SINGLE: t.SINGLE, MFJ: t.MARRIED_FILING_JOINTLY, MFS: t.MARRIED_FILING_SEPARATELY, HOH: t.HEAD_OF_HOUSEHOLD,
  }]),
);

/** A17: Tax Research Agent — verifies versioned authority citations & routes missing/ambiguous authority to CPA/EA. */
export function runA17TaxResearch(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const issue = typeof payload.tax_issue === 'string' ? payload.tax_issue.trim() : '';
  if (!issue) throw new WorkforceError('TAX_RESEARCH_ISSUE_REQUIRED', 400);
  if (issue.length > 4000) throw new WorkforceError('TAX_RESEARCH_INVALID_ISSUE', 400);
  const invalid = (): never => { throw new WorkforceError('TAX_RESEARCH_INVALID_SOURCE', 400); };
  const raw = payload.authority_citations;
  const authorities = strArray(raw).map(v => v.trim());
  if (raw !== undefined && (!Array.isArray(raw) || raw.length !== authorities.length ||
      authorities.length > 50 || authorities.some(v => v.length > 256) ||
      new Set(authorities).size !== authorities.length)) invalid();
  const metadata = payload.authority_versions;
  if (metadata !== undefined && (!Array.isArray(metadata) || metadata.length !== authorities.length)) invalid();
  const year = ctx.scope.tax_year;
  const date = (v: unknown): string => {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v) return invalid();
    return v;
  };
  // The day of the event inside the tax year. Without it only the coverage of the whole year is compared.
  const eventDate = payload.applicability_date === undefined ? null : date(payload.applicability_date);
  if (eventDate && Number(eventDate.slice(0, 4)) !== year) throw new WorkforceError('TAX_RESEARCH_INVALID_APPLICABILITY_DATE', 400);
  // Only documents linked to a citation count for it. A document that was merely selected proves nothing about it.
  const authorized = new Set(ctx.evidence.map(e => e.source_id));
  const gaps = new Set<string>();
  const checks = authorities.map((citation, index) => {
    if (!Array.isArray(metadata)) return { citation, applicability: 'VERSION_REQUIRED', evidence_source_ids: [] as string[] };
    const source = metadata[index];
    if (!source || source.citation !== citation || typeof source.version !== 'string' ||
        !source.version.trim() || source.version.length > 100 || typeof source.jurisdiction !== 'string' ||
        !/^[A-Z]{2}(-[A-Z]{2})?$/.test(source.jurisdiction)) return invalid();
    const start = date(source.effective_from);
    const end = source.effective_through === undefined ? null : date(source.effective_through);
    if (end && end < start) return invalid();
    const applicability = start > year + '-12-31' || (end && end < year + '-01-01')
      ? 'OUTSIDE_YEAR' : start > year + '-01-01' || (end && end < year + '-12-31')
        ? 'PARTIAL_YEAR' : 'FULL_YEAR';
    const refs = source.evidence_source_ids ?? [];
    if (!Array.isArray(refs) || refs.length > 50 || Array.from(refs).some(ref => typeof ref !== 'string' || !authorized.has(ref))) {
      throw new WorkforceError('TAX_RESEARCH_INVALID_EVIDENCE', 400);
    }
    if (eventDate && eventDate < start) gaps.add('AUTHORITY_NOT_YET_EFFECTIVE');
    if (eventDate && end && eventDate > end) gaps.add('AUTHORITY_EXPIRED');
    return { citation, jurisdiction: source.jurisdiction, version: source.version.trim(),
      effective_from: start, effective_through: end, applicability, evidence_source_ids: [...new Set<string>(refs)] };
  });
  const missingVersions = checks.filter(c => c.applicability === 'VERSION_REQUIRED').map(c => c.citation);
  const missingEvidence = checks.filter(c => !c.evidence_source_ids.length).map(c => c.citation);
  if (missingVersions.length) gaps.add('AUTHORITY_VERSION_MISSING');
  if (missingEvidence.length) gaps.add('AUTHORITY_EVIDENCE_REQUIRED');
  const missingAuthority = authorities.length === 0;
  const uncertain = checks.filter(c => c.applicability !== 'FULL_YEAR').length;

  return {
    status: missingAuthority ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: missingAuthority
      ? `Tax research issue "${issue.slice(0, 80)}" has no approved versioned authority attached; routed to CPA/EA.`
      : `CPA/EA verification required for ${authorities.length} submitted citations. ${uncertain} lack full calendar-year coverage for ${year}.`,
    findings: [
      {
        code: missingAuthority ? 'AUTHORITY_CITATION_REQUIRED' : 'RESEARCH_MEMO_READY_FOR_CPA_REVIEW',
        severity: missingAuthority || uncertain > 0 || gaps.size > 0 ? 'HIGH' : 'INFO',
        summary: missingAuthority
          ? 'No primary IRC/Treasury/IRS authority was supplied; TaxGuard never invents tax positions without verified authority.'
          : `Unverified references: ${authorities.join('; ')}.`,
        evidence_source_ids: [...new Set(checks.flatMap(c => c.evidence_source_ids))],
        authority_citations: authorities,
        recommended_human_action: 'CPA/EA must evaluate primary tax authority and record the formal tax position. Acknowledging this memo approves no position.',
      },
    ],
    structured_data: { tax_issue: issue, authority_count: authorities.length, authorities, source_checks: checks, applicability_date: eventDate,
      missing_version_citations: missingVersions, missing_evidence_citations: missingEvidence, review_gaps: [...gaps], tax_year: year, sources_verified: false, position_approved: false },
    authority_citations: authorities,
  };
}

/** A18: Reference-only federal scenarios, with case-fact evidence and a CPA/EA review gate. */
export function runA18FederalTax(
  ctx: Pick<WorkforceAgentContext, 'scope' | 'evidence'>,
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
    rule_set_approved: false, position_approved: false, eligibility_verified: false, deduction_eligibility_verified: false,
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
  const sourceStates = [...new Set<string>(Array.from(raw, normalize))].sort();
  const nonResidentStates = residentState ? sourceStates.filter(s => s !== residentState) : [];
  const states = new Set([residentState, ...sourceStates].filter(Boolean));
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
      // One amount for a whole state, as the case page asks for it. Never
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

  // The checklist says whether amounts were supplied, so a zero in it is not a fact.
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
  // The same facts in the form that the case page checks and shows; amounts not supplied stay empty.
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
  if (!shareholderCount) issues.push('OWNER_COUNT_MISSING');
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
    issues.push(document ? 'VERIFY_ELECTION_EFFECTIVE_DATE' : 'ELECTION_EVIDENCE_MISSING');
    if (document && effective === undefined) issues.push('ELECTION_EFFECTIVE_DATE_REQUIRED');
  }
  if (classification === 'DISREGARDED' && shareholderCount > 1) issues.push('VERIFY_DISREGARDED_OWNERSHIP');
  const family = families.get(classification) ?? null;
  if (classification === 'S_CORP' && compensation === null && (distributions ?? 0) > 0) {
    issues.push('OFFICER_COMPENSATION_MISSING');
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

  // A threshold comparison never decides whether Schedule SE applies. Only 2025 is compared:
  // no CPA has confirmed the rules of another year, so those amounts are kept without a comparison.
  const year = ctx.scope.tax_year;
  const screeningField = year === 2025 ? 'net_se_earnings_cents' as const : null;
  const supported = screeningField !== null;
  const screeningAmount = screeningField ? amounts[screeningField] : null;
  const church = amounts.church_employee_income_cents;
  const missing: Field[] = [...missingIncome];
  const triggers: string[] = [];
  if (screeningField) {
    if (screeningAmount === null) missing.push(screeningField);
    else if (screeningAmount >= 40000) triggers.push('NET_SE_EARNINGS_THRESHOLD');
    if (church === null) missing.push('church_employee_income_cents');
    else if (church >= 10828) triggers.push('CHURCH_EMPLOYEE_THRESHOLD');
  }
  const referenceScreen = triggers.length > 0 ? true :
    !supported || screeningAmount === null || church === null ? null : false;
  const unresolved: string[] = supported ? [...missing] : [...missing, 'SCHEDULE_SE_YEAR_RULES'];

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
  const citations = year === 2025 ? ['2025 Instructions for Schedule SE (Form 1040), Who Must File'] : ['Form 1040 Instructions'];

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
      unresolved_inputs: unresolved, schedule_se_triggers: triggers,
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
  const rawStatus = payload.filing_status;
  if (rawStatus !== undefined && typeof rawStatus !== 'string') {
    throw new WorkforceError('DEDUCTION_INVALID_FILING_STATUS', 400);
  }
  const status = typeof rawStatus === 'string' ? rawStatus.trim().toUpperCase() : '';
  if (status && !/^[A-Z][A-Z0-9_]{0,39}$/.test(status)) {
    throw new WorkforceError('DEDUCTION_INVALID_FILING_STATUS', 400);
  }
  const knownStatus = ['SINGLE', 'MFJ', 'MFS', 'HOH', 'QSS'].includes(status);
  const expenseFields = ['state_local_tax_paid_cents', 'mortgage_interest_cents', 'charitable_contributions_cents'] as const;
  const fields = ['filing_status', 'salt_magi_cents', ...expenseFields] as const;
  type Field = typeof fields[number];
  function amount(key: string, signed = false): number | null {
    const value = payload[key];
    if (value === undefined) return null;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || (!signed && value < 0)) {
      throw new WorkforceError('DEDUCTION_INVALID_AMOUNT', 400);
    }
    return value;
  }
  const paid = amount('state_local_tax_paid_cents');
  const canonicalMagi = amount('salt_magi_cents', true);
  const legacyMagi = amount('modified_agi_cents', true);
  if (canonicalMagi !== null && legacyMagi !== null && canonicalMagi !== legacyMagi) {
    throw new WorkforceError('DEDUCTION_CONFLICTING_MAGI', 400);
  }
  const magi = canonicalMagi ?? legacyMagi;
  const mortgage = amount('mortgage_interest_cents');
  const gifts = amount('charitable_contributions_cents');
  const facts = { filing_status: knownStatus ? status : null, salt_magi_cents: magi,
    state_local_tax_paid_cents: paid, mortgage_interest_cents: mortgage, charitable_contributions_cents: gifts };

  // A selected document is not automatically substantiation of every reported amount.
  // Accept the earlier cloud single-ID form, plus bounded multiple IDs per fact.
  const selected = new Map(ctx.evidence.map(doc => [doc.source_id, doc]));
  const links = new Map<Field, string[]>();
  const raw = payload.deduction_evidence;
  if (raw !== undefined) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null)) {
      throw new WorkforceError('DEDUCTION_INVALID_EVIDENCE', 400);
    }
    for (const [key, value] of Object.entries(raw)) {
      const field = fields.find(f => f === (key === 'modified_agi_cents' ? 'salt_magi_cents' : key));
      const ids = typeof value === 'string' ? [value] : value;
      if (!field || facts[field] === null || links.has(field) || !Array.isArray(ids) || ids.length > 50 ||
          Array.from(ids).some(id => typeof id !== 'string' || !selected.has(id))) {
        throw new WorkforceError('DEDUCTION_INVALID_EVIDENCE', 400);
      }
      links.set(field, [...new Set(ids as string[])].sort());
    }
  }
  const pins = (field: Field) => (links.get(field) ?? []).map(id => {
    const doc = selected.get(id)!;
    return { source_id: doc.source_id, document_record_id: doc.document_record_id,
      document_version: doc.document_version, source_hash: doc.source_hash };
  });
  const factEvidence = fields.filter(field => facts[field] !== null).map(field => ({
    field, evidence_source_ids: links.get(field) ?? [], evidence_pins: pins(field),
  }));
  const withoutEvidence = factEvidence.filter(fact => !fact.evidence_source_ids.length).map(fact => fact.field);
  const cited = [...new Set(factEvidence.flatMap(fact => fact.evidence_source_ids))].sort();

  // Preserve MD57's existing 2024/2025 candidate reference calculation only.
  // No candidate rule set has been approved for a return, and other years
  // remain unresolved rather than adopting an unapproved number.
  const separate = status === 'MFS';
  const floor = separate ? 500000 : 1000000;
  let cap: number | null = null;
  let salt: number | null = null;
  const saltReasons: string[] = [];
  if (paid === null) saltReasons.push('SALT_AMOUNT_MISSING');
  else if (!knownStatus) saltReasons.push('FILING_STATUS_REQUIRED');
  else if (year === 2024) cap = floor;
  else if (year !== 2025) saltReasons.push('SALT_YEAR_RULES_REQUIRED');
  else if (magi === null) {
    if (paid <= floor) salt = paid;
    else saltReasons.push('SALT_MAGI_REQUIRED');
  } else {
    const excess = Math.max(0, magi - (separate ? 25000000 : 50000000));
    const reduction = Math.round(Math.min(excess, 10000000) * 3 / 10);
    cap = Math.round((4000000 - reduction) / (separate ? 2 : 1));
  }
  if (paid !== null && cap !== null) salt = Math.min(paid, cap);
  const excluded = paid !== null && salt !== null ? paid - salt : null;
  if (excluded) saltReasons.push('SALT_CAP_APPLIED');

  const mortgageReasons = mortgage === null ? ['MORTGAGE_AMOUNT_MISSING'] :
    mortgage > 0 ? ['VERIFY_QUALIFYING_DEBT'] : [];
  const giftReasons = gifts === null ? ['CHARITABLE_AMOUNT_MISSING'] :
    gifts > 0 ? ['VERIFY_GIFT_LIMITS_AND_RECEIPTS'] : [];
  const candidateAmounts = [salt, mortgage, gifts];
  const expenseAmounts = [paid, mortgage, gifts];
  const reasons = [saltReasons, mortgageReasons, giftReasons];
  let linked = 0n;
  let unlinked = 0n;
  const candidates = expenseFields.map((field, i) => {
    const reported = expenseAmounts[i];
    const candidate = candidateAmounts[i];
    const sources = links.get(field) ?? [];
    if (candidate !== null) {
      if (sources.length) linked += BigInt(candidate);
      else unlinked += BigInt(candidate);
    }
    return {
      field, paid_cents: reported, candidate_cents: candidate,
      source_id: sources.length === 1 ? sources[0] : null,
      evidence_source_ids: sources, evidence_pins: pins(field),
      excluded_by_cap_cents: field === 'state_local_tax_paid_cents' ? excluded : reported === null ? null : 0,
      review_reasons: [...(reported !== null && !sources.length ? ['MISSING_EVIDENCE'] : []), ...reasons[i],
        ...(candidate === null ? ['CANDIDATE_UNRESOLVED'] : []), 'APPROVED_ELIGIBILITY_RULE_REQUIRED'],
      eligibility_verified: false,
    };
  });
  const combined = linked + unlinked;
  if (![linked, unlinked, combined].every(v => Number.isSafeInteger(Number(v)))) {
    throw new WorkforceError('DEDUCTION_INVALID_AMOUNT', 400);
  }
  const complete = candidateAmounts.every(value => value !== null);
  const total = complete ? Number(combined) : null;
  const missingFacts = fields.filter(field => facts[field] === null &&
    (field !== 'salt_magi_cents' || year === 2025));
  const issues = [...saltReasons, ...mortgageReasons, ...giftReasons];
  if (!knownStatus && !issues.includes('FILING_STATUS_REQUIRED')) issues.push('FILING_STATUS_REQUIRED');
  if (year === 2025 && magi === null && !issues.includes('SALT_MAGI_REQUIRED')) issues.push('SALT_MAGI_NOT_SUPPLIED');
  if (withoutEvidence.some(field => expenseFields.some(expense => expense === field))) issues.push('SUBSTANTIATION_MISSING');
  if (withoutEvidence.length) issues.push('DEDUCTION_FACT_EVIDENCE_REQUIRED');
  issues.push('APPROVED_ELIGIBILITY_RULE_REQUIRED');
  const citations = ['IRC §164(b)(6)', 'IRC §163(h)', 'IRC §170'];
  if (year === 2025) citations.push('2025 Schedule A instructions, line 5e worksheet');
  const summary = total === null ? 'Candidate subtotal unresolved.' : 'Reference-only candidate subtotal before eligibility review ' + total + ' cents.';
  return {
    status: 'REVIEW_REQUIRED',
    summary: summary + ' Review: ' + issues.join(', ') + '. Filing is not authorized.',
    findings: [{
      code: excluded ? 'SALT_CAP_APPLIED' : 'DEDUCTIONS_EVALUATED',
      severity: 'WARNING', summary: issues.join(', '), evidence_source_ids: cited,
      authority_citations: citations,
      recommended_human_action: 'Verify eligible taxes, qualifying debt, gifts, receipts and case-year rules before itemizing.',
    }, {
      code: 'DEDUCTION_RULE_SET_UNAPPROVED', severity: 'HIGH',
      summary: 'Document links and reference calculations cannot approve deduction eligibility or a filing position.',
      evidence_source_ids: [],
      recommended_human_action: 'Independently verify evidence, applicable rules and limitations.',
    }],
    structured_data: {
      tax_year: year, filing_status: status, salt_paid_cents: paid, salt_magi_cents: magi,
      salt_cap_cents: cap, allowable_salt_cents: salt, salt_excluded_cents: excluded,
      mortgage_interest_cents: mortgage, charitable_contributions_cents: gifts,
      total_itemized_cents: total, issues, gaps: issues, candidates, fact_evidence: factEvidence,
      missing_facts: missingFacts, facts_without_evidence: withoutEvidence,
      candidate_amounts_complete: complete, linked_candidate_subtotal_cents: Number(linked),
      unlinked_candidate_subtotal_cents: Number(unlinked), reference_only: true,
      salt_reference_year_supported: year === 2024 || year === 2025,
      facts_verified: false, rule_set_approved: false, position_approved: false,
      eligibility_verified: false, filing_authorized: false, return_use: 'BLOCKED',
    },
    authority_citations: citations,
  };
}

/** A23: Schedule 8812 Part I reference screening before liability limits; never an approved credit. */
export function runA23Credit(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const issues: string[] = [];
  function read(key: string, signed = false): number | null {
    const n = payload[key];
    if (n === undefined) return null;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || (!signed && n < 0))
      throw new WorkforceError('CREDIT_INVALID_INPUT', 400);
    return n;
  }
  const children = read('qualifying_children_under_17');
  const others = read('other_qualifying_dependents');
  // Line 3 includes excluded income. AGI alone cannot substitute for it.
  const canonicalMagi = read('credit_magi_cents', true);
  const legacyMagi = read('modified_agi_cents', true);
  if (canonicalMagi !== null && legacyMagi !== null && canonicalMagi !== legacyMagi)
    throw new WorkforceError('CREDIT_CONFLICTING_MAGI', 400);
  const magi = canonicalMagi ?? legacyMagi;
  const carryover = read('reported_carryover_cents');
  if (children === null) issues.push('QUALIFYING_CHILDREN_UNDER_17_REQUIRED');
  if (others === null) issues.push('OTHER_QUALIFYING_DEPENDENTS_REQUIRED');
  if (magi === null) issues.push('CREDIT_MAGI_CENTS_REQUIRED');
  const rawStatus = payload.filing_status;
  if (rawStatus !== undefined && typeof rawStatus !== 'string')
    throw new WorkforceError('CREDIT_INVALID_INPUT', 400);
  const status = typeof rawStatus === 'string' ? rawStatus.trim().toUpperCase() : '';
  if (status && !/^[A-Z][A-Z0-9_]{0,39}$/.test(status))
    throw new WorkforceError('CREDIT_INVALID_INPUT', 400);
  const threshold = status === 'MFJ' ? 40000000 :
    ['SINGLE', 'MFS', 'HOH', 'QSS'].includes(status) ? 20000000 : null;
  if (threshold === null) issues.push('FILING_STATUS_REQUIRED');
  const year = ctx.scope.tax_year;
  // Only existing MD57 reference parameters. No approved rule set or 2026+ inference.
  const rate = year === 2025 ? 220000 : year === 2024 ? 200000 : null;
  if (rate === null) issues.push('CREDIT_YEAR_RULES_REQUIRED');
  const grossExact = children === null || others === null || rate === null ? null :
    BigInt(children) * BigInt(rate) + BigInt(others) * 50000n;
  if (grossExact !== null && grossExact > BigInt(Number.MAX_SAFE_INTEGER))
    throw new WorkforceError('CREDIT_INVALID_INPUT', 400);
  const gross = grossExact === null ? null : Number(grossExact);
  let reduction: number | null = null;
  if (grossExact !== null && threshold !== null && magi !== null) {
    const excess = BigInt(magi) - BigInt(threshold);
    const rounded = excess > 0n ? ((excess + 99999n) / 100000n) * 5000n : 0n;
    reduction = Number(rounded > grossExact ? grossExact : rounded);
  }
  const candidate = gross === null || reduction === null ? null : gross - reduction;
  if (reduction) issues.push('PHASEOUT_APPLIED');

  const facts = { filing_status: threshold === null ? null : status, credit_magi_cents: magi,
    qualifying_children_under_17: children, other_qualifying_dependents: others, reported_carryover_cents: carryover };
  type Field = keyof typeof facts;
  const fields = Object.keys(facts) as Field[];
  const selected = new Map(ctx.evidence.map(doc => [doc.source_id, doc]));
  const pin = (id: string) => {
    const doc = selected.get(id)!;
    return { source_id: doc.source_id, document_record_id: doc.document_record_id,
      document_version: doc.document_version, source_hash: doc.source_hash };
  };
  const links = new Map<Field, string[]>();
  const raw = payload.credit_evidence;
  if (raw !== undefined) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null))
      throw new WorkforceError('CREDIT_INVALID_EVIDENCE', 400);
    for (const [key, value] of Object.entries(raw)) {
      const field = fields.find(f => f === (key === 'modified_agi_cents' ? 'credit_magi_cents' : key));
      const ids = typeof value === 'string' ? [value] : value;
      if (!field || facts[field] === null || links.has(field) || !Array.isArray(ids) || ids.length > 50 ||
          Array.from(ids).some(id => typeof id !== 'string' || !selected.has(id)))
        throw new WorkforceError('CREDIT_INVALID_EVIDENCE', 400);
      links.set(field, [...new Set(ids as string[])].sort());
    }
  }
  const factEvidence = fields.filter(field => facts[field] !== null).map(field => ({
    field, evidence_source_ids: links.get(field) ?? [], evidence_pins: (links.get(field) ?? []).map(pin),
  }));
  const absentLinks = factEvidence.filter(row => !row.evidence_source_ids.length).map(row => row.field);
  const missingFacts = fields.filter(field => field !== 'reported_carryover_cents' && facts[field] === null);
  // Keep the existing strict creditDetails worksheet issue contract. New findings separately
  // distinguish a selected document from an explicit link (neither proves eligibility).
  if (!ctx.evidence.length) issues.push('SUBSTANTIATION_MISSING');
  const blockers = ['APPROVED_CREDIT_RULE_SET_REQUIRED', 'VERIFY_DEPENDENT_ELIGIBILITY', 'VERIFY_LIABILITY_AND_REFUNDABILITY_LIMITS'];
  if (missingFacts.length) blockers.push('CREDIT_FACTS_REQUIRED');
  if (absentLinks.length) blockers.push('CREDIT_FACT_EVIDENCE_REQUIRED');
  if (carryover !== null && carryover > 0) blockers.push('CARRYOVER_TREATMENT_UNVERIFIED');

  // A user-reported engine artifact is not an independently executed engine. Compare only like-for-like
  // before liability limits, pinning the selected artifact. A child-only figure cannot be compared to a mixed credit.
  const reference = payload.engine_source_id;
  const combined = read('engine_pre_limit_combined_cents');
  const childOnly = read('engine_pre_limit_ctc_cents');
  let engineReference: { source_id: string; evidence_pin: ReturnType<typeof pin>; basis: string; reported_cents: number } | null = null;
  let delta: number | null = null;
  if (reference !== undefined || combined !== null || childOnly !== null) {
    if (typeof reference !== 'string' || !selected.has(reference))
      throw new WorkforceError('CREDIT_INVALID_ENGINE_SOURCE', 400);
    if ((combined === null) === (childOnly === null))
      throw new WorkforceError('CREDIT_INVALID_ENGINE_AMOUNT', 400);
    const reported = combined ?? childOnly!;
    engineReference = { source_id: reference, evidence_pin: pin(reference),
      basis: combined !== null ? 'COMBINED_PRE_LIABILITY' : 'CHILD_ONLY_PRE_LIABILITY', reported_cents: reported };
    if (candidate !== null && (combined !== null || others === 0)) delta = candidate - reported;
  }
  const reconciliation = delta === null ? 'UNRESOLVED' : delta === 0 ? 'MATCH' : 'MISMATCH';
  if (!engineReference) blockers.push('ENGINE_REFERENCE_REQUIRED');
  else if (delta === null) blockers.push('ENGINE_COMPARISON_UNRESOLVED');
  else if (delta !== 0) blockers.push('ENGINE_REFERENCE_MISMATCH');
  const sources = [...new Set([...factEvidence.flatMap(row => row.evidence_source_ids),
    ...(engineReference ? [engineReference.source_id] : [])])].sort();
  const summary = (candidate === null ? 'Dependent credit unresolved.' :
    'Reference-only combined child and other dependent credit before liability limits · ' + candidate + ' cents.') +
    ' Review: ' + [...issues, ...blockers].join(', ') + '. Filing is not authorized.';
  const citations = rate === null ? ['IRC §24'] : ['IRC §24', year + ' Schedule 8812 Part I lines 3–12'];
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{
      code: 'TAX_CREDITS_SCREENED', severity: 'WARNING', summary,
      evidence_source_ids: sources, authority_citations: citations,
      recommended_human_action: 'Verify dependent eligibility, SSNs, modified AGI, Form 8867 and liability limits. Review refundable credits separately.',
    }, {
      code: 'CREDIT_RULE_SET_UNAPPROVED', severity: 'HIGH',
      summary: 'Reference and document links cannot establish credit eligibility, approved carryovers or a filing position.',
      evidence_source_ids: [],
      recommended_human_action: 'Independently verify eligible dependents, applicable rules, any reported carryover and liability limits.',
    }, ...(engineReference ? [{
      code: delta === null ? 'CREDIT_ENGINE_COMPARISON_UNRESOLVED' : delta === 0 ? 'CREDIT_ENGINE_REFERENCE_MATCH' : 'CREDIT_ENGINE_REFERENCE_MISMATCH',
      severity: delta === 0 ? 'INFO' as const : 'WARNING' as const,
      summary: delta === null ? 'Reported engine figure cannot be compared on the same basis.' :
        'Reference minus reported engine figure: ' + delta + ' cents. Match does not verify the engine or source facts.',
      evidence_source_ids: [engineReference.source_id],
      recommended_human_action: 'Inspect the selected calculation artifact and reconcile its inputs, rules and scope.',
    }] : [])],
    structured_data: {
      tax_year: year, filing_status: status, qualifying_children: children, other_qualifying_dependents: others,
      credit_magi_cents: magi, phaseout_start_cents: rate === null ? null : threshold,
      gross_credit_cents: gross, phaseout_reduction_cents: reduction, combined_candidate_cents: candidate,
      advisory_ctc_cents: others === 0 ? candidate : null, issues,
      form_8867_due_diligence_required: children !== 0 || others !== 0,
      fact_evidence: factEvidence, missing_facts: missingFacts, facts_without_evidence: absentLinks,
      reported_carryover_cents: carryover, carryover_applied_cents: 0, carryover_treatment_verified: false,
      reference_calculation: { algorithm: 'A23_SCHEDULE_8812_PART_I_REFERENCE_V1', tax_year: year,
        child_rate_cents: rate, other_dependent_rate_cents: rate === null ? null : 50000,
        phaseout_increment_cents: 100000, phaseout_reduction_per_increment_cents: 5000, before_liability_limits: true },
      engine_reference: engineReference, screening_minus_engine_cents: delta, reconciliation,
      review_blockers: blockers, reference_only: true, engine_execution_verified: false,
      facts_verified: false, rule_set_approved: false, position_approved: false,
      eligibility_verified: false, filing_authorized: false, return_use: 'BLOCKED',
    },
    authority_citations: citations,
  };
}

/** A24: narrow first-year depreciation reference comparison; never an election or filing authorization. */
export function runA24Depreciation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const basis = payload.cost_basis_cents;
  const years = payload.recovery_period_years;
  const invalid = () => new WorkforceError('DEPRECIATION_INVALID_ASSET_PARAMS', 400);
  if (typeof basis !== 'number' || !Number.isSafeInteger(basis) || basis < 0 ||
      typeof years !== 'number' || !Number.isInteger(years) || years < 1 || years > 40) throw invalid();

  const canonicalDate = payload.placed_in_service;
  const legacyDate = payload.placed_in_service_date;
  for (const value of [canonicalDate, legacyDate]) {
    if (value !== undefined && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) throw invalid();
  }
  if (canonicalDate !== undefined && legacyDate !== undefined && canonicalDate !== legacyDate)
    throw new WorkforceError('DEPRECIATION_CONFLICTING_SERVICE_DATE', 400);
  const date = canonicalDate ?? legacyDate;
  const rawConvention = payload.convention;
  if (rawConvention !== undefined && rawConvention !== 'HY' && rawConvention !== 'MQ' && rawConvention !== 'MM') throw invalid();
  const canonicalHalfYear = payload.half_year_convention;
  if (canonicalHalfYear !== undefined && typeof canonicalHalfYear !== 'boolean') throw invalid();
  if (rawConvention !== undefined && canonicalHalfYear !== undefined && canonicalHalfYear !== (rawConvention === 'HY'))
    throw new WorkforceError('DEPRECIATION_CONFLICTING_CONVENTION', 400);
  const halfYear = canonicalHalfYear ?? (rawConvention === undefined ? undefined : rawConvention === 'HY');

  const issues: string[] = [];
  if (!date) issues.push('SERVICE_DATE_REQUIRED');
  else if (String(date).slice(0, 4) !== String(ctx.scope.tax_year)) issues.push('NOT_FIRST_YEAR');
  if (years !== 5 || ctx.scope.tax_year !== 2025) issues.push('OTHER_RULES_REQUIRED');
  if (!ctx.evidence.length) issues.push('ASSET_EVIDENCE_REQUIRED');
  const assumptions = {
    full_calendar_year: payload.full_calendar_year, half_year_convention: halfYear,
    gds_200_eligible: payload.gds_200_eligible, held_at_year_end: payload.held_at_year_end,
  };
  for (const [key, value] of Object.entries(assumptions)) {
    if (value !== undefined && typeof value !== 'boolean') throw invalid();
    if (value !== true) issues.push('CHECK_' + key.toUpperCase());
  }
  // Separately supplied basis after business-use allocation/elections; never infer 100% business use.
  const adjusted = payload.depreciable_basis_cents;
  if (adjusted === undefined) issues.push('ADJUSTED_BASIS_REQUIRED');
  else if (typeof adjusted !== 'number' || !Number.isSafeInteger(adjusted) || adjusted < 0 || adjusted > basis) throw invalid();
  const use = payload.business_use_bps;
  if (use !== undefined && (typeof use !== 'number' || !Number.isSafeInteger(use) || use < 0 || use > 10000)) throw invalid();
  const allocated = typeof use === 'number' ? Number((BigInt(basis) * BigInt(use) + 5000n) / 10000n) : null;
  if (allocated !== null && typeof adjusted === 'number' && adjusted > allocated)
    throw new WorkforceError('DEPRECIATION_ADJUSTED_BASIS_EXCEEDS_BUSINESS_USE', 400);

  const facts = { cost_basis_cents: basis, recovery_period_years: years, placed_in_service: date,
    depreciable_basis_cents: adjusted, ...assumptions, business_use_bps: use };
  type Field = keyof typeof facts;
  const fields = Object.keys(facts) as Field[];
  const required = fields.filter(field => field !== 'business_use_bps');
  const selected = new Map(ctx.evidence.map(doc => [doc.source_id, doc]));
  const pin = (id: string) => {
    const doc = selected.get(id)!;
    return { source_id: doc.source_id, document_record_id: doc.document_record_id,
      document_version: doc.document_version, source_hash: doc.source_hash };
  };
  const links = new Map<Field, string[]>();
  const raw = payload.asset_evidence;
  if (raw !== undefined) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null))
      throw new WorkforceError('DEPRECIATION_INVALID_EVIDENCE', 400);
    for (const [key, value] of Object.entries(raw)) {
      const canonical = key === 'placed_in_service_date' ? 'placed_in_service' : key === 'convention' ? 'half_year_convention' : key;
      const field = fields.find(f => f === canonical);
      const ids = typeof value === 'string' ? [value] : value;
      if (!field || facts[field] === undefined || links.has(field) || !Array.isArray(ids) || ids.length > 50 ||
          Array.from(ids).some(id => typeof id !== 'string' || !selected.has(id)))
        throw new WorkforceError('DEPRECIATION_INVALID_EVIDENCE', 400);
      links.set(field, [...new Set(ids as string[])].sort());
    }
  }
  const legacySource = payload.asset_source_id;
  if (legacySource !== undefined) {
    if (typeof legacySource !== 'string' || !selected.has(legacySource))
      throw new WorkforceError('DEPRECIATION_INVALID_EVIDENCE', 400);
    // The legacy asset document can support cost basis only, not every election/assumption.
    if (links.has('cost_basis_cents') && !links.get('cost_basis_cents')!.includes(legacySource))
      throw new WorkforceError('DEPRECIATION_INVALID_EVIDENCE', 400);
    if (!links.has('cost_basis_cents')) links.set('cost_basis_cents', [legacySource]);
  }
  const factEvidence = fields.filter(field => facts[field] !== undefined).map(field => ({
    field, evidence_source_ids: links.get(field) ?? [], evidence_pins: (links.get(field) ?? []).map(pin),
  }));
  const absentLinks = factEvidence.filter(row => !row.evidence_source_ids.length).map(row => row.field);
  const missingFacts = required.filter(field => facts[field] === undefined);
  const rounded = (n: number, divisor: number) =>
    Number((2n * BigInt(n) + BigInt(divisor)) / (2n * BigInt(divisor)));
  const annual = rounded(basis, years);
  const options = !issues.length && typeof adjusted === 'number' ? {
    straight_line_cents: rounded(adjusted, 2 * years),
    declining_balance_200_cents: rounded(adjusted, years),
    calculation_reference: 'IRS Pub. 946 (2025), chapter 4, Example 1, first year',
  } : null;
  // Optional reported engine numbers, not independently executed or verified. Both treatments
  // must be reported together for the same first-year adjusted-basis reference comparison.
  const engineSource = payload.engine_source_id;
  const straight = payload.engine_first_year_straight_line_cents;
  const declining = payload.engine_first_year_declining_balance_200_cents;
  let engineReference: { source_id: string; evidence_pin: ReturnType<typeof pin>; basis: string;
    straight_line_cents: number; declining_balance_200_cents: number } | null = null;
  if (engineSource !== undefined || straight !== undefined || declining !== undefined) {
    if (typeof engineSource !== 'string' || !selected.has(engineSource))
      throw new WorkforceError('DEPRECIATION_INVALID_ENGINE_SOURCE', 400);
    if (typeof straight !== 'number' || !Number.isSafeInteger(straight) || straight < 0 ||
        typeof declining !== 'number' || !Number.isSafeInteger(declining) || declining < 0)
      throw new WorkforceError('DEPRECIATION_INVALID_ENGINE_AMOUNT', 400);
    engineReference = { source_id: engineSource, evidence_pin: pin(engineSource), basis: 'FIRST_YEAR_HY_ADJUSTED_BASIS',
      straight_line_cents: straight, declining_balance_200_cents: declining };
  }
  const deltas = options && engineReference ? {
    straight_line_cents: options.straight_line_cents - engineReference.straight_line_cents,
    declining_balance_200_cents: options.declining_balance_200_cents - engineReference.declining_balance_200_cents,
  } : null;
  const reconciliation = !engineReference ? 'NOT_PROVIDED' : !deltas ? 'UNRESOLVED' :
    deltas.straight_line_cents === 0 && deltas.declining_balance_200_cents === 0 ? 'MATCH' : 'MISMATCH';
  const blockers = [...(missingFacts.length ? ['ASSET_FACTS_REQUIRED'] : []),
    ...(absentLinks.length ? ['ASSET_FACT_EVIDENCE_REQUIRED'] : []),
    ...(reconciliation === 'MISMATCH' ? ['ENGINE_REFERENCE_MISMATCH'] : []),
    ...(reconciliation === 'UNRESOLVED' ? ['ENGINE_REFERENCE_UNRESOLVED'] : [])];
  const sources = [...new Set([...factEvidence.flatMap(row => row.evidence_source_ids),
    ...(engineReference ? [engineReference.source_id] : [])])].sort();
  const summary = 'Full-year straight-line baseline ' + annual + ' cents. ' + (options
    ? 'Reference-only first-year half-year estimates in cents · straight line ' + options.straight_line_cents +
      ' · 200% declining balance ' + options.declining_balance_200_cents
    : 'First-year comparison withheld · ' + issues.join(', ')) +
    (blockers.length ? '. Comparison approval unavailable: ' + blockers.join(', ') : '') +
    '. An independent comparison review cannot approve eligibility, tax rules, elections or filing.';
  const citations = ['IRC §168', 'IRC §179', 'IRS Pub. 946'];
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{
      code: 'DEPRECIATION_SCHEDULE_PROPOSED', severity: options && !blockers.length ? 'INFO' : 'WARNING', summary,
      evidence_source_ids: sources, authority_citations: citations,
      recommended_human_action: 'Verify asset class, business use, convention, bonus and §179 adjustments and Form 4562 elections.',
    }, {
      code: 'DEPRECIATION_RULE_SET_UNAPPROVED', severity: 'HIGH',
      summary: 'Document links and arithmetic review do not establish approved eligibility, elections or a filing position.',
      evidence_source_ids: [],
      recommended_human_action: 'Obtain approved year-specific rules and independently verify every asset/election fact.',
    }],
    structured_data: {
      tax_year: ctx.scope.tax_year, cost_basis_cents: basis, recovery_period_years: years,
      annual_straight_line_cents: annual, placed_in_service: typeof date === 'string' ? date : null,
      depreciable_basis_cents: typeof adjusted === 'number' ? adjusted : null, first_year_options: options, issues,
      full_calendar_year: assumptions.full_calendar_year === true,
      half_year_convention: assumptions.half_year_convention === true,
      gds_200_eligible: assumptions.gds_200_eligible === true,
      held_at_year_end: assumptions.held_at_year_end === true,
      fact_evidence: factEvidence, missing_facts: missingFacts, facts_without_evidence: absentLinks,
      business_use_bps: typeof use === 'number' ? use : null, business_basis_cents: allocated,
      reference_calculation: { algorithm: 'A24_FIRST_YEAR_HY_REFERENCE_V1', tax_year: ctx.scope.tax_year,
        adjusted_basis_cents: typeof adjusted === 'number' ? adjusted : null, straight_line_divisor: options ? 10 : null,
        declining_balance_200_divisor: options ? 5 : null },
      engine_reference: engineReference, screening_minus_engine_cents: deltas, reconciliation,
      comparison_review_blockers: blockers, reference_only: true, engine_execution_verified: false,
      facts_verified: false, rule_set_approved: false, position_approved: false, election_applied: false,
      eligibility_verified: false, election_authorized: false, filing_authorized: false, return_use: 'BLOCKED',
    },
    authority_citations: citations,
  };
}

/** A25: compare reported payroll records in integer cents, never authorize payment or filing. */
export function runA25PayrollTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  function amount(value: unknown): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
      throw new WorkforceError('PAYROLL_INVALID_WAGE_TOTALS', 400);
    return value;
  }
  const exact = (n: bigint) => {
    if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER)) throw new WorkforceError('PAYROLL_INVALID_WAGE_TOTALS', 400);
    return Number(n);
  };
  const wages = amount(payload.form_941_total_wages_cents);
  const w3 = amount(payload.form_w3_total_wages_cents);
  const withheld = payload.form_941_withheld_cents === undefined ? null : amount(payload.form_941_withheld_cents);
  const canonicalW3 = payload.form_w3_withheld_cents === undefined ? null : amount(payload.form_w3_withheld_cents);
  const legacyW3 = payload.form_w3_federal_withholding_cents === undefined ? null : amount(payload.form_w3_federal_withholding_cents);
  if (canonicalW3 !== null && legacyW3 !== null && canonicalW3 !== legacyW3)
    throw new WorkforceError('PAYROLL_CONFLICTING_WITHHOLDING', 400);
  const w3Withheld = canonicalW3 ?? legacyW3;
  const variance = wages - w3;
  const withholdingVariance = withheld === null || w3Withheld === null ? null : withheld - w3Withheld;
  const selected = new Map(ctx.evidence.map(e => [e.source_id, e]));
  const pin = (id: string) => {
    const doc = selected.get(id)!;
    return { source_id: doc.source_id, document_record_id: doc.document_record_id,
      document_version: doc.document_version, source_hash: doc.source_hash };
  };
  const source = (id: unknown): string => {
    if (typeof id !== 'string' || !selected.has(id)) throw new WorkforceError('PAYROLL_SOURCE_NOT_SELECTED', 403);
    return id;
  };
  const issues: string[] = [];
  if (variance) issues.push('ANNUAL_WAGE_VARIANCE');
  if (withholdingVariance === null) issues.push('WITHHOLDING_INCOMPLETE');
  else if (withholdingVariance) issues.push('ANNUAL_WITHHOLDING_VARIANCE');
  if (!selected.size) issues.push('SUPPORT_MISSING');

  // Explicit annual fact links, not every document selected for the advisory.
  const facts = { form_941_total_wages_cents: wages, form_w3_total_wages_cents: w3,
    form_941_withheld_cents: withheld, form_w3_withheld_cents: w3Withheld };
  type Field = keyof typeof facts;
  const fields = Object.keys(facts) as Field[];
  const links = new Map<Field, string[]>();
  const raw = payload.annual_payroll_evidence;
  if (raw !== undefined) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) ||
        (Object.getPrototypeOf(raw) !== Object.prototype && Object.getPrototypeOf(raw) !== null))
      throw new WorkforceError('PAYROLL_INVALID_EVIDENCE', 400);
    for (const [key, value] of Object.entries(raw)) {
      const field = fields.find(f => f === (key === 'form_w3_federal_withholding_cents' ? 'form_w3_withheld_cents' : key));
      const ids = typeof value === 'string' ? [value] : value;
      if (!field || facts[field] === null || links.has(field) || !Array.isArray(ids) || ids.length > 50 ||
          Array.from(ids).some(id => typeof id !== 'string'))
        throw new WorkforceError('PAYROLL_INVALID_EVIDENCE', 400);
      links.set(field, [...new Set(Array.from(ids).map(source))].sort());
    }
  }
  const annualEvidence = fields.filter(field => facts[field] !== null).map(field => ({
    field, evidence_source_ids: links.get(field) ?? [], evidence_pins: (links.get(field) ?? []).map(pin),
  }));
  const unlinked = annualEvidence.filter(row => !row.evidence_source_ids.length).map(row => row.field);
  const missingAnnual = fields.filter(field => facts[field] === null);
  const w3Sources = new Set([...(links.get('form_w3_total_wages_cents') ?? []),
    ...(links.get('form_w3_withheld_cents') ?? [])]);
  const annualSourcesOverlap = [...(links.get('form_941_total_wages_cents') ?? []),
    ...(links.get('form_941_withheld_cents') ?? [])].some(id => w3Sources.has(id));

  // Preserve the MD57 row fields for its existing worksheet. Legacy row aliases are
  // accepted only as a separate input shape; mixing two lists is ambiguous.
  if (payload.quarters !== undefined && payload.quarterly_payroll !== undefined)
    throw new WorkforceError('PAYROLL_CONFLICTING_QUARTERS', 400);
  const legacy = payload.quarterly_payroll !== undefined;
  const input = (legacy ? payload.quarterly_payroll : payload.quarters);
  const rows = input === undefined ? [] : input;
  if (!Array.isArray(rows) || rows.length > 4) throw new WorkforceError('PAYROLL_INVALID_QUARTERS', 400);
  const seen = new Set<number>();
  let sumWages = 0n, sumWithheld = 0n, registerWages = 0n, registerWithheld = 0n;
  let grossWageVariance = 0n, grossWithholdingVariance = 0n;
  const quarters = Array.from(rows).map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) ||
        (Object.getPrototypeOf(row) !== Object.prototype && Object.getPrototypeOf(row) !== null) ||
        row.tax_year !== ctx.scope.tax_year || ![1, 2, 3, 4].includes(row.quarter) || seen.has(row.quarter))
      throw new WorkforceError('PAYROLL_INVALID_QUARTERS', 400);
    const alternateFields = legacy
      ? ['source_id', 'register_source_id', 'wages_cents', 'withheld_cents', 'register_wages_cents', 'register_withheld_cents']
      : ['form_941_source_id', 'form_941_wages_cents', 'form_941_federal_withholding_cents', 'payroll_wages_cents', 'payroll_federal_withholding_cents'];
    if (alternateFields.some(field => row[field] !== undefined))
      throw new WorkforceError('PAYROLL_CONFLICTING_QUARTERS', 400);
    const formSource = source(legacy ? row.form_941_source_id : row.source_id);
    // The canonical optional register_source_id and legacy payroll_source_id cannot disagree.
    if (!legacy && row.register_source_id !== undefined && row.payroll_source_id !== undefined &&
        row.register_source_id !== row.payroll_source_id) throw new WorkforceError('PAYROLL_INVALID_QUARTERS', 400);
    const registerRef = legacy ? row.payroll_source_id :
      row.register_source_id === undefined ? row.payroll_source_id : row.register_source_id;
    const registerSource = registerRef === undefined ? null : source(registerRef);
    const quarter = Number(row.quarter);
    seen.add(quarter);
    const reported = amount(legacy ? row.form_941_wages_cents : row.wages_cents);
    const tax = amount(legacy ? row.form_941_federal_withholding_cents : row.withheld_cents);
    const register = amount(legacy ? row.payroll_wages_cents : row.register_wages_cents);
    const registerTax = amount(legacy ? row.payroll_federal_withholding_cents : row.register_withheld_cents);
    const wageDiff = reported - register;
    const taxDiff = tax - registerTax;
    sumWages += BigInt(reported); sumWithheld += BigInt(tax);
    registerWages += BigInt(register); registerWithheld += BigInt(registerTax);
    grossWageVariance += BigInt(Math.abs(wageDiff)); grossWithholdingVariance += BigInt(Math.abs(taxDiff));
    return { quarter, source_id: formSource, wages_cents: reported, withheld_cents: tax,
      register_wages_cents: register, register_withheld_cents: registerTax,
      wage_variance_cents: wageDiff, withholding_variance_cents: taxDiff,
      form_941_evidence_pin: pin(formSource), register_source_id: registerSource,
      register_evidence_pin: registerSource === null ? null : pin(registerSource),
      separate_reported_sources: registerSource !== null && registerSource !== formSource };
  }).sort((a, b) => a.quarter - b.quarter);
  const observedWages = exact(sumWages), observedWithheld = exact(sumWithheld);
  const observedRegisterWages = exact(registerWages), observedRegisterWithheld = exact(registerWithheld);
  const grossWages = exact(grossWageVariance), grossWithheld = exact(grossWithholdingVariance);
  const netWages = observedWages - observedRegisterWages;
  const netWithheld = observedWithheld - observedRegisterWithheld;
  const offsets = grossWages > Math.abs(netWages) || grossWithheld > Math.abs(netWithheld);
  const missing = [1, 2, 3, 4].filter(q => !seen.has(q));
  if (missing.length) issues.push('QUARTER_COVERAGE_INCOMPLETE');
  else {
    if (observedWages !== wages) issues.push('QUARTER_WAGES_DISAGREE_WITH_TOTAL');
    if (withheld !== null && observedWithheld !== withheld) issues.push('QUARTER_WITHHOLDING_DISAGREES_WITH_TOTAL');
  }
  const affected = quarters.filter(q => q.wage_variance_cents || q.withholding_variance_cents);
  const unsupported = quarters.filter(q => !q.separate_reported_sources).map(q => q.quarter);
  const rollup = {
    form_941_wages_cents: missing.length ? null : observedWages - wages,
    form_941_withholding_cents: missing.length || withheld === null ? null : observedWithheld - withheld,
    register_minus_w3_wages_cents: missing.length ? null : observedRegisterWages - w3,
    register_minus_w3_withholding_cents: missing.length || w3Withheld === null ? null : observedRegisterWithheld - w3Withheld,
  };
  const reviewBlockers = [
    ...(missingAnnual.length ? ['ANNUAL_PAYROLL_FACTS_REQUIRED'] : []),
    ...(unlinked.length ? ['ANNUAL_PAYROLL_FACT_EVIDENCE_REQUIRED'] : []),
    ...(annualSourcesOverlap ? ['SEPARATE_ANNUAL_FORM_SOURCES_REQUIRED'] : []),
    ...(unsupported.length ? ['SEPARATE_QUARTER_REGISTER_SOURCES_REQUIRED'] : []),
  ];
  const discrepancy = Boolean(variance || withholdingVariance || affected.length ||
    issues.some(i => i.includes('DISAGREE')) || Object.values(rollup).some(value => value !== null && value !== 0));
  const periods = (ids: number[]) => ids.map(q => 'Q' + q).join(', ');
  const sourceIds = [...new Set([...annualEvidence.flatMap(row => row.evidence_source_ids),
    ...quarters.flatMap(row => [row.source_id, ...(row.register_source_id ? [row.register_source_id] : [])])])].sort();
  const summary = 'Annual 941 less W-3 in cents · wages ' + variance + ' · federal withholding ' +
    (withholdingVariance ?? 'unresolved') +
    (affected.length ? '. Register differences · ' + affected.map(q =>
      'Q' + q.quarter + ' wages ' + q.wage_variance_cents + ', withholding ' + q.withholding_variance_cents).join(' / ') : '') +
    (missing.length ? '. Missing ' + periods(missing) : '') +
    (offsets ? '. Offsetting quarter variances require separate review.' : '') +
    (issues.length || reviewBlockers.length ? '. Review ' + [...issues, ...reviewBlockers].join(', ') : '') +
    '. Reported amounts only; verify common wage basis, source records and approved rules. Payment and filing are not authorized.';
  const citations = ['Form 941 Instructions', 'Form W-2/W-3 General Instructions'];
  const incomplete = issues.length > 0 || reviewBlockers.length > 0;
  return {
    status: discrepancy || incomplete ? 'REVIEW_REQUIRED' : 'ADVISORY', summary,
    findings: [{
      code: variance || withholdingVariance ? 'PAYROLL_941_W3_VARIANCE' :
        discrepancy ? 'PAYROLL_QUARTER_VARIANCE' : incomplete ? 'PAYROLL_INCOMPLETE' : 'PAYROLL_RECONCILED_ADVISORY',
      severity: discrepancy ? 'HIGH' : incomplete ? 'WARNING' : 'INFO', summary,
      evidence_source_ids: sourceIds, authority_citations: citations,
      recommended_human_action: 'Verify payroll records, comparable wage basis, coverage and adjustments before filing.',
    }],
    structured_data: { tax_year: ctx.scope.tax_year, form_941_wages_cents: wages, form_w3_wages_cents: w3,
      variance_cents: variance, form_941_withheld_cents: withheld, form_w3_withheld_cents: w3Withheld,
      withholding_variance_cents: withholdingVariance, quarters, missing_quarters: missing,
      affected_quarters: affected.map(q => q.quarter), issues,
      annual_fact_evidence: annualEvidence, missing_annual_facts: missingAnnual, annual_facts_without_evidence: unlinked,
      annual_sources_overlap: annualSourcesOverlap, unsupported_quarters: unsupported,
      observed_quarter_totals: { wages_cents: observedWages, withheld_cents: observedWithheld,
        register_wages_cents: observedRegisterWages, register_withheld_cents: observedRegisterWithheld },
      annual_rollup_variances: rollup, observed_net_wage_variance_cents: netWages,
      observed_net_withholding_variance_cents: netWithheld, observed_absolute_wage_variance_cents: grossWages,
      observed_absolute_withholding_variance_cents: grossWithheld, offsetting_quarter_variances: offsets,
      review_blockers: reviewBlockers, comparison_basis_verified: false, facts_verified: false,
      reconciliation_verified: false, rule_set_approved: false, filing_authorized: false,
      payment_authorized: false, return_use: 'BLOCKED' },
    authority_citations: citations,
  };
}

/** A26: Estimated Tax Agent — projects IRC §6654 safe-harbor quarterly estimated tax installments. */
export function runA26EstimatedTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const year = ctx.scope.tax_year;
  let result: ReturnType<typeof estimateTax>;
  try { result = estimateTax(payload, year); }
  catch { throw new WorkforceError('ESTIMATE_INVALID_AMOUNT', 400); }
  const { inputs, gaps, proposal } = result;
  const sources = ctx.evidence.map(e => e.source_id);
  if (!sources.length) gaps.push('supporting_evidence');
  const rows = proposal?.installments ?? [];
  const summary = (proposal ? 'Estimated payments remaining in cents · ' +
    rows.map(r => 'P' + r.period + ' ' + r.remaining_cents).join(', ') : 'Schedule withheld.') +
    (gaps.length ? ' Review ' + gaps.join(', ') : '');
  const citations = ['IRC §6654(d)', '2025 Form 1040-ES, General Rule'];
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{ code: gaps.length ? 'ESTIMATE_REVIEW_GAPS' : 'ESTIMATED_TAX_VOUCHERS_PROPOSED',
      severity: gaps.length ? 'WARNING' : 'INFO', summary, evidence_source_ids: sources,
      authority_citations: citations,
      recommended_human_action: 'Verify credits, prior return and payment dates. Payments applied oldest first for planning only. No penalty determination.',
    }],
    structured_data: { ...inputs, tax_year: year, gaps, prior_percent: proposal?.prior_percent ?? null,
      safe_harbor_target_cents: proposal?.safe_harbor_target_cents ?? null,
      remaining_due_cents: proposal?.remaining_due_cents ?? null, unapplied_cents: proposal?.unapplied_cents ?? null,
      quarterly_installment_cents: rows.length && rows.every(r => r.remaining_cents === rows[0].remaining_cents)
        ? rows[0].remaining_cents : null,
      installments: rows, payment_authorized: false, filing_authorized: false },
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
  const formId = assemblyFormId;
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
    forms.set(id, { dependencies: [...new Set(Array.from(deps, formId))], source: source ?? null });
  }

  const required = payload.required_forms;
  if (required !== undefined && (!Array.isArray(required) || !required.length || required.length > 100))
    throw new WorkforceError('RETURN_INVALID_REQUIRED_FORMS', 400);
  const requiredIds = new Set<string>(Array.isArray(required) ? Array.from(required, formId) : []);
  const reported = { facts: confirmed('verified_facts_complete'), calculation: confirmed('approved_calculation_run'),
    mapping: confirmed('form_mapping_complete'), exceptions: count };
  const assembly = checkReturnAssemblyEvidence(ctx, payload.assembly_evidence, forms, requiredIds, reported);
  const blockers = new Map<string, string[]>();
  const visiting = new Set<string>();
  const resolved = new Map<string, boolean>();
  const missing = new Set<string>();
  const checklist: Json[] = [];
  const linkedChains = new Map<string, boolean>();
  const mappingLinks = new Map(assembly.mappings.map(row => [row.form_id, row.linked]));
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
    const evidenceChain = mappingLinks.get(id) === true && form.dependencies.every(dep => linkedChains.get(dep) === true);
    linkedChains.set(id, evidenceChain);
    checklist.push({ form_id: id, depends_on: form.dependencies, blocked_by: blocked, root_blockers: [...roots],
      mapping_source_id: form.source, mapping_chain_complete: mapped, mapping_evidence_chain_complete: evidenceChain });
    return mapped;
  }
  for (const id of forms.keys()) visit(id);
  const omitted = [...requiredIds].filter(id => !forms.has(id));
  for (const id of omitted) missing.add(id);
  for (const id of assembly.case_approval?.required_forms ?? []) if (!forms.has(id)) missing.add(id);
  const checks = {
    required_forms_selected: requiredIds.size > 0 && omitted.length === 0 &&
      (assembly.case_approval?.required_forms ?? []).every(id => forms.has(id)),
    verified_facts_complete: reported.facts,
    approved_calculation_run: reported.calculation,
    form_mapping_complete: reported.mapping,
    open_blocking_exceptions: count === 0,
    case_available: !!ctx.caseRecord && ['ACTIVE', 'IN_REVIEW', 'READY'].includes(ctx.caseRecord.status),
    selected_forms: forms.size > 0,
    mapping_dependencies: forms.size > 0 && [...resolved.values()].every(Boolean),
    reported_evidence_links_complete: assembly.links_complete && [...linkedChains.values()].every(Boolean),
  };
  const unmet = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  const summary = unmet.length ? `Assembly blocked by ${unmet.join(', ')}.`
    : 'Reported assembly evidence agrees; draft checklist for independent preparer review only. Authoritative approvals remain unverified.';
  return {
    status: unmet.length ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: unmet.length ? 'RETURN_ASSEMBLY_PREREQUISITES_UNMET' : 'RETURN_ASSEMBLY_REPORTED_LINKS_MATCH',
      severity: unmet.length ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: [...new Set([...forms.values()].flatMap(f => f.source ? [f.source] : []).concat(assembly.evidence_pins.map(p => p.source_id)))],
      recommended_human_action: 'Verify the approved calculation and facts against the case, then review dependencies in checklist order.',
    }],
    structured_data: { checks, unmet_prerequisites: unmet, checklist, missing_forms: [...missing],
      required_forms_checked: required !== undefined, omitted_required_forms: omitted,
      unmapped_forms: [...forms].filter(([, form]) => !form.source).map(([id]) => id),
      assembly_evidence: assembly, assembly_readiness: unmet.length ? 'BLOCKED' : 'REPORTED_LINKS_MATCH',
      authoritative_approvals_verified: false, return_use: 'BLOCKED', return_written: false, filing_authorized: false },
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
    mapped.push({ fact_key: key, form_line: 'Line ' + line, value, previous_value: (previous as number | undefined) ?? null,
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
    // A memo collects references. No verified source of tax law is connected, so nobody can approve a position with it.
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'tax_issue', 'authority_citations', 'authority_versions', 'applicability_date'], authorized_tools: ['tax_authority.search'],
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
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'filing_status', 'state_local_tax_paid_cents', 'salt_magi_cents', 'mortgage_interest_cents', 'charitable_contributions_cents', 'modified_agi_cents', 'deduction_evidence'],
    authorized_tools: ['tax_authority.search'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_PREPARER', risk_level: 'MATERIAL',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA22Deduction',
    handler: runA22Deduction,
  },
  {
    agent_id: 'A23', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Credit Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'qualifying_children_under_17', 'other_qualifying_dependents', 'credit_magi_cents', 'filing_status',
      'modified_agi_cents', 'reported_carryover_cents', 'credit_evidence', 'engine_source_id',
      'engine_pre_limit_combined_cents', 'engine_pre_limit_ctc_cents'],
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
    authorized_inputs: ['scope', 'cost_basis_cents', 'recovery_period_years', 'placed_in_service',
      'depreciable_basis_cents', 'full_calendar_year', 'half_year_convention', 'gds_200_eligible', 'held_at_year_end',
      'placed_in_service_date', 'convention', 'business_use_bps', 'asset_source_id', 'asset_evidence',
      'engine_source_id', 'engine_first_year_straight_line_cents', 'engine_first_year_declining_balance_200_cents'],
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
    authorized_inputs: ['scope', 'form_941_total_wages_cents', 'form_w3_total_wages_cents',
      'form_941_withheld_cents', 'form_w3_withheld_cents', 'quarters',
      'form_w3_federal_withholding_cents', 'quarterly_payroll', 'annual_payroll_evidence'],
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
    authorized_inputs: ['scope', 'prior_year_tax_cents', 'prior_year_agi_cents', 'projected_current_tax_cents', 'expected_withholding_cents',
      'estimated_payments_cents', 'filing_status', 'regular_individual_rules', 'full_prior_return'],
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
      'snapshot_source_id', 'engine_version', 'rule_set_id', 'tax_components_cents', 'payment_components_cents', 'comparison_output'],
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
    authorized_inputs: ['scope', 'verified_facts_complete', 'approved_calculation_run', 'form_mapping_complete', 'open_blocking_exceptions', 'selected_forms', 'required_forms', 'assembly_evidence'],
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
    authorized_inputs: ['scope', 'form_id', 'fact_values', 'previous_values', 'fact_source_ids', 'fact_source_versions'],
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
      'snapshot_source_id', 'w2_workpapers', 'reported_w2_withholding_cents', 'w2_wages_cents'],
    authorized_tools: ['workflow.read'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA31ReturnDiagnostics',
    handler: runA31ReturnDiagnostics,
  },
]);
