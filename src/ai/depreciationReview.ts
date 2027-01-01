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

/** Approval is of the reference comparison only. Re-bind each claimed fact to actual
 * selected evidence pins at both advisory creation and decision time. Legacy results
 * that only counted selected documents remain displayable, but cannot be approved. */
export function depreciationProposalApproval(
  d: Readonly<Record<string, unknown>>, year: number, pins: readonly unknown[],
): boolean {
  if (!Array.isArray(pins)) return false;
  const comparison = depreciationComparison(d, year, pins.length);
  if (!comparison || d.reference_only !== true || d.return_use !== 'BLOCKED' ||
      d.facts_verified !== false || d.rule_set_approved !== false || d.position_approved !== false ||
      d.election_applied !== false || d.engine_execution_verified !== false ||
      !Array.isArray(d.missing_facts) || d.missing_facts.length ||
      !Array.isArray(d.facts_without_evidence) || d.facts_without_evidence.length ||
      !Array.isArray(d.comparison_review_blockers) || d.comparison_review_blockers.length) return false;
  const record = (x: unknown): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x));
  const validPin = (x: unknown): x is Record<string, unknown> => record(x) &&
    typeof x.source_id === 'string' && x.source_id.length > 0 &&
    typeof x.document_record_id === 'string' && x.document_record_id.length > 0 &&
    typeof x.document_version === 'number' && Number.isSafeInteger(x.document_version) && x.document_version > 0 &&
    typeof x.source_hash === 'string' && x.source_hash.length > 0;
  if (!Array.from(pins).every(validPin)) return false;
  const actual = new Map<string, Record<string, unknown>>();
  for (const p of pins) {
    if (!validPin(p) || actual.has(p.source_id as string)) return false;
    actual.set(p.source_id as string, p);
  }
  const matches = (p: unknown, id: string) => {
    const expected = actual.get(id);
    return Boolean(expected && validPin(p) && p.source_id === id &&
      p.document_record_id === expected.document_record_id && p.document_version === expected.document_version &&
      p.source_hash === expected.source_hash);
  };
  const fields = ['cost_basis_cents', 'recovery_period_years', 'placed_in_service', 'depreciable_basis_cents',
    'full_calendar_year', 'half_year_convention', 'gds_200_eligible', 'held_at_year_end'];
  const use = d.business_use_bps;
  if (use !== null) {
    if (typeof use !== 'number' || !Number.isSafeInteger(use) || use < 0 || use > 10000) return false;
    const allocated = Number((BigInt(comparison.basis) * BigInt(use) + 5000n) / 10000n);
    if (d.business_basis_cents !== allocated || comparison.adjusted > allocated) return false;
    fields.push('business_use_bps');
  } else if (d.business_basis_cents !== null) return false;
  const rows = d.fact_evidence;
  if (!Array.isArray(rows) || rows.length !== fields.length) return false;
  const seen = new Set<string>();
  for (const row of rows) {
    if (!record(row) || typeof row.field !== 'string' || !fields.includes(row.field) || seen.has(row.field) ||
        !Array.isArray(row.evidence_source_ids) || !row.evidence_source_ids.length || row.evidence_source_ids.length > 50 ||
        !Array.isArray(row.evidence_pins) || row.evidence_pins.length !== row.evidence_source_ids.length) return false;
    const ids = Array.from(row.evidence_source_ids);
    if (ids.some(id => typeof id !== 'string') || new Set(ids).size !== ids.length) return false;
    const rowPins = row.evidence_pins;
    if (!ids.every((id, index) => typeof id === 'string' && matches(rowPins[index], id))) return false;
    seen.add(row.field);
  }
  const reference = d.reference_calculation;
  if (!record(reference) || reference.algorithm !== 'A24_FIRST_YEAR_HY_REFERENCE_V1' || reference.tax_year !== year ||
      reference.adjusted_basis_cents !== comparison.adjusted || reference.straight_line_divisor !== 10 ||
      reference.declining_balance_200_divisor !== 5) return false;
  const engine = d.engine_reference;
  if (engine === null) return d.reconciliation === 'NOT_PROVIDED' && d.screening_minus_engine_cents === null;
  const deltas = d.screening_minus_engine_cents;
  return record(engine) && typeof engine.source_id === 'string' && matches(engine.evidence_pin, engine.source_id) &&
    engine.basis === 'FIRST_YEAR_HY_ADJUSTED_BASIS' && engine.straight_line_cents === comparison.straight &&
    engine.declining_balance_200_cents === comparison.declining && d.reconciliation === 'MATCH' &&
    record(deltas) && deltas.straight_line_cents === 0 && deltas.declining_balance_200_cents === 0;
}
