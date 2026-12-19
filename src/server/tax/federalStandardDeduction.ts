/**
 * Basic federal standard deduction in integer cents, without the additions for age or blindness.
 * 2024: Rev. Proc. 2023-34. 2025: as raised by Public Law 119-21 (signed 4 July 2025). 2026: IRS release IR-2025-103.
 * Reference values only: a licensed professional verifies them before they are used on a return.
 */
export type DeductionStatus = 'SINGLE' | 'MARRIED_FILING_JOINTLY' | 'MARRIED_FILING_SEPARATELY' | 'HEAD_OF_HOUSEHOLD';

const table = (single: number, joint: number, head: number): Readonly<Record<DeductionStatus, number>> => Object.freeze({
  SINGLE: single, MARRIED_FILING_SEPARATELY: single, MARRIED_FILING_JOINTLY: joint, HEAD_OF_HOUSEHOLD: head,
});

export const STANDARD_DEDUCTION_CENTS_BY_YEAR: Readonly<Record<number, Readonly<Record<DeductionStatus, number>>>> = Object.freeze({
  2024: table(1_460_000, 2_920_000, 2_190_000),
  2025: table(1_575_000, 3_150_000, 2_362_500),
  2026: table(1_610_000, 3_220_000, 2_415_000),
});
