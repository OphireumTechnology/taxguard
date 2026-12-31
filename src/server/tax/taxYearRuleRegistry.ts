/**
 * Tax-Year Rule Pack Registry (R7 / R30).
 *
 * Reuses `STANDARD_DEDUCTION_CENTS_BY_YEAR` as reference data only.
 * TaxGuard does NOT invent unverified tax brackets, wage bases, credit limits, or
 * filing-status thresholds. Any tax year without a complete, CPA-approved rule pack
 * stays explicitly marked unapproved and fails closed before calculation.
 */
import { STANDARD_DEDUCTION_CENTS_BY_YEAR, type DeductionStatus } from './federalStandardDeduction';

export type TaxRuleApprovalStatus =
  | 'REFERENCE_ONLY'
  | 'PROVISIONAL_PENDING_CPA_SIGN_OFF'
  | 'RULE_SLOT_UNAPPROVED_PENDING_CPA';

export interface TaxYearRulePackSlot {
  taxYear: number;
  approvalStatus: TaxRuleApprovalStatus;
  cpaApproved: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  hasStandardDeductionReference: boolean;
  standardDeductionCents: Readonly<Record<DeductionStatus, number>> | null;
  hasVerifiedBrackets: boolean;
  socialSecurityWageBaseCents: number | null;
  qualifiedDividendThresholdsCents: Readonly<Record<DeductionStatus, { zeroMax: number; fifteenMax: number }>> | null;
  hasCompleteRules: boolean;
  blockingGapId: 'R7' | 'R30' | null;
  authorityNote: string;
}

const REGISTRY: Readonly<Record<number, TaxYearRulePackSlot>> = Object.freeze({
  2024: Object.freeze({
    taxYear: 2024,
    approvalStatus: 'REFERENCE_ONLY',
    cpaApproved: false,
    approvedBy: null,
    approvedAt: null,
    hasStandardDeductionReference: Boolean(STANDARD_DEDUCTION_CENTS_BY_YEAR[2024]),
    standardDeductionCents: STANDARD_DEDUCTION_CENTS_BY_YEAR[2024] ?? null,
    hasVerifiedBrackets: false,
    socialSecurityWageBaseCents: null,
    qualifiedDividendThresholdsCents: null,
    hasCompleteRules: false,
    blockingGapId: 'R7',
    authorityNote: 'Standard deduction reference only (Rev. Proc. 2023-34). Full 2024 Form 1040 rules not registered.',
  }),
  2025: Object.freeze({
    taxYear: 2025,
    approvalStatus: 'PROVISIONAL_PENDING_CPA_SIGN_OFF',
    cpaApproved: false,
    approvedBy: null,
    approvedAt: null,
    hasStandardDeductionReference: Boolean(STANDARD_DEDUCTION_CENTS_BY_YEAR[2025]),
    standardDeductionCents: STANDARD_DEDUCTION_CENTS_BY_YEAR[2025] ?? null,
    hasVerifiedBrackets: false,
    socialSecurityWageBaseCents: null,
    qualifiedDividendThresholdsCents: null,
    hasCompleteRules: false,
    blockingGapId: 'R7',
    authorityNote: 'Provisional 2025 engine values exist in taxCalculationEngine.ts pending signed CPA review (R7). Note: qualified dividend threshold check requires filing-status review.',
  }),
  2026: Object.freeze({
    taxYear: 2026,
    approvalStatus: 'RULE_SLOT_UNAPPROVED_PENDING_CPA',
    cpaApproved: false,
    approvedBy: null,
    approvedAt: null,
    hasStandardDeductionReference: Boolean(STANDARD_DEDUCTION_CENTS_BY_YEAR[2026]),
    standardDeductionCents: STANDARD_DEDUCTION_CENTS_BY_YEAR[2026] ?? null,
    hasVerifiedBrackets: false,
    socialSecurityWageBaseCents: null,
    qualifiedDividendThresholdsCents: null,
    hasCompleteRules: false,
    blockingGapId: 'R30',
    authorityNote: '2026 slot reserved for CPA-supplied rules (R30). Standard deduction reference from IR-2025-103 only; brackets, wage base, and credit thresholds intentionally omitted until verified.',
  }),
});

export function getTaxYearRulePack(taxYear: number): TaxYearRulePackSlot | null {
  if (!Number.isInteger(taxYear)) return null;
  return Object.hasOwn(REGISTRY, taxYear) ? REGISTRY[taxYear] : null;
}

export function listRegisteredTaxYearSlots(): readonly TaxYearRulePackSlot[] {
  return Object.values(REGISTRY);
}

/**
 * Fail-closed gate for production or approved tax calculations.
 * Returns the verified rule pack only when CPA sign-off and complete rules are present.
 */
export function assertTaxYearRulesApproved(taxYear: number): TaxYearRulePackSlot {
  const slot = getTaxYearRulePack(taxYear);
  if (!slot || !slot.hasCompleteRules || !slot.cpaApproved) {
    throw Object.assign(
      new Error(`Tax year ${taxYear} rules are not complete and CPA-approved.`),
      {
        code: (!slot || slot.blockingGapId === 'R30') ? 'TAX_YEAR_RULES_PENDING_CPA' : 'TAX_YEAR_UNAPPROVED',
        status: 422,
        blockingGapId: slot?.blockingGapId ?? 'R30',
      },
    );
  }
  return slot;
}
