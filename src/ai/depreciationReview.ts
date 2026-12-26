// Recheck stored results at decision time, including advisories created before this gate.
export function depreciationComparison(d: Readonly<Record<string, unknown>>, year: number, pins: number) {
  const basis = d?.cost_basis_cents;
  const adjusted = d?.depreciable_basis_cents;
  const date = d?.placed_in_service;
  const options = d?.first_year_options;
  if (year !== 2025 || d?.tax_year !== year || d.recovery_period_years !== 5 || !(pins > 0) ||
      d.election_authorized !== false || d.filing_authorized !== false || d.eligibility_verified !== false ||
      !Array.isArray(d.issues) || d.issues.length || d.full_calendar_year !== true ||
      d.half_year_convention !== true || d.gds_200_eligible !== true || d.held_at_year_end !== true ||
      typeof basis !== 'number' || !Number.isSafeInteger(basis) ||
      typeof adjusted !== 'number' || !Number.isSafeInteger(adjusted) || adjusted < 0 || adjusted > basis ||
      typeof date !== 'string' || !/^2025-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      !options || typeof options !== 'object' || Array.isArray(options)) return null;
  const result = options as Record<string, unknown>;
  const straight = Number((BigInt(adjusted) + 5n) / 10n);
  const declining = Number((BigInt(adjusted) + 2n) / 5n);
  if (result.straight_line_cents !== straight || result.declining_balance_200_cents !== declining ||
      d.annual_straight_line_cents !== Number((BigInt(basis) + 2n) / 5n) ||
      result.calculation_reference !== 'IRS Pub. 946 (2025), chapter 4, Example 1, first year') return null;
  return { basis, adjusted, date, straight, declining, reference: result.calculation_reference };
}
