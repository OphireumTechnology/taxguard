import { shareOfCents, shareOfDollars, toWholeCents } from '../exactCents';
import type { DbClient, DbTransaction } from '../db/postgres';
import { appendAuditLog } from '../audit/auditService';
import { newId } from '../security/authSecurity';
import { requireReturnOpen } from '../taxguard/postgresStageEvidence';
import { STANDARD_DEDUCTION_CENTS_BY_YEAR } from './federalStandardDeduction';
import { getTaxYearRulePack } from './taxYearRuleRegistry';

export type FilingStatus =
  | 'SINGLE'
  | 'MARRIED_FILING_JOINTLY'
  | 'MARRIED_FILING_SEPARATELY'
  | 'HEAD_OF_HOUSEHOLD';

export interface TaxCalculationInput {
  tenantId: string;
  clientId: string;
  engagementId?: string;
  taxYear: number;
  formType?: '1040' | '1120-S' | '1065';
  filingStatus?: FilingStatus;
  wagesSalariesTips?: number;
  taxableInterest?: number;
  ordinaryDividends?: number;
  qualifiedDividends?: number;
  businessIncome?: number;
  itemizedDeductions?: number;
  totalCredits?: number;
  totalWithholding?: number;
  estimatedPayments?: number;
  actorUid: string;
  actorRole: string;
}

/** Fact categories the Form 1040 calculation reads. */
const CALCULATED_CATEGORIES = new Set(['wages', 'interest', 'dividends', 'business_income', 'credits', 'withholding', 'deductions']);

type Bracket = readonly [limit: number, rate: number];

const FEDERAL_BRACKETS_2025: Record<FilingStatus, readonly Bracket[]> = {
  SINGLE: [
    [11925, 0.10],
    [48475, 0.12],
    [103350, 0.22],
    [197300, 0.24],
    [250525, 0.32],
    [626350, 0.35],
    [Infinity, 0.37],
  ],
  MARRIED_FILING_JOINTLY: [
    [23850, 0.10],
    [96950, 0.12],
    [206700, 0.22],
    [394600, 0.24],
    [501050, 0.32],
    [751600, 0.35],
    [Infinity, 0.37],
  ],
  MARRIED_FILING_SEPARATELY: [
    [11925, 0.10],
    [48475, 0.12],
    [103350, 0.22],
    [197300, 0.24],
    [250525, 0.32],
    [375800, 0.35],
    [Infinity, 0.37],
  ],
  HEAD_OF_HOUSEHOLD: [
    [17000, 0.10],
    [64850, 0.12],
    [103350, 0.22],
    [197300, 0.24],
    [250500, 0.32],
    [626350, 0.35],
    [Infinity, 0.37],
  ],
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeProgressiveFederalTax(taxableIncome: number, filingStatus: FilingStatus): number {
  if (taxableIncome <= 0) return 0;
  const brackets = FEDERAL_BRACKETS_2025[filingStatus] ?? FEDERAL_BRACKETS_2025.SINGLE;
  // Whole cents times whole percent: exact, so half a cent is always rounded the same way.
  const income = Math.round(taxableIncome * 100);
  let prevLimit = 0;
  let hundredthsOfCent = 0;
  for (const [limit, rate] of brackets) {
    if (income <= prevLimit) break;
    hundredthsOfCent += (Math.min(income, limit * 100) - prevLimit) * Math.round(rate * 100);
    prevLimit = limit * 100;
  }
  return Math.floor((hundredthsOfCent + 50) / 100) / 100;
}

const TYPED_AMOUNTS = ['wagesSalariesTips', 'taxableInterest', 'ordinaryDividends', 'qualifiedDividends', 'businessIncome',
  'itemizedDeductions', 'totalCredits', 'totalWithholding', 'estimatedPayments'] as const;

export class TaxCalculationEngine {
  constructor(private readonly db: DbClient) {}

  async calculateFromCertifiedRecords(input: TaxCalculationInput) {
    const formType = input.formType || '1040';
    // Any other form (1120 for example) would otherwise be calculated with the brackets of a person.
    if (!['1040', '1120-S', '1065'].includes(formType)) throw Object.assign(new Error('This form is not calculated.'), { code: 'FORM_TYPE_UNSUPPORTED', status: 422 });
    const filingStatus = input.filingStatus as FilingStatus;
    // Text, an endless number or negative wages would otherwise be calculated and stored. Only a business can have a loss.
    for (const key of TYPED_AMOUNTS) {
      const amount: unknown = input[key];
      if (amount === undefined || amount === null) continue;
      if (typeof amount !== 'number' || !Number.isFinite(amount) || Math.abs(amount) > 1e12 || (amount < 0 && key !== 'businessIncome')) {
        throw Object.assign(new Error(`${key} must be an amount of money.`), { code: 'INVALID_TAX_AMOUNT', status: 400 });
      }
    }

    // The facts are read and the figures stored under one lock of the case. A fact certified in between would otherwise be
    // missing from a calculation that looks newer than it.
    return this.db.withTransaction((tx) => this.calculate(tx, input, formType, filingStatus));
  }

  private async calculate(tx: DbTransaction, input: TaxCalculationInput, formType: '1040' | '1120-S' | '1065', filingStatus: FilingStatus) {
    await requireReturnOpen(tx, input.tenantId, input.clientId, input.taxYear);
    const factsRes = await tx.query<{
      record_id: string;
      category: string;
      description: string;
      source_document_id: string | null;
      normalized_value: string;
      status: string;
    }>(
      `SELECT record_id, category, description, source_document_id, normalized_value::text, status
       FROM taxguard_reviewed_facts
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status = 'RECORDED'`,
      [input.tenantId, input.clientId, input.taxYear],
    );

    const lineage: Array<{ recordId: string; category: string; amount: number; sourceDocumentId?: string | null }> = [];
    const byCat: Record<string, number> = {};
    for (const f of factsRes.rows) {
      const val = Number(f.normalized_value || 0);
      byCat[f.category] = round2((byCat[f.category] || 0) + val);
      lineage.push({
        recordId: f.record_id,
        category: f.category,
        amount: val,
        sourceDocumentId: f.source_document_id,
      });
    }

    const wagesSalariesTips = round2(input.wagesSalariesTips ?? byCat.wages ?? 0);
    const taxableInterest = round2(input.taxableInterest ?? byCat.interest ?? 0);
    const ordinaryDividends = round2(input.ordinaryDividends ?? byCat.dividends ?? 0);
    const qualifiedDividends = round2(input.qualifiedDividends ?? 0);
    const businessIncome = round2(input.businessIncome ?? byCat.business_income ?? 0);
    const totalCredits = round2(input.totalCredits ?? byCat.credits ?? 0);
    const totalWithholding = round2(input.totalWithholding ?? byCat.withholding ?? 0);
    const estimatedPayments = round2(input.estimatedPayments ?? 0);
    const recordedDeductions = round2(input.itemizedDeductions ?? byCat.deductions ?? 0);


    if (formType === '1120-S' || formType === '1065') {
      // Pass-through entity return: from the posted entries of this year, as in the trial balance, if businessIncome is not
      // given. A reversed entry and its reversal both count, and so cancel. Drafts and other years never count.
      const pnlRes = await tx.query<{
        account_type: string;
        net_val: string;
      }>(
        `SELECT a.account_type,
                COALESCE(SUM(l.credit_amount - l.debit_amount) FILTER (WHERE e.entry_id IS NOT NULL), 0)::text AS net_val
         FROM taxguard_coa_accounts a
         LEFT JOIN taxguard_journal_lines l ON l.account_id = a.account_id
         LEFT JOIN taxguard_journal_entries e ON e.entry_id = l.entry_id AND e.status IN ('POSTED','REVERSED') AND e.tax_year = $3
         WHERE a.tenant_id = $1 AND a.client_id = $2 AND a.account_type IN ('REVENUE','EXPENSE')
         GROUP BY a.account_type`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      let grossReceipts = 0;
      let totalExpenses = 0;
      for (const r of pnlRes.rows) {
        if (r.account_type === 'REVENUE') grossReceipts = round2(Number(r.net_val || 0));
        if (r.account_type === 'EXPENSE') totalExpenses = round2(-Number(r.net_val || 0));
      }
      // The owner's own Schedule C facts are not the entity's income: only the ledger, or an explicit amount, is.
      const typedIncome = input.businessIncome ?? null;
      const ordinaryBusinessIncome = round2(typedIncome ?? grossReceipts - totalExpenses);
      const entityStatus: 'PROVISIONAL' | 'CALCULATED' = typedIncome === null ? 'CALCULATED' : 'PROVISIONAL';
      const rulePack = getTaxYearRulePack(input.taxYear);
      const payload = {
        taxYear: input.taxYear,
        formType,
        grossReceipts,
        totalExpenses,
        ordinaryBusinessIncome,
        qbiEligibleIncome: Math.max(0, ordinaryBusinessIncome),
        scheduleK1OrdinaryIncome: ordinaryBusinessIncome,
        calculationStatus: entityStatus,
        rulePackStatus: rulePack?.approvalStatus ?? 'RULE_SLOT_UNAPPROVED_PENDING_CPA',
        cpaApproved: Boolean(rulePack?.cpaApproved),
        blockingGapId: rulePack?.blockingGapId ?? 'R30',
        calculatedAt: new Date().toISOString(),
      };
      const schedules = { scheduleK: { ordinaryBusinessIncome }, scheduleM1: { bookIncome: ordinaryBusinessIncome, taxIncome: ordinaryBusinessIncome } };
      const calculationId = await this.save(tx, input, formType, 'ENTITY_PASS_THROUGH', payload, schedules, lineage, entityStatus,
        { ordinaryBusinessIncome, calculationStatus: entityStatus });
      return { calculationId, formType, calculation: payload, sourceLineage: lineage };
    }

    // Federal Form 1040 Calculation. Enforced through taxYearRuleRegistry: only 2025 has provisional rules (R7); 2026+ remain unapproved (R30).
    const rulePack = getTaxYearRulePack(input.taxYear);
    if (input.taxYear !== 2025 || !rulePack?.hasStandardDeductionReference) {
      throw Object.assign(new Error(`No verified Form 1040 rules for tax year ${input.taxYear}.`), {
        code: 'TAX_YEAR_UNSUPPORTED',
        status: 422,
        blockingGapId: rulePack?.blockingGapId ?? 'R30',
      });
    }
    // There is no default filing status: it changes the brackets and the deduction.
    if (!filingStatus) throw Object.assign(new Error('A filing status is required.'), { code: 'FILING_STATUS_REQUIRED', status: 400 });
    if (!Object.hasOwn(FEDERAL_BRACKETS_2025, filingStatus)) {
      throw Object.assign(new Error('Unknown filing status.'), { code: 'INVALID_FILING_STATUS', status: 400 });
    }
    const standardDeduction = STANDARD_DEDUCTION_CENTS_BY_YEAR[2025][filingStatus] / 100;
    const totalIncome = round2(wagesSalariesTips + taxableInterest + ordinaryDividends + businessIncome);

    // Self-Employment tax on Schedule C net profit (> $400)
    const netSeEarnings = businessIncome > 400 ? shareOfDollars(businessIncome, 9235, 10_000) : 0;
    const highIncome = filingStatus === 'MARRIED_FILING_JOINTLY' ? 250000 : filingStatus === 'MARRIED_FILING_SEPARATELY' ? 125000 : 200000;
    const ssCap = 176100;
    const remainingSsRoom = Math.max(0, ssCap - wagesSalariesTips);
    const ssTaxable = Math.min(netSeEarnings, remainingSsRoom);
    const seTax = shareOfCents(BigInt(toWholeCents(ssTaxable)) * 124n + BigInt(toWholeCents(netSeEarnings)) * 29n, 1, 1000) / 100;
    const seDeductionAdjustment = shareOfDollars(seTax, 1, 2);

    const adjustmentsToIncome = seDeductionAdjustment;
    const adjustedGrossIncome = round2(totalIncome - adjustmentsToIncome);

    const deductionType: 'STANDARD' | 'ITEMIZED' =
      recordedDeductions > standardDeduction ? 'ITEMIZED' : 'STANDARD';
    const deductionAmount = deductionType === 'ITEMIZED' ? recordedDeductions : standardDeduction;

    const preQbiTaxable = Math.max(0, round2(adjustedGrossIncome - deductionAmount));
    const qbiEligibleNet = Math.max(0, round2(businessIncome - seDeductionAdjustment));
    const qbiDeduction = shareOfDollars(Math.min(qbiEligibleNet, preQbiTaxable), 20, 100);

    const taxableIncome = Math.max(0, round2(preQbiTaxable - qbiDeduction));

    // Separate ordinary vs qualified dividend tax preference
    const qualDivPortion = Math.min(qualifiedDividends, taxableIncome);
    const ordinaryPortion = Math.max(0, round2(taxableIncome - qualDivPortion));
    const ordinaryIncomeTax = computeProgressiveFederalTax(ordinaryPortion, filingStatus);
    const qualDivTax = taxableIncome > 48350 ? shareOfDollars(qualDivPortion, 15, 100) : 0;

    const incomeTaxBeforeCredits = round2(ordinaryIncomeTax + qualDivTax);
    const taxAfterCredits = Math.max(0, round2(incomeTaxBeforeCredits - totalCredits));
    const totalFederalTax = round2(taxAfterCredits + seTax);

    const totalPayments = round2(totalWithholding + estimatedPayments);
    const netRefundOrAmountOwed = round2(totalPayments - totalFederalTax);

    // South Carolina SC-1040 deterministic estimate (one flat rate of 5.5 %, not confirmed by a CPA)
    const stateTaxLiability = shareOfDollars(taxableIncome, 55, 1000);
    const stateTaxDueOrRefund = round2(-stateTaxLiability);

    // A provisional result cannot satisfy Stage 9 or be approved.
    const provisionalReasons: string[] = [];
    if (TYPED_AMOUNTS.some((key) => input[key] !== undefined && input[key] !== null)) provisionalReasons.push('AMOUNTS_WITHOUT_CERTIFIED_EVIDENCE');
    if (qualifiedDividends > 0) provisionalReasons.push('QUALIFIED_DIVIDEND_RATES_NOT_VERIFIED');
    if (qbiDeduction > 0 && preQbiTaxable > (filingStatus === 'MARRIED_FILING_JOINTLY' ? 394600 : 197300)) provisionalReasons.push('QBI_WAGE_LIMIT_NOT_COMPUTED');
    // These two extra taxes on high incomes are not worked out here, so a result that may owe them is not finished.
    if (wagesSalariesTips + netSeEarnings > highIncome) provisionalReasons.push('ADDITIONAL_MEDICARE_TAX_NOT_COMPUTED');
    if (taxableInterest + ordinaryDividends > 0 && adjustedGrossIncome > highIncome) provisionalReasons.push('NET_INVESTMENT_INCOME_TAX_NOT_COMPUTED');
    // Schedule SE asks nothing when the net earnings (92.35 %) are below $400; the limit used above is on the profit itself.
    if (netSeEarnings > 0 && netSeEarnings < 400) provisionalReasons.push('SELF_EMPLOYMENT_THRESHOLD_NOT_VERIFIED');
    // A certified fact that no line below reads would silently be missing from the return.
    const unusedCategories = Object.keys(byCat).filter((category) => !CALCULATED_CATEGORIES.has(category)).sort();
    if (unusedCategories.length) provisionalReasons.push('CERTIFIED_FACTS_NOT_IN_CALCULATION');
    const calculationStatus: 'PROVISIONAL' | 'CALCULATED' = provisionalReasons.length ? 'PROVISIONAL' : 'CALCULATED';

    const calculation = {
      taxYear: input.taxYear,
      filingStatus,
      wagesSalariesTips,
      taxableInterest,
      ordinaryDividends,
      qualifiedDividends,
      businessIncome,
      totalIncome,
      adjustmentsToIncome,
      adjustedGrossIncome,
      deductionType,
      deductionAmount,
      qbiDeduction,
      taxableIncome,
      selfEmploymentTax: seTax,
      taxCalculated: totalFederalTax,
      totalCredits,
      totalWithholding,
      estimatedPayments,
      netRefundOrAmountOwed,
      stateTaxDueOrRefund,
      stateTaxIsEstimateOnly: true,
      provisionalReasons,
      unusedCategories,
      calculationStatus,
      rulePackStatus: rulePack.approvalStatus,
      cpaApproved: rulePack.cpaApproved,
      blockingGapId: rulePack.blockingGapId,
      calculatedAt: new Date().toISOString(),
    };

    const schedules = {
      schedule1: { businessIncome, seDeductionAdjustment },
      schedule2: { selfEmploymentTax: seTax },
      scheduleB: { taxableInterest, ordinaryDividends },
      scheduleC: { netProfitOrLoss: businessIncome },
      scheduleSC1040: { scTaxableIncome: taxableIncome, scTaxLiability: stateTaxLiability },
    };

    const calculationId = await this.save(tx, input, '1040', filingStatus, calculation, schedules, lineage, calculationStatus,
      { filingStatus, agi: adjustedGrossIncome, totalTax: totalFederalTax });

    return { calculationId, formType: '1040', calculation, schedules, sourceLineage: lineage };
  }

  /**
   * Stores the figures of any form: the caller holds the open case locked. Never keeps an older approval, and always
   * writes the audit entry with it. Gives the identifier of the stored row, which stays the same when a form is calculated again.
   */
  private async save(tx: DbTransaction, input: TaxCalculationInput, formType: '1040' | '1120-S' | '1065', filingStatus: string, payload: unknown, schedules: unknown,
    lineage: unknown[], status: 'PROVISIONAL' | 'CALCULATED', details: Record<string, unknown>): Promise<string> {
    // New figures need a new approval.
    await tx.query(
      `UPDATE taxguard_approvals SET status = 'RETURNED', row_version = row_version + 1
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status = 'APPROVED'`,
      [input.tenantId, input.clientId, input.taxYear],
    );
    const stored = await tx.query<{ calculation_id: string }>(
      `INSERT INTO taxguard_tax_calculations (
         calculation_id, tenant_id, client_id, engagement_id, tax_year, form_type, filing_status,
         payload_json, schedule_outputs, source_lineage, calculation_status, calculated_by, calculated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, $11, $12, clock_timestamp())
       ON CONFLICT (tenant_id, client_id, tax_year, form_type)
       DO UPDATE SET
         filing_status = $7, payload_json = $8::jsonb, schedule_outputs = $9::jsonb, source_lineage = $10::jsonb,
         calculation_status = $11, calculated_by = $12, calculated_at = clock_timestamp(), row_version = taxguard_tax_calculations.row_version + 1
       RETURNING calculation_id`,
      [newId('calc'), input.tenantId, input.clientId, input.engagementId ?? `eng_${input.taxYear}_${input.clientId}`, input.taxYear, formType, filingStatus,
        JSON.stringify(payload), JSON.stringify(schedules), JSON.stringify(lineage), status, input.actorUid],
    );
    const calculationId = stored.rows[0].calculation_id;
    await appendAuditLog(tx, { tenantId: input.tenantId, category: 'TAX_CALCULATION', action: `FORM_${formType.replace('-', '')}_CALCULATED`,
      actorUid: input.actorUid, actorRole: input.actorRole, clientId: input.clientId, targetId: calculationId, details: { taxYear: input.taxYear, ...details } });
    return calculationId;
  }

  async getLatestCalculation(tenantId: string, clientId: string, taxYear: number, formType = '1040') {
    const res = await this.db.query<{
      calculation_id: string;
      payload_json: Record<string, unknown>;
      schedule_outputs: Record<string, unknown>;
      source_lineage: unknown[];
      calculation_status: string;
      row_version: number;
    }>(
      `SELECT calculation_id, payload_json, schedule_outputs, source_lineage, calculation_status, row_version
       FROM taxguard_tax_calculations
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND form_type = $4
       LIMIT 1`,
      [tenantId, clientId, taxYear, formType],
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    return {
      calculationId: r.calculation_id,
      calculation: r.payload_json,
      schedules: r.schedule_outputs,
      sourceLineage: r.source_lineage,
      calculationStatus: r.calculation_status,
      rowVersion: r.row_version,
    };
  }
}
