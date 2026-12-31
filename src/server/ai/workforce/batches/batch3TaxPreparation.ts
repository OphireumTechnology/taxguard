import { STANDARD_DEDUCTION_CENTS_BY_YEAR } from '../../../tax/federalStandardDeduction';
import { estimateTax } from '../../../../ai/estimatedTax';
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

/** A18: Federal Tax Agent — analyzes federal gross income, AGI, deduction comparison, and taxable income deterministically. */
export function runA18FederalTax(
  ctx: Pick<WorkforceAgentContext, 'scope' | 'evidence'>,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const filingStatus = typeof payload.filing_status === 'string' ? payload.filing_status.trim().toUpperCase() : 'UNKNOWN';
  const grossIncome = intOr(payload.gross_income_cents, -1);
  if (grossIncome < 0) throw new WorkforceError('FEDERAL_TAX_INVALID_INCOME', 400);
  function optionalAmount(key: string): number {
    const amount = payload[key];
    if (amount === undefined) return 0;
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) {
      throw new WorkforceError('FEDERAL_TAX_INVALID_DEDUCTION', 400);
    }
    return amount;
  }
  const adjustments = optionalAmount('above_the_line_adjustments_cents');
  const itemized = optionalAmount('itemized_deductions_cents');
  const yearTable = STANDARD_DEDUCTION_CENTS[ctx.scope.tax_year];
  if (!yearTable || !yearTable[filingStatus]) {
    return {
      status: 'REVIEW_REQUIRED',
      summary: `Federal authority table unavailable for tax year ${ctx.scope.tax_year} / filing status ${filingStatus}; routed to CPA/EA.`,
      findings: [
        {
          code: 'MISSING_FEDERAL_YEAR_AUTHORITY',
          severity: 'HIGH',
          summary: `No verified standard deduction authority table loaded for ${ctx.scope.tax_year} (${filingStatus}).`,
          evidence_source_ids: ctx.evidence.map(e => e.source_id),
          recommended_human_action: 'CPA/EA must supply authoritative IRS inflation-adjusted figures for this tax year.',
        },
      ],
      structured_data: { tax_year: ctx.scope.tax_year, filing_status: filingStatus, authority_missing: true },
    };
  }
  const stdDed = yearTable[filingStatus];
  const agi = grossIncome - adjustments;
  const chosenDeduction = Math.max(stdDed, itemized);
  const deductionMethod = itemized > stdDed ? 'ITEMIZED' : 'STANDARD';
  const standardBase = Math.max(0, Math.max(0, agi) - stdDed);
  const itemizedBase = Math.max(0, Math.max(0, agi) - itemized);
  const taxableIncome = Math.min(standardBase, itemizedBase);

  return {
    status: 'ADVISORY',
    summary: `Federal analysis (${ctx.scope.tax_year}, ${filingStatus}): AGI ${agi} cents, ${deductionMethod} deduction ${chosenDeduction} cents, taxable income ${taxableIncome} cents.`,
    findings: [
      {
        code: 'FEDERAL_TREATMENT_ANALYZED',
        severity: 'INFO',
        summary: `Deterministic federal computation recommends ${deductionMethod} deduction (${chosenDeduction} cents) yielding ${taxableIncome} cents taxable income.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        authority_citations: [`IRC §63 (${ctx.scope.tax_year} Standard vs. Itemized Deduction)`],
        recommended_human_action: 'Preparer/CPA must confirm filing status, deduction eligibility and special limits before using this base comparison.',
      },
    ],
    structured_data: {
      filing_status: filingStatus,
      gross_income_cents: grossIncome,
      agi_cents: agi,
      tax_year: ctx.scope.tax_year,
      above_the_line_adjustments_cents: adjustments,
      standard_taxable_income_cents: standardBase,
      itemized_taxable_income_cents: itemizedBase,
      deduction_eligibility_verified: false,
      standard_deduction_cents: stdDed,
      itemized_deductions_cents: itemized,
      recommended_method: deductionMethod,
      taxable_income_cents: taxableIncome,
    },
    authority_citations: ['IRC §61', 'IRC §62', 'IRC §63'],
  };
}

/** A19: State Tax Agent — determines multi-state residency, nexus flags, and conformity review points. */
export function runA19StateTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const codes = new Set(('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT ' +
    'NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' '));
  function state(value: unknown): string {
    const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
    if (!codes.has(code)) throw new WorkforceError('STATE_INVALID_JURISDICTION', 400);
    return code;
  }
  const raw = payload.resident_state;
  const residentState = raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim()) ? '' : state(raw);
  const sources = payload.income_source_states;
  if (sources !== undefined && !Array.isArray(sources)) throw new WorkforceError('STATE_INVALID_JURISDICTION', 400);
  const sourceStates = [...new Set(Array.isArray(sources) ? sources.map(state) : [])].sort();
  const missingState = !residentState;
  const nonResidentStates = missingState ? [] : sourceStates.filter(s => s !== residentState);
  const jurisdictions = new Set([residentState, ...sourceStates].filter(Boolean));
  const amounts = new Map<string, { additions: number; subtractions: number }>();
  const adjustments = payload.state_adjustments;
  if (adjustments !== undefined) {
    if (!Array.isArray(adjustments)) throw new WorkforceError('STATE_INVALID_ADJUSTMENT', 400);
    for (const row of adjustments) {
      const code = state(row?.state);
      if (!jurisdictions.has(code) || amounts.has(code) ||
          !Number.isSafeInteger(row.additions_cents) || row.additions_cents < 0 ||
          !Number.isSafeInteger(row.subtractions_cents) || row.subtractions_cents < 0) {
        throw new WorkforceError('STATE_INVALID_ADJUSTMENT', 400);
      }
      amounts.set(code, { additions: row.additions_cents, subtractions: row.subtractions_cents });
    }
  }
  const checklist = [...jurisdictions].map(code => {
    const amount = amounts.get(code);
    const resident = code === residentState;
    return {
      state: code, income_source: sourceStates.includes(code),
      residency: missingState ? 'UNRESOLVED' : resident ? 'RESIDENT' : 'NONRESIDENT_CANDIDATE',
      review_items: [missingState ? 'CONFIRM_DOMICILE' : resident ? 'VERIFY_RESIDENCY' : 'CHECK_SOURCE_THRESHOLD',
        'VERIFY_CONFORMITY', ...(resident && nonResidentStates.length ? ['CHECK_OTHER_STATE_CREDIT'] : [])],
      additions_cents: amount?.additions ?? null, subtractions_cents: amount?.subtractions ?? null,
      net_adjustment_cents: amount ? amount.additions - amount.subtractions : null,
    };
  });

  return {
    status: missingState || amounts.size > 0 || nonResidentStates.length > 0 ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: missingState
      ? 'Resident state not specified; routed to human preparer/CPA.'
      : `State scope: resident ${residentState}, ${nonResidentStates.length} other income-source state(s) for review (${nonResidentStates.join(', ') || 'none'}).`,
    findings: [
      {
        code: missingState ? 'STATE_RESIDENCY_MISSING' : nonResidentStates.length ? 'MULTI_STATE_NEXUS_REVIEW' : 'SINGLE_STATE_RESIDENT_SCOPE',
        severity: missingState ? 'HIGH' : nonResidentStates.length ? 'WARNING' : 'INFO',
        summary: missingState
          ? 'Taxpayer domicile/resident state is required for state return determination.'
          : `Evaluate resident credit for taxes paid to ${nonResidentStates.join(', ') || 'no other states'}.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Preparer/CPA must verify state nexus thresholds and state-specific federal conformity adjustments.',
      },
    ],
    structured_data: {
      resident_state: residentState || null, non_resident_states: nonResidentStates,
      income_source_states: sourceStates, jurisdiction_checks: checklist, tax_year: ctx.scope.tax_year,
      filing_obligation_determined: false, state_rules_verified: false,
    },
    authority_citations: [],
  };
}

/** A20: Entity Tax Agent — evaluates LLC, Partnership (1065), S-Corp (1120-S), and C-Corp (1120) structural checks. */
export function runA20EntityTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const entityType = typeof payload.entity_type === 'string' ? payload.entity_type.trim().toUpperCase() : 'UNKNOWN';
  const invalid = (): never => { throw new WorkforceError('ENTITY_INVALID_FACTS', 400); };
  function amount(key: string, minimum = 0): number | null {
    const value = payload[key];
    if (value === undefined) return null;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) return invalid();
    return value;
  }
  const shareholderCount = amount('owner_count', 1);
  const compensation = amount('officer_compensation_cents');
  const distributions = amount('distributions_cents');
  const reported = payload.llc_tax_classification;
  const families = new Map([
    ['PARTNERSHIP', '1065'], ['S_CORP', '1120-S'], ['C_CORP', '1120'], ['DISREGARDED', 'OWNER_RETURN'],
  ]);
  if (reported !== undefined && (entityType !== 'LLC' || typeof reported !== 'string' || !families.has(reported))) invalid();
  const classification = entityType === 'LLC' ? String(reported ?? 'UNKNOWN') :
    entityType !== 'DISREGARDED' && families.has(entityType) ? entityType : 'UNKNOWN';
  const election = classification === 'S_CORP' ? '2553' :
    entityType === 'LLC' && classification === 'C_CORP' ? '8832' : null;
  const source = payload.election_source_id;
  const document = ctx.evidence.find(e => e.source_id === source);
  if (source !== undefined && (!election || !document || typeof source !== 'string')) invalid();
  const issues: string[] = [];
  if (classification === 'UNKNOWN') issues.push('ENTITY_CLASSIFICATION_AMBIGUOUS');
  if (shareholderCount === null) issues.push('OWNER_COUNT_MISSING');
  if (election) issues.push(document ? 'VERIFY_ELECTION_EFFECTIVE_DATE' : 'ELECTION_EVIDENCE_MISSING');
  if (classification === 'S_CORP') {
    if (shareholderCount !== null && shareholderCount > 100) issues.push('IRC_1361_SHAREHOLDER_LIMIT_EXCEEDED');
    if (distributions !== null && distributions > 0 && !compensation) {
      issues.push(compensation === null ? 'OFFICER_COMPENSATION_MISSING' : 'REASONABLE_COMPENSATION_REVIEW_REQUIRED');
    }
  }
  if (classification === 'PARTNERSHIP' && shareholderCount === 1) issues.push('PARTNERSHIP_REQUIRES_AT_LEAST_TWO_PARTNERS');
  if (classification === 'DISREGARDED' && shareholderCount !== null && shareholderCount !== 1) issues.push('VERIFY_DISREGARDED_OWNERSHIP');
  const family = families.get(classification) ?? null;

  return {
    status: issues.length ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary: `Entity analysis (${entityType}, ${shareholderCount ?? 'unknown'} owner(s), proposed family ${family ?? 'unresolved'}): ${issues.length} structural issue(s) flagged for CPA/EA.`,
    findings: [
      {
        code: issues.length ? 'ENTITY_COMPLIANCE_ISSUE_FLAGGED' : 'ENTITY_STRUCTURE_CHECKED',
        severity: issues.length ? 'HIGH' : 'INFO',
        summary: issues.length ? `Flagged: ${issues.join(', ')}.` : `Entity classification (${entityType}) passed baseline structural checks.`,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        authority_citations: ['IRC §1361 (S-Corp Eligibility)', 'IRC §701 (Partnerships)', 'Treas. Reg. §301.7701-3'],
        recommended_human_action: 'CPA/EA must review entity elections, K-1 allocations, and basis schedules.',
      },
    ],
    structured_data: {
      entity_type: entityType, owner_count: shareholderCount, issues, tax_year: ctx.scope.tax_year,
      reported_classification: classification, proposed_return_family: family,
      election_form_for_review: election, election_source_id: document?.source_id ?? null,
      election_document_version: document?.document_version ?? null,
      election_verified: false, filing_authorized: false,
    },
    authority_citations: ['IRC §1361', 'IRC §701', 'Treas. Reg. §301.7701-3'],
  };
}

/** A21: Individual Tax Agent — evaluates Form 1040 income streams, filing status dependencies, and required schedules. */
export function runA21IndividualTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  function cents(key: string, signed = false): number | null {
    const value = payload[key];
    if (value === undefined) return null;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || (!signed && value < 0)) {
      throw new WorkforceError('INDIVIDUAL_INVALID_AMOUNT', 400);
    }
    return value;
  }
  const income = {
    w2_wages_cents: cents('w2_wages_cents'),
    schedule_c_net_cents: cents('schedule_c_net_cents', true),
    investment_income_cents: cents('investment_income_cents', true),
  };
  const missing = Object.keys(income).filter(key => payload[key] === undefined);
  const subtotal = Number(Object.values(income).reduce<bigint>((sum, n) => sum + BigInt(n ?? 0), 0n));
  if (!Number.isSafeInteger(subtotal)) throw new WorkforceError('INDIVIDUAL_INVALID_AMOUNT', 400);

  // These screening amounts may overlap reported income. Never add them to the subtotal.
  const net = cents('net_se_earnings_cents', true);
  const church = cents('church_employee_income_cents');
  const year = ctx.scope.tax_year;
  const triggers: string[] = [];
  const unresolved = [...missing];
  if (year !== 2025) unresolved.push('SCHEDULE_SE_YEAR_RULES');
  else {
    if (net === null) unresolved.push('net_se_earnings_cents');
    else if (net >= 40000) triggers.push('NET_SE_EARNINGS_THRESHOLD');
    if (church === null) unresolved.push('church_employee_income_cents');
    else if (church >= 10828) triggers.push('CHURCH_EMPLOYEE_THRESHOLD');
  }
  const review = triggers.length > 0 || unresolved.length > 0;
  const citations = year === 2025 ? ['2025 Instructions for Schedule SE (Form 1040), Who Must File'] : ['Form 1040 Instructions'];
  const summary = 'Reported income subtotal ' + subtotal + ' cents. ' +
    (triggers.length ? 'Schedule SE threshold reached. ' : '') +
    (unresolved.length ? 'Review missing inputs or rules: ' + unresolved.join(', ') + '.' : 'Confirm applicability with the preparer.');
  return {
    status: review ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: triggers.length ? 'SCHEDULE_SE_TRIGGERED' : review ? 'INDIVIDUAL_INPUT_REVIEW' : 'INDIVIDUAL_INCOME_SUMMARIZED',
      severity: review ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      authority_citations: citations,
      recommended_human_action: 'Reconcile income and verify Schedule SE applicability and exceptions before filing.',
    }],
    structured_data: {
      tax_year: year, ...income, total_income_cents: subtotal, net_se_earnings_cents: net,
      church_employee_income_cents: church, unresolved_inputs: unresolved, schedule_se_triggers: triggers,
      schedule_se_required: null, filing_authorized: false,
    },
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
  const issues: string[] = [];
  function amount(key: string): number | null {
    const value = payload[key];
    if (value === undefined) return null;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || (value < 0 && key !== 'salt_magi_cents')) {
      throw new WorkforceError('DEDUCTION_INVALID_AMOUNT', 400);
    }
    return value;
  }
  const paid = amount('state_local_tax_paid_cents');
  const magi = amount('salt_magi_cents');
  const mortgage = amount('mortgage_interest_cents');
  const gifts = amount('charitable_contributions_cents');
  const separate = status === 'MFS';
  const floor = separate ? 500000 : 1000000;
  let cap: number | null = null;
  let salt: number | null = null;
  if (paid === null) issues.push('SALT_AMOUNT_MISSING');
  else if (!['SINGLE', 'MFJ', 'MFS', 'HOH', 'QSS'].includes(status)) issues.push('FILING_STATUS_REQUIRED');
  else if (year === 2024) cap = floor;
  else if (year !== 2025) issues.push('SALT_YEAR_RULES_REQUIRED');
  else if (magi === null) {
    if (paid <= floor) salt = paid;
    else issues.push('SALT_MAGI_REQUIRED');
  } else {
    // 2025 Schedule A line 5e worksheet. Apply MFS halving after the floor.
    const excess = Math.max(0, magi - (separate ? 25000000 : 50000000));
    const reduction = Math.round(Math.min(excess, 10000000) * 3 / 10);
    cap = Math.round((4000000 - reduction) / (separate ? 2 : 1));
  }
  if (paid !== null && cap !== null) salt = Math.min(paid, cap);
  const excluded = paid !== null && salt !== null ? paid - salt : null;
  if (excluded) issues.push('SALT_CAP_APPLIED');
  if (mortgage === null) issues.push('MORTGAGE_AMOUNT_MISSING');
  if (gifts === null) issues.push('CHARITABLE_AMOUNT_MISSING');
  const evidence = ctx.evidence.map(e => e.source_id);
  if ((paid || mortgage || gifts) && !evidence.length) issues.push('SUBSTANTIATION_MISSING');
  if (mortgage) issues.push('VERIFY_QUALIFYING_DEBT');
  if (gifts) issues.push('VERIFY_GIFT_LIMITS_AND_RECEIPTS');
  const total = salt === null || mortgage === null || gifts === null ? null : salt + mortgage + gifts;
  if (total !== null && !Number.isSafeInteger(total)) throw new WorkforceError('DEDUCTION_INVALID_AMOUNT', 400);
  const citations = ['IRC §164(b)(6)', 'IRC §163(h)', 'IRC §170'];
  if (year === 2025) citations.push('2025 Schedule A instructions, line 5e worksheet');
  const summary = (total === null ? 'Candidate subtotal unresolved.' : 'Candidate subtotal before eligibility review ' + total + ' cents.') +
    (issues.length ? ' Review: ' + issues.join(', ') : '');
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{
      code: excluded ? 'SALT_CAP_APPLIED' : 'DEDUCTIONS_EVALUATED',
      severity: issues.length ? 'WARNING' : 'INFO', summary, evidence_source_ids: evidence,
      authority_citations: citations,
      recommended_human_action: 'Verify eligible taxes, debt limits, gifts and supporting documents before itemizing.',
    }],
    structured_data: {
      tax_year: year, filing_status: status, salt_paid_cents: paid, salt_magi_cents: magi,
      salt_cap_cents: cap, allowable_salt_cents: salt, salt_excluded_cents: excluded,
      mortgage_interest_cents: mortgage, charitable_contributions_cents: gifts,
      total_itemized_cents: total, issues, eligibility_verified: false, filing_authorized: false,
    },
    authority_citations: citations,
  };
}

/** A23: Schedule 8812 Part I screening before the tax liability limit. */
export function runA23Credit(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const issues: string[] = [];
  function read(key: string, signed = false): number | null {
    const n = payload[key];
    if (n === undefined) {
      issues.push(key.toUpperCase() + '_REQUIRED');
      return null;
    }
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || (!signed && n < 0))
      throw new WorkforceError('CREDIT_INVALID_INPUT', 400);
    return n;
  }
  const children = read('qualifying_children_under_17');
  const others = read('other_qualifying_dependents');
  // Line 3 includes excluded income. AGI alone cannot substitute for it.
  const magi = read('credit_magi_cents', true);
  const status = typeof payload.filing_status === 'string' ? payload.filing_status.trim().toUpperCase() : '';
  const threshold = status === 'MFJ' ? 40000000 :
    ['SINGLE', 'MFS', 'HOH', 'QSS'].includes(status) ? 20000000 : null;
  if (threshold === null) issues.push('FILING_STATUS_REQUIRED');
  const year = ctx.scope.tax_year;
  const rate = year === 2025 ? 220000 : year === 2024 ? 200000 : null;
  if (rate === null) issues.push('CREDIT_YEAR_RULES_REQUIRED');
  const gross = children === null || others === null || rate === null ? null : children * rate + others * 50000;
  if (gross !== null && !Number.isSafeInteger(gross)) throw new WorkforceError('CREDIT_INVALID_INPUT', 400);
  const reduction = gross === null || threshold === null || magi === null ? null :
    Math.min(gross, Math.ceil(Math.max(0, magi - threshold) / 100000) * 5000);
  const candidate = gross === null || reduction === null ? null : gross - reduction;
  if (reduction) issues.push('PHASEOUT_APPLIED');
  const sources = ctx.evidence.map(e => e.source_id);
  if (!sources.length) issues.push('SUBSTANTIATION_MISSING');
  const summary = (candidate === null ? 'Dependent credit unresolved.' :
    'Combined child and other dependent credit before liability limits · ' + candidate + ' cents.') +
    (issues.length ? ' Review ' + issues.join(', ') : '');
  const citations = rate === null ? ['IRC §24'] : ['IRC §24', year + ' Schedule 8812 Part I lines 3–12'];
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{
      code: 'TAX_CREDITS_SCREENED', severity: issues.length ? 'WARNING' : 'INFO', summary,
      evidence_source_ids: sources, authority_citations: citations,
      recommended_human_action: 'Verify dependent eligibility, SSNs, modified AGI, Form 8867 and liability limits. Review refundable credits separately.',
    }],
    structured_data: {
      tax_year: year, filing_status: status, qualifying_children: children, other_qualifying_dependents: others,
      credit_magi_cents: magi, phaseout_start_cents: rate === null ? null : threshold,
      gross_credit_cents: gross, phaseout_reduction_cents: reduction, combined_candidate_cents: candidate,
      advisory_ctc_cents: others === 0 ? candidate : null, issues,
      form_8867_due_diligence_required: children !== 0 || others !== 0,
      eligibility_verified: false, filing_authorized: false,
    },
    authority_citations: citations,
  };
}

/** A24: Depreciation Agent — validates asset basis, placed-in-service date, recovery period, and straight-line/MACRS check. */
export function runA24Depreciation(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const basis = payload.cost_basis_cents;
  const years = payload.recovery_period_years;
  const date = payload.placed_in_service;
  const invalid = () => new WorkforceError('DEPRECIATION_INVALID_ASSET_PARAMS', 400);
  if (typeof basis !== 'number' || !Number.isSafeInteger(basis) || basis < 0 ||
      typeof years !== 'number' || !Number.isInteger(years) || years < 1 || years > 40) throw invalid();
  if (date !== undefined && (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw invalid();
  const issues: string[] = [];
  if (!date) issues.push('SERVICE_DATE_REQUIRED');
  else if (String(date).slice(0, 4) !== String(ctx.scope.tax_year)) issues.push('NOT_FIRST_YEAR');
  if (years !== 5 || ctx.scope.tax_year !== 2025) issues.push('OTHER_RULES_REQUIRED');
  const sources = ctx.evidence.map(e => e.source_id);
  if (!sources.length) issues.push('ASSET_EVIDENCE_REQUIRED');
  for (const key of ['full_calendar_year', 'half_year_convention', 'gds_200_eligible', 'held_at_year_end']) {
    if (payload[key] !== undefined && typeof payload[key] !== 'boolean') throw invalid();
    if (payload[key] !== true) issues.push('CHECK_' + key.toUpperCase());
  }
  // Use separately supplied basis after business-use allocation and elections.
  const adjusted = payload.depreciable_basis_cents;
  if (adjusted === undefined) issues.push('ADJUSTED_BASIS_REQUIRED');
  else if (typeof adjusted !== 'number' || !Number.isSafeInteger(adjusted) || adjusted < 0 || adjusted > basis) throw invalid();
  const rounded = (n: number, divisor: number) =>
    Number((2n * BigInt(n) + BigInt(divisor)) / (2n * BigInt(divisor)));
  const annual = rounded(basis, years);
  const options = !issues.length && typeof adjusted === 'number' ? {
    straight_line_cents: rounded(adjusted, 2 * years),
    declining_balance_200_cents: rounded(adjusted, years),
    calculation_reference: 'IRS Pub. 946 (2025), chapter 4, Example 1, first year',
  } : null;
  const summary = 'Full-year straight-line baseline ' + annual + ' cents. ' + (options
    ? 'First-year half-year estimates in cents · straight line ' + options.straight_line_cents +
      ' · 200% declining balance ' + options.declining_balance_200_cents
    : 'First-year comparison withheld · ' + issues.join(', '));
  const citations = ['IRC §168', 'IRC §179', 'IRS Pub. 946'];
  return {
    status: 'REVIEW_REQUIRED', summary,
    findings: [{
      code: 'DEPRECIATION_SCHEDULE_PROPOSED', severity: options ? 'INFO' : 'WARNING', summary,
      evidence_source_ids: sources, authority_citations: citations,
      recommended_human_action: 'Verify asset class, business use, convention, bonus and §179 adjustments and Form 4562 elections.',
    }],
    structured_data: {
      tax_year: ctx.scope.tax_year, cost_basis_cents: basis, recovery_period_years: years,
      annual_straight_line_cents: annual, placed_in_service: typeof date === 'string' ? date : null,
      depreciable_basis_cents: typeof adjusted === 'number' ? adjusted : null, first_year_options: options, issues,
      full_calendar_year: payload.full_calendar_year === true,
      half_year_convention: payload.half_year_convention === true,
      gds_200_eligible: payload.gds_200_eligible === true,
      held_at_year_end: payload.held_at_year_end === true,
      eligibility_verified: false, election_authorized: false, filing_authorized: false,
    },
    authority_citations: citations,
  };
}

/** A25: Payroll Tax Agent — reconciles Form 941 quarterly wages vs. Form W-3/W-2 totals in integer cents. */
export function runA25PayrollTax(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  function amount(value: unknown): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
      throw new WorkforceError('PAYROLL_INVALID_WAGE_TOTALS', 400);
    return value;
  }
  const wages = amount(payload.form_941_total_wages_cents);
  const w3 = amount(payload.form_w3_total_wages_cents);
  const withheld = payload.form_941_withheld_cents === undefined ? null : amount(payload.form_941_withheld_cents);
  const w3Withheld = payload.form_w3_withheld_cents === undefined ? null : amount(payload.form_w3_withheld_cents);
  const variance = wages - w3;
  const withholdingVariance = withheld === null || w3Withheld === null ? null : withheld - w3Withheld;
  const sources = ctx.evidence.map(e => e.source_id);
  const issues: string[] = [];
  if (variance) issues.push('ANNUAL_WAGE_VARIANCE');
  if (withholdingVariance === null) issues.push('WITHHOLDING_INCOMPLETE');
  else if (withholdingVariance) issues.push('ANNUAL_WITHHOLDING_VARIANCE');
  if (!sources.length) issues.push('SUPPORT_MISSING');

  const input = payload.quarters ?? [];
  if (payload.quarters === null || !Array.isArray(input) || input.length > 4)
    throw new WorkforceError('PAYROLL_INVALID_QUARTERS', 400);
  const seen = new Set<number>();
  let sumWages = 0;
  let sumWithheld = 0;
  const quarters = input.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || row.tax_year !== ctx.scope.tax_year ||
        ![1, 2, 3, 4].includes(row.quarter) || seen.has(row.quarter))
      throw new WorkforceError('PAYROLL_INVALID_QUARTERS', 400);
    if (!sources.includes(row.source_id)) throw new WorkforceError('PAYROLL_SOURCE_NOT_SELECTED', 403);
    const quarter = Number(row.quarter);
    seen.add(quarter);
    const reported = amount(row.wages_cents);
    const tax = amount(row.withheld_cents);
    sumWages = amount(sumWages + reported);
    sumWithheld = amount(sumWithheld + tax);
    return { quarter, source_id: String(row.source_id), wages_cents: reported, withheld_cents: tax,
      register_wages_cents: row.register_wages_cents, register_withheld_cents: row.register_withheld_cents,
      wage_variance_cents: reported - amount(row.register_wages_cents),
      withholding_variance_cents: tax - amount(row.register_withheld_cents) };
  }).sort((a, b) => a.quarter - b.quarter);
  const missing = [1, 2, 3, 4].filter(q => !seen.has(q));
  if (missing.length) issues.push('QUARTER_COVERAGE_INCOMPLETE');
  else {
    if (sumWages !== wages) issues.push('QUARTER_WAGES_DISAGREE_WITH_TOTAL');
    if (withheld !== null && sumWithheld !== withheld) issues.push('QUARTER_WITHHOLDING_DISAGREES_WITH_TOTAL');
  }
  const affected = quarters.filter(q => q.wage_variance_cents || q.withholding_variance_cents);
  const periods = (rows: number[]) => rows.map(q => 'Q' + q).join(', ');
  const discrepancy = Boolean(variance || withholdingVariance || affected.length ||
    issues.some(i => i.includes('DISAGREE')));
  const summary = 'Annual 941 less W-3 in cents · wages ' + variance + ' · federal withholding ' +
    (withholdingVariance ?? 'unresolved') +
    (affected.length ? '. Register differences · ' + affected.map(q =>
      'Q' + q.quarter + ' wages ' + q.wage_variance_cents + ', withholding ' + q.withholding_variance_cents).join(' / ') : '') +
    (missing.length ? '. Missing ' + periods(missing) : '') +
    (issues.length ? '. Review ' + issues.join(', ') : '');
  const citations = ['Form 941 Instructions', 'Form W-2/W-3 General Instructions'];
  return {
    status: discrepancy || issues.length ? 'REVIEW_REQUIRED' : 'ADVISORY', summary,
    findings: [{
      code: variance || withholdingVariance ? 'PAYROLL_941_W3_VARIANCE' :
        discrepancy ? 'PAYROLL_QUARTER_VARIANCE' : issues.length ? 'PAYROLL_INCOMPLETE' : 'PAYROLL_RECONCILED_ADVISORY',
      severity: discrepancy ? 'HIGH' : issues.length ? 'WARNING' : 'INFO', summary,
      evidence_source_ids: sources, authority_citations: citations,
      recommended_human_action: 'Verify payroll records, coverage and adjustments before filing.',
    }],
    structured_data: { tax_year: ctx.scope.tax_year, form_941_wages_cents: wages, form_w3_wages_cents: w3,
      variance_cents: variance, form_941_withheld_cents: withheld, form_w3_withheld_cents: w3Withheld,
      withholding_variance_cents: withholdingVariance, quarters, missing_quarters: missing,
      affected_quarters: affected.map(q => q.quarter), issues, filing_authorized: false, payment_authorized: false },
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
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'filing_status', 'gross_income_cents', 'above_the_line_adjustments_cents', 'itemized_deductions_cents'],
    authorized_tools: ['tax_authority.search', 'calculation.execute'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA18FederalTax',
    handler: runA18FederalTax,
  },
  {
    agent_id: 'A19', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'State Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'resident_state', 'income_source_states', 'state_adjustments'],
    authorized_tools: ['tax_authority.search'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA19StateTax',
    handler: runA19StateTax,
  },
  {
    agent_id: 'A20', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Entity Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'CPA_EA',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'ESCALATE'],
    authorized_inputs: ['scope', 'entity_type', 'owner_count', 'officer_compensation_cents', 'distributions_cents', 'llc_tax_classification', 'election_source_id'],
    authorized_tools: ['tax_authority.search'], data_classes: ['INTERNAL', 'TAX_DATA'],
    output_audience: 'CPA_EA', risk_level: 'HIGH',
    requires_case_scope: true, requires_evidence: false, source_path: SRC, handler_name: 'runA20EntityTax',
    handler: runA20EntityTax,
  },
  {
    agent_id: 'A21', batch_id: 'BATCH_3_TAX_PREPARATION', category: 'TAX_INTELLIGENCE',
    overview_name: 'Individual Tax Agent', workflow_stages: [8, 9, 10],
    allowed_roles: TAX_ROLES, required_reviewer_role: 'PREPARER',
    permitted_decisions: ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'w2_wages_cents', 'schedule_c_net_cents', 'investment_income_cents', 'net_se_earnings_cents', 'church_employee_income_cents'],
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
    authorized_inputs: ['scope', 'filing_status', 'state_local_tax_paid_cents', 'salt_magi_cents', 'mortgage_interest_cents', 'charitable_contributions_cents'],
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
    authorized_inputs: ['scope', 'qualifying_children_under_17', 'other_qualifying_dependents', 'credit_magi_cents', 'filing_status'],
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
      'depreciable_basis_cents', 'full_calendar_year', 'half_year_convention', 'gds_200_eligible', 'held_at_year_end'],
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
      'form_941_withheld_cents', 'form_w3_withheld_cents', 'quarters'],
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
    authorized_inputs: ['scope', 'verified_facts_complete', 'approved_calculation_run', 'form_mapping_complete', 'open_blocking_exceptions', 'selected_forms', 'required_forms'],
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
