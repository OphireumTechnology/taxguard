// Regular 2025 calendar-year individual worksheet. Tax inputs are net of applicable credits.
export function estimateTax(p: Readonly<Record<string, unknown>>, year: number) {
  const gaps: string[] = [];
  function cents(key: string) {
    const v = p[key];
    if (v === undefined || v === null) {
      gaps.push(key);
      return null;
    }
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || (v < 0 && key !== 'prior_year_agi_cents'))
      throw new RangeError(key);
    return v;
  }
  const current = cents('projected_current_tax_cents');
  const prior = cents('prior_year_tax_cents');
  const agi = cents('prior_year_agi_cents');
  const withheld = cents('expected_withholding_cents');
  const paid = cents('estimated_payments_cents');
  const status = typeof p.filing_status === 'string' ? p.filing_status.trim().toUpperCase() : '';
  if (!['SINGLE', 'MFJ', 'MFS', 'HOH', 'QSS'].includes(status)) gaps.push('filing_status');
  if (year !== 2025) gaps.push('unsupported_year');
  if (p.regular_individual_rules !== true) gaps.push('regular_individual_rules');
  if (p.full_prior_return !== true) gaps.push('full_prior_return');
  const inputs = { projected_current_tax_cents: current, prior_year_tax_cents: prior, prior_year_agi_cents: agi,
    expected_withholding_cents: withheld, estimated_payments_cents: paid, filing_status: status,
    regular_individual_rules: p.regular_individual_rules === true, full_prior_return: p.full_prior_return === true };
  if (gaps.length || current === null || prior === null || agi === null || withheld === null || paid === null)
    return { inputs, gaps, proposal: null };
  const percent = agi > (status === 'MFS' ? 7500000 : 15000000) ? 110 : 100;
  const rounded = (amount: number, pct: number) => Number((BigInt(amount) * BigInt(pct) + 50n) / 100n);
  const target = Math.min(rounded(current, 90), rounded(prior, percent));
  const required = current - withheld < 100000 ? 0 : Math.max(0, target - withheld);
  // Allocate cents early. Apply prior payments oldest first for planning only.
  let credit = paid;
  const installments = [1, 2, 3, 4].map(period => {
    const scheduled = Math.floor(required / 4) + Number(period <= required % 4);
    const applied = Math.min(scheduled, credit);
    credit -= applied;
    return { period, scheduled_cents: scheduled, applied_cents: applied, remaining_cents: scheduled - applied };
  });
  return { inputs, gaps, proposal: { prior_percent: percent, safe_harbor_target_cents: target,
    remaining_due_cents: Math.max(0, required - paid), unapplied_cents: credit, installments } };
}

export function validEstimate(d: Readonly<Record<string, unknown>>, year: number, pins: number) {
  if (!(pins > 0) || d?.tax_year !== year || d.payment_authorized !== false || d.filing_authorized !== false ||
      !Array.isArray(d.gaps) || d.gaps.length) return false;
  try {
    const { proposal } = estimateTax(d, year);
    if (!proposal || !Array.isArray(d.installments) || d.installments.length !== 4) return false;
    const rows = d.installments;
    return proposal.safe_harbor_target_cents === d.safe_harbor_target_cents &&
      proposal.prior_percent === d.prior_percent && proposal.remaining_due_cents === d.remaining_due_cents &&
      proposal.unapplied_cents === d.unapplied_cents && proposal.installments.every((row, i) =>
        Object.entries(row).every(([key, value]) => rows[i]?.[key] === value));
  } catch { return false; }
}
