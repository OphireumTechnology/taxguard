/**
 * TaxGuard AI Workforce — Batch 3: Tax Research & Return Preparation (A17–A31)
 *
 * Deterministic tax advisory engines. Never writes authoritative tax returns, signs,
 * or bypasses CPA/EA review.
 */

import type { SpecializedAgentContext, SpecializedAgentFinding, SpecializedAgentOutput } from '../types';

export function runA17TaxResearch(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const issue = String(ctx.payload.tax_issue || 'Unspecified tax issue');
  const citations: string[] = Array.isArray(ctx.payload.authority_citations) ? ctx.payload.authority_citations.map(String) : [];
  const missingAuthority = citations.length === 0;
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: missingAuthority ? 'HIGH' : 'MATERIAL',
    summary: missingAuthority
      ? `Tax research on "${issue}" lacks primary IRC/Treasury citations and is escalated to CPA/EA.`
      : `Compiled ${citations.length} primary authority citation(s) for "${issue}".`,
    findings: [
      {
        code: missingAuthority ? 'A17_AUTHORITY_MISSING_ESCALATE' : 'A17_AUTHORITY_COMPILED',
        severity: missingAuthority ? 'HIGH' : 'MATERIAL',
        message: missingAuthority ? 'No primary authority provided; substantial authority cannot be asserted.' : `Primary citations attached: ${citations.join('; ')}.`,
      },
    ],
    authorityCitations: citations.length > 0 ? citations : ['IRC §6662 Substantial Authority Standard'],
    structuredResult: { issue, citations, escalated: missingAuthority },
  };
}

export function runA18FederalTax(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const status = String(ctx.payload.filing_status || 'SINGLE').toUpperCase();
  const gross = Math.trunc(Number(ctx.payload.gross_income_cents ?? 0));
  const adjustments = Math.trunc(Number(ctx.payload.adjustments_cents ?? 0));
  const itemized = Math.trunc(Number(ctx.payload.itemized_cents ?? 0));
  const standard = status === 'MARRIED_FILING_JOINTLY' ? 3_000_000 : status === 'HEAD_OF_HOUSEHOLD' ? 2_250_000 : 1_500_000;
  const agi = Math.max(0, gross - adjustments);
  const recommendedMethod = itemized > standard ? 'ITEMIZED' : 'STANDARD';
  const deduction = Math.max(standard, itemized);
  const taxable = Math.max(0, agi - deduction);

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Federal analysis (${status}): AGI ${agi}¢, recommended ${recommendedMethod} deduction (${deduction}¢), taxable income ${taxable}¢.`,
    findings: [{ code: 'A18_FEDERAL_DEDUCTION_ANALYSIS', severity: 'MATERIAL', message: `${recommendedMethod} deduction maximizes statutory benefit.`, metrics: { agi, standard, itemized, taxable } }],
    authorityCitations: ['IRC §62 Adjusted Gross Income', 'IRC §63 Taxable Income'],
    structuredResult: { agiCents: agi, recommendedMethod, deductionCents: deduction, taxableIncomeCents: taxable },
  };
}

export function runA19StateTax(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const resident = String(ctx.payload.resident_state || 'TX').toUpperCase();
  const sourceStates: string[] = Array.isArray(ctx.payload.income_source_states) ? ctx.payload.income_source_states.map((s: any) => String(s).toUpperCase()) : [];
  const nonResidentFilings = sourceStates.filter((s) => s !== resident);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: nonResidentFilings.length > 0 ? 'HIGH' : 'LOW',
    summary: `Multi-state nexus check: Resident ${resident}; ${nonResidentFilings.length} non-resident state filing(s) identified (${nonResidentFilings.join(', ') || 'none'}).`,
    findings: [{ code: 'A19_MULTISTATE_NEXUS', severity: nonResidentFilings.length > 0 ? 'HIGH' : 'LOW', message: `Evaluate credit for taxes paid to other states for: ${nonResidentFilings.join(', ') || 'none'}.` }],
    authorityCitations: ['Multi-State Residency & Source Income Apportionment Principles'],
    structuredResult: { residentState: resident, nonResidentFilings },
  };
}

export function runA20EntityTax(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const entityType = String(ctx.payload.entity_type || '1120S').toUpperCase();
  const officerComp = Math.trunc(Number(ctx.payload.officer_compensation_cents ?? 0));
  const distributions = Math.trunc(Number(ctx.payload.distributions_cents ?? 0));
  const reasonableCompFlag = entityType === '1120S' && distributions > 0 && officerComp === 0;
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: reasonableCompFlag ? 'HIGH' : 'MATERIAL',
    summary: reasonableCompFlag
      ? 'S-Corp (1120-S) reports shareholder distributions with $0 officer compensation — high IRS reasonable-compensation risk.'
      : `Entity structure (${entityType}) compliance review completed.`,
    findings: [
      {
        code: reasonableCompFlag ? 'A20_SCORP_REASONABLE_COMP_FLAG' : 'A20_ENTITY_REVIEW_OK',
        severity: reasonableCompFlag ? 'HIGH' : 'LOW',
        message: reasonableCompFlag ? 'IRC §3121(d) reasonable compensation review mandatory before finalizing 1120-S.' : 'No officer-compensation anomaly detected.',
      },
    ],
    authorityCitations: ['IRC §1361 S-Corporation Eligibility', 'Rev. Rul. 74-44 Reasonable Compensation'],
    structuredResult: { entityType, reasonableCompFlag, officerComp, distributions },
  };
}

export function runA21IndividualTax(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const w2 = Math.trunc(Number(ctx.payload.w2_wages_cents ?? 0));
  const schedC = Math.trunc(Number(ctx.payload.schedule_c_net_cents ?? 0));
  const inv = Math.trunc(Number(ctx.payload.investment_income_cents ?? 0));
  const seTaxTriggered = schedC >= 40_000;
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: seTaxTriggered ? 'MATERIAL' : 'LOW',
    summary: `Form 1040 income stream sum: ${w2 + schedC + inv}¢; Schedule SE ${seTaxTriggered ? 'REQUIRED' : 'not triggered'}.`,
    findings: [{ code: 'A21_1040_STREAM_ANALYSIS', severity: seTaxTriggered ? 'MATERIAL' : 'LOW', message: `W-2: ${w2}¢, Schedule C: ${schedC}¢, Investment: ${inv}¢.` }],
    authorityCitations: ['IRC §1401 Self-Employment Tax'],
    structuredResult: { totalIncomeCents: w2 + schedC + inv, seTaxTriggered },
  };
}

export function runA22Deduction(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const status = String(ctx.payload.filing_status || 'SINGLE').toUpperCase();
  const saltCap = status === 'MARRIED_FILING_SEPARATELY' ? 500_000 : 1_000_000;
  const saltClaimed = Math.trunc(Number(ctx.payload.salt_cents ?? 0));
  const saltAllowed = Math.min(saltClaimed, saltCap);
  const mortgage = Math.trunc(Number(ctx.payload.mortgage_interest_cents ?? 0));
  const charitable = Math.trunc(Number(ctx.payload.charitable_cents ?? 0));
  const capped = saltClaimed > saltCap;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: capped ? 'MATERIAL' : 'LOW',
    summary: `Deduction screen: SALT capped at ${saltAllowed}¢ (claimed ${saltClaimed}¢); Total itemized ${saltAllowed + mortgage + charitable}¢.`,
    findings: [{ code: capped ? 'A22_SALT_CAP_APPLIED' : 'A22_DEDUCTIONS_SCREENED', severity: capped ? 'MATERIAL' : 'LOW', message: `IRC §164(b)(6) SALT limit (${saltCap}¢) enforced.` }],
    authorityCitations: ['IRC §164(b)(6) SALT Deduction Limitation', 'IRC §170 Charitable Substantiation'],
    structuredResult: { saltAllowedCents: saltAllowed, totalItemizedCents: saltAllowed + mortgage + charitable, saltCapped: capped },
  };
}

export function runA23Credit(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const children = Math.max(0, Math.trunc(Number(ctx.payload.qualifying_children_under_17 ?? 0)));
  const agi = Math.trunc(Number(ctx.payload.agi_cents ?? 0));
  const status = String(ctx.payload.filing_status || 'SINGLE').toUpperCase();
  const threshold = status === 'MARRIED_FILING_JOINTLY' ? 40_000_000 : 20_000_000;
  const baseCredit = children * 200_000;
  const excessUnits = agi > threshold ? Math.ceil((agi - threshold) / 100_000) : 0;
  const phaseout = excessUnits * 5_000;
  const creditAllowed = Math.max(0, baseCredit - phaseout);

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: children > 0 ? 'MATERIAL' : 'LOW',
    summary: `Child Tax Credit calculation: ${creditAllowed}¢ allowed for ${children} child(ren); Form 8867 due diligence ${children > 0 ? 'REQUIRED' : 'N/A'}.`,
    findings: [{ code: 'A23_CTC_AND_8867', severity: children > 0 ? 'MATERIAL' : 'LOW', message: `Base ${baseCredit}¢ minus phaseout ${phaseout}¢ = ${creditAllowed}¢.` }],
    authorityCitations: ['IRC §24 Child Tax Credit', 'IRC §6695(g) Form 8867 Due Diligence'],
    structuredResult: { creditAllowedCents: creditAllowed, form8867Required: children > 0 },
  };
}

export function runA24Depreciation(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const basis = Math.max(0, Math.trunc(Number(ctx.payload.cost_basis_cents ?? 0)));
  const years = Math.max(1, Math.trunc(Number(ctx.payload.recovery_period_years ?? 5)));
  const annualStraightLine = Math.round(basis / years);
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Depreciation schedule baseline: Basis ${basis}¢ over ${years} yrs (~${annualStraightLine}¢/yr SL; evaluate MACRS/§179).`,
    findings: [{ code: 'A24_MACRS_BASIS_CHECK', severity: 'MATERIAL', message: 'Verify placed-in-service date and Section 179 business-income limit.' }],
    authorityCitations: ['IRC §168 MACRS', 'IRC §179 Election to Expense'],
    structuredResult: { basisCents: basis, recoveryPeriodYears: years, annualStraightLineCents: annualStraightLine },
  };
}

export function runA25PayrollTax(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const f941 = Math.trunc(Number(ctx.payload.form_941_total_wages_cents ?? 0));
  const fw3 = Math.trunc(Number(ctx.payload.form_w3_total_wages_cents ?? 0));
  const variance = f941 - fw3;
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: variance !== 0 ? 'HIGH' : 'LOW',
    summary: variance === 0 ? 'Quarterly Form 941 total wages tie exactly to Form W-3/W-2.' : `Form 941 vs W-3 wage variance of ${variance}¢ requires reconciliation.`,
    findings: [{ code: variance === 0 ? 'A25_PAYROLL_TIED' : 'A25_941_W3_VARIANCE', severity: variance === 0 ? 'LOW' : 'HIGH', message: `941 (${f941}¢) vs W-3 (${fw3}¢): variance ${variance}¢.` }],
    authorityCitations: ['IRS Form 941 / Form W-3 Reconciliation Instructions'],
    structuredResult: { form941Cents: f941, formW3Cents: fw3, varianceCents: variance },
  };
}

export function runA26EstimatedTax(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const priorTax = Math.trunc(Number(ctx.payload.prior_year_tax_cents ?? 0));
  const priorAgi = Math.trunc(Number(ctx.payload.prior_year_agi_cents ?? 0));
  const projectedTax = Math.trunc(Number(ctx.payload.projected_tax_cents ?? 0));
  const withholding = Math.trunc(Number(ctx.payload.withholding_cents ?? 0));
  const priorMultiplier = priorAgi > 15_000_000 ? 1.1 : 1.0;
  const safeHarbor = Math.min(Math.round(priorTax * priorMultiplier), Math.round(projectedTax * 0.9));
  const remainingNeeded = Math.max(0, safeHarbor - withholding);
  const quarterlyVoucher = Math.ceil(remainingNeeded / 4);

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: remainingNeeded > 0 ? 'MATERIAL' : 'LOW',
    summary: `IRC §6654 safe harbor: ${safeHarbor}¢ (${priorMultiplier * 100}% prior-year test); quarterly voucher ${quarterlyVoucher}¢.`,
    findings: [{ code: 'A26_6654_SAFE_HARBOR', severity: 'MATERIAL', message: `Remaining estimated tax ${remainingNeeded}¢ across 4 quarterly vouchers.` }],
    authorityCitations: ['IRC §6654(d)(1) Individual Estimated Tax Safe Harbor'],
    structuredResult: { safeHarborCents: safeHarbor, remainingNeededCents: remainingNeeded, quarterlyVoucherCents: quarterlyVoucher },
  };
}

export function runA27TaxPlanning(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const strategy = String(ctx.payload.strategy_name || 'Tax Deferral / Entity Optimization');
  const baseline = Math.trunc(Number(ctx.payload.baseline_tax_cents ?? 0));
  const scenario = Math.trunc(Number(ctx.payload.scenario_tax_cents ?? 0));
  const savings = baseline - scenario;
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Tax planning scenario "${strategy}": projected tax savings of ${savings}¢ vs baseline.`,
    findings: [{ code: 'A27_PLANNING_SCENARIO', severity: 'MATERIAL', message: `Baseline ${baseline}¢ vs Scenario ${scenario}¢ (delta ${savings}¢).` }],
    authorityCitations: ['Circular 230 §10.37 Written Advice Requirements'],
    structuredResult: { strategy, baselineTaxCents: baseline, scenarioTaxCents: scenario, projectedSavingsCents: savings },
  };
}

export function runA28CalculationVerification(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const computedTax = Math.trunc(Number(ctx.payload.computed_total_tax_cents ?? 0));
  const payments = Math.trunc(Number(ctx.payload.payments_and_credits_cents ?? 0));
  const reportedDue = Math.trunc(Number(ctx.payload.reported_balance_due_cents ?? 0));
  const reportedRefund = Math.trunc(Number(ctx.payload.reported_refund_cents ?? 0));
  const expectedNet = computedTax - payments;
  const reportedNet = reportedDue - reportedRefund;
  const tieOutDiff = expectedNet - reportedNet;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: tieOutDiff !== 0 ? 'CRITICAL' : 'LOW',
    summary: tieOutDiff === 0 ? 'Deterministic tax calculation tie-out verified ($0.00 diff).' : `Calculation tie-out FAILED by ${tieOutDiff}¢.`,
    findings: [{ code: tieOutDiff === 0 ? 'A28_TIE_OUT_PASSED' : 'A28_TIE_OUT_MISMATCH', severity: tieOutDiff === 0 ? 'LOW' : 'CRITICAL', message: `Expected net ${expectedNet}¢ vs reported net ${reportedNet}¢.` }],
    authorityCitations: ['TaxGuard Deterministic Calculation Integrity Standard'],
    structuredResult: { tied: tieOutDiff === 0, tieOutDiffCents: tieOutDiff },
  };
}

export function runA29ReturnPreparation(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const blockers: string[] = [];
  if (ctx.payload.stage3_validated === false) blockers.push('Stage 03 validation incomplete');
  if (Number(ctx.payload.open_blocking_exceptions ?? 0) > 0) blockers.push('Open blocking exceptions remain');
  if (ctx.payload.irc_7216_consent === false) blockers.push('IRC §7216 consent missing');

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: blockers.length > 0 ? 'HIGH' : 'LOW',
    summary: `Return preparation prerequisites: ${blockers.length === 0 ? 'READY for human preparer' : `${blockers.length} blocker(s)`}. Never writes return directly.`,
    findings: [{ code: blockers.length === 0 ? 'A29_PREP_READY' : 'A29_PREP_BLOCKED', severity: blockers.length === 0 ? 'LOW' : 'HIGH', message: blockers.join('; ') || 'All return preparation prerequisites met.' }],
    authorityCitations: ['TaxGuard Stage 09 Preparation Gate (OV-06)'],
    structuredResult: { ready: blockers.length === 0, blockers, returnWritten: false },
  };
}

export function runA30FormMapping(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const formId = String(ctx.payload.form_id || 'Form 1040');
  const factValues = (ctx.payload.fact_values && typeof ctx.payload.fact_values === 'object' ? ctx.payload.fact_values : {}) as Record<string, any>;
  const mappings = Object.entries(factValues).map(([fact, value]) => ({ formId, sourceFact: fact, proposedValue: value }));
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: 'MATERIAL',
    summary: `Prepared ${mappings.length} deterministic line mapping proposal(s) for ${formId}; human preparer approval required.`,
    findings: [{ code: 'A30_FORM_MAPPING_PROPOSAL', severity: 'MATERIAL', message: `${mappings.length} line mapping(s) proposed for ${formId}.` }],
    authorityCitations: [`IRS ${formId} Line Instructions`],
    structuredResult: { formId, mappings, authoritativeReturnMutated: false },
  };
}

export function runA31ReturnDiagnostics(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const findings: SpecializedAgentFinding[] = [];
  if (ctx.payload.has_business_income && !ctx.payload.schedule_c_attached && !ctx.payload.business_return_attached) {
    findings.push({ code: 'A31_MISSING_BUSINESS_SCHEDULE', severity: 'CRITICAL', message: 'Business income reported without Schedule C or entity return.' });
  }
  if (Number(ctx.payload.total_tax_cents ?? 0) < 0) {
    findings.push({ code: 'A31_NEGATIVE_TOTAL_TAX', severity: 'CRITICAL', message: 'Computed total tax cannot be negative.' });
  }
  if (findings.length === 0) {
    findings.push({ code: 'A31_DIAGNOSTICS_CLEAN', severity: 'LOW', message: 'Cross-form completeness and consistency diagnostics passed.' });
  }
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: findings.some((f) => f.severity === 'CRITICAL') ? 'CRITICAL' : 'LOW',
    summary: `Return diagnostics executed (${findings.length} check(s)).`,
    findings,
    authorityCitations: ['IRS MeF Business Rules Diagnostic Matrix'],
    structuredResult: { blockingCount: findings.filter((f) => f.severity === 'CRITICAL').length },
  };
}
