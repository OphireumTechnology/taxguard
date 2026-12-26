import { describe, expect, it } from 'vitest';
import {
  assertTaxYearRulesApproved,
  getTaxYearRulePack,
  listRegisteredTaxYearSlots,
} from '../server/tax/taxYearRuleRegistry';

describe('Tax-year rule pack registry (R7 / R30)', () => {
  it('registers 2024, 2025, and 2026 slots without inventing unverified brackets or caps', () => {
    const years = listRegisteredTaxYearSlots().map(s => s.taxYear);
    expect(years).toEqual([2024, 2025, 2026]);

    const y2025 = getTaxYearRulePack(2025)!;
    expect(y2025.approvalStatus).toBe('PROVISIONAL_PENDING_CPA_SIGN_OFF');
    expect(y2025.cpaApproved).toBe(false);
    expect(y2025.blockingGapId).toBe('R7');
    expect(y2025.hasStandardDeductionReference).toBe(true);

    const y2026 = getTaxYearRulePack(2026)!;
    expect(y2026.approvalStatus).toBe('RULE_SLOT_UNAPPROVED_PENDING_CPA');
    expect(y2026.cpaApproved).toBe(false);
    expect(y2026.hasCompleteRules).toBe(false);
    expect(y2026.hasVerifiedBrackets).toBe(false);
    expect(y2026.socialSecurityWageBaseCents).toBeNull();
    expect(y2026.qualifiedDividendThresholdsCents).toBeNull();
    expect(y2026.blockingGapId).toBe('R30');
  });

  it('rejects non-integer or unknown tax years cleanly', () => {
    expect(getTaxYearRulePack(2026.5)).toBeNull();
    expect(getTaxYearRulePack(1999)).toBeNull();
  });

  it('fails closed on assertTaxYearRulesApproved until complete CPA-approved rules exist', () => {
    for (const [year, expectedCode] of [[2025, 'TAX_YEAR_UNAPPROVED'], [2026, 'TAX_YEAR_RULES_PENDING_CPA'], [2027, 'TAX_YEAR_RULES_PENDING_CPA']] as const) {
      let caught: any;
      try {
        assertTaxYearRulesApproved(year);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeDefined();
      expect(caught.code).toBe(expectedCode);
      expect(caught.status).toBe(422);
    }
  });
});
