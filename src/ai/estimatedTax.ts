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
  for (const key of ['regular_individual_rules', 'full_prior_return']) {
    if (p[key] !== undefined && p[key] !== null && typeof p[key] !== 'boolean') throw new RangeError(key);
  }
  if (p.filing_status !== undefined && p.filing_status !== null && typeof p.filing_status !== 'string')
    throw new RangeError('filing_status');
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
  const rounded = (amount: number, pct: number) => (BigInt(amount) * BigInt(pct) + 50n) / 100n;
  const currentTarget = rounded(current, 90), priorTarget = rounded(prior, percent);
  // The minimum fits because the current-year factor is at most 100%. Do not
  // convert an out-of-range prior-year intermediate before comparing it.
  const target = Number(currentTarget < priorTarget ? currentTarget : priorTarget);
  const required = current - withheld < 100000 ? 0 : Math.max(0, target - withheld);
  // Allocate cents early. Apply prior payments oldest first for planning only.
  let credit = paid;
  const installments = [1, 2, 3, 4].map(period => {
    const scheduled = Number(BigInt(required) / 4n) + Number(BigInt(period) <= BigInt(required) % 4n);
    const applied = Math.min(scheduled, credit);
    credit -= applied;
    return { period, scheduled_cents: scheduled, applied_cents: applied, remaining_cents: scheduled - applied };
  });
  return { inputs, gaps, proposal: { prior_percent: percent, safe_harbor_target_cents: target,
    remaining_due_cents: Math.max(0, required - paid), unapplied_cents: credit, installments } };
}

// Scope and provenance are bound by the production dispatcher, not by the caller.
// Source pins prove selected document identity/version, not that reported facts are true.
export type EstimatePin = { source_id: string; document_record_id: string; document_version: number; source_hash: string };
const FACT_FIELDS = ['projected_current_tax_cents', 'prior_year_tax_cents', 'prior_year_agi_cents',
  'expected_withholding_cents', 'estimated_payments_cents', 'filing_status', 'regular_individual_rules', 'full_prior_return'] as const;
type Field = typeof FACT_FIELDS[number];
export const ESTIMATE_REFERENCE = 'A26_REGULAR_2025_REFERENCE_V1';
export const ESTIMATE_ASSUMPTIONS = 'Regular 2025 calendar-year individual reference only; reported projected tax net of applicable credits; even withholding; reported payments credited oldest first for planning, not actual payment timing or penalty determination.';
export class EstimateEvidenceError extends Error {
  constructor(readonly code: string, readonly status: 400 | 403) { super(code); }
}
const invalid = (code = 'ESTIMATE_INVALID_EVIDENCE'): never => { throw new EstimateEvidenceError(code, 400); };
function plain(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) &&
    (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
}
const pinOf = (p: EstimatePin) => ({ source_id: p.source_id, document_record_id: p.document_record_id,
  document_version: p.document_version, source_hash: p.source_hash });
const textOrder = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) &&
    a.length === b.length && Array.from(a).every((x, i) => equal(x, b[i]));
  if (!plain(a) || !plain(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.prototype.hasOwnProperty.call(b, k) && equal(a[k], b[k]));
}
function known(payload: Readonly<Record<string, unknown>>, field: Field) {
  const v = payload[field];
  if (field === 'filing_status') return typeof v === 'string' && ['SINGLE', 'MFJ', 'MFS', 'HOH', 'QSS'].includes(v.trim().toUpperCase());
  if (field === 'regular_individual_rules' || field === 'full_prior_return') return typeof v === 'boolean';
  return typeof v === 'number' && Number.isSafeInteger(v);
}
export function estimateEvidence(payload: Readonly<Record<string, unknown>>, year: number, pins: readonly EstimatePin[]) {
  const selected = new Map(pins.map(p => [p.source_id, pinOf(p)]));
  function source(id: unknown): string {
    if (typeof id !== 'string' || !id.trim()) return invalid();
    if (!selected.has(id)) throw new EstimateEvidenceError('ESTIMATE_SOURCE_NOT_SELECTED', 403);
    return id;
  }
  const raw = payload.estimate_fact_evidence;
  const linked = new Map<Field, string[]>();
  if (raw !== undefined) {
    if (!plain(raw)) return invalid();
    for (const [key, value] of Object.entries(raw)) {
      const field = FACT_FIELDS.find(f => f === key);
      const ids = typeof value === 'string' ? [value] : value;
      if (!field || !known(payload, field) || !Array.isArray(ids) || ids.length > 50 ||
          Array.from(ids).some(id => typeof id !== 'string')) return invalid();
      linked.set(field, [...new Set(Array.from(ids).map(source))].sort(textOrder));
    }
  }
  const facts = FACT_FIELDS.filter(f => known(payload, f)).map(field => ({
    field, evidence_source_ids: linked.get(field) ?? [], evidence_pins: (linked.get(field) ?? []).map(id => selected.get(id)!),
  }));
  const unlinked = facts.filter(f => !f.evidence_source_ids.length).map(f => f.field);
  const absent = FACT_FIELDS.filter(f => !known(payload, f));
  const seen = new Set<string>(), seenRecords = new Set<string>(), seenHashes = new Set<string>();
  let total = 0n;
  const receiptInput = payload.payment_receipts;
  if (receiptInput !== undefined && !Array.isArray(receiptInput)) return invalid('ESTIMATE_INVALID_RECEIPTS');
  if (Array.isArray(receiptInput) && receiptInput.length > 100) return invalid('ESTIMATE_INVALID_RECEIPTS');
  const receipts = receiptInput === undefined ? null : Array.from(receiptInput as unknown[]).map(row => {
    if (!plain(row) || row.tax_year !== year || typeof row.amount_cents !== 'number' ||
        !Number.isSafeInteger(row.amount_cents) || row.amount_cents <= 0) return invalid('ESTIMATE_INVALID_RECEIPT');
    const id = source(row.source_id);
    const pin = selected.get(id)!;
    // Different source IDs can point at the same record or exact duplicate bytes.
    // Reject rather than credit the same reported receipt more than once.
    if (seen.has(id) || seenRecords.has(pin.document_record_id) || seenHashes.has(pin.source_hash))
      return invalid('ESTIMATE_DUPLICATE_RECEIPT');
    seen.add(id); seenRecords.add(pin.document_record_id); seenHashes.add(pin.source_hash);
    const given: unknown = row.payment_date ?? null;
    const date = typeof given === 'string' ? given : null;
    if (given !== null && (date === null || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date))
      return invalid('ESTIMATE_INVALID_PAYMENT_DATE');
    total += BigInt(row.amount_cents);
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) return invalid('ESTIMATE_INVALID_RECEIPT_TOTAL');
    return { source_id: id, tax_year: year, amount_cents: row.amount_cents, payment_date: date, evidence_pin: pin };
  }).sort((a, b) => textOrder(a.source_id, b.source_id));
  const receiptTotal = receipts === null ? null : Number(total);
  const reported = known(payload, 'estimated_payments_cents') ? payload.estimated_payments_cents as number : null;
  const difference = receiptTotal === null || reported === null ? null : receiptTotal - reported;
  const missingDates = (receipts ?? []).filter(r => r.payment_date === null).map(r => r.source_id);
  const blockers = [
    ...(!selected.size ? ['supporting_evidence'] : []),
    ...(unlinked.length ? ['estimate_fact_evidence_required'] : []),
    ...(receipts === null ? ['payment_receipts_required'] : []),
    ...(difference !== null && difference !== 0 ? ['payment_receipt_mismatch'] : []),
    ...(missingDates.length ? ['payment_receipt_dates_required'] : []),
  ];
  const sources = [...new Set([...facts.flatMap(f => f.evidence_source_ids), ...(receipts ?? []).map(r => r.source_id)])].sort(textOrder);
  return { facts, absent, unlinked, receipts, receiptTotal, difference, missingDates, blockers, sources };
}
export function estimateEvidenceProjection(e: ReturnType<typeof estimateEvidence>) {
  return { fact_evidence: e.facts, missing_estimate_facts: e.absent, estimate_facts_without_evidence: e.unlinked,
    payment_receipts: e.receipts, receipt_total_cents: e.receiptTotal, receipt_minus_reported_cents: e.difference,
    receipts_without_payment_date: e.missingDates, evidence_review_blockers: e.blockers,
    calculation_reference: ESTIMATE_REFERENCE, assumptions: ESTIMATE_ASSUMPTIONS, facts_verified: false,
    payment_timing_verified: false, rule_set_approved: false, penalty_determined: false, return_use: 'BLOCKED' };
}

/** Verify the exact persisted reference arithmetic and all selected evidence pins again at review. */
export function validEstimate(d: Readonly<Record<string, unknown>>, year: number, pins: readonly EstimatePin[]) {
  if (!Array.isArray(pins) || !pins.length || d?.tax_year !== year || d.payment_authorized !== false ||
      d.filing_authorized !== false || !Array.isArray(d.gaps) || d.gaps.length) return false;
  try {
    const { proposal } = estimateTax(d, year);
    if (!proposal || !Array.isArray(d.fact_evidence) || !Array.isArray(d.payment_receipts)) return false;
    const links: Record<string, unknown> = Object.create(null);
    for (const row of d.fact_evidence) {
      if (!plain(row) || typeof row.field !== 'string' || Object.prototype.hasOwnProperty.call(links, row.field)) return false;
      links[row.field] = row.evidence_source_ids;
    }
    const evidence = estimateEvidence({ ...d, estimate_fact_evidence: links }, year, pins);
    if (evidence.blockers.length || evidence.absent.length || evidence.unlinked.length || evidence.difference !== 0)
      return false;
    const expected = estimateEvidenceProjection(evidence);
    if (!Object.entries(expected).every(([key, value]) => equal(value, d[key]))) return false;
    const rows = proposal.installments;
    const uniform = rows.every(r => r.remaining_cents === rows[0].remaining_cents) ? rows[0].remaining_cents : null;
    return proposal.safe_harbor_target_cents === d.safe_harbor_target_cents &&
      proposal.prior_percent === d.prior_percent && proposal.remaining_due_cents === d.remaining_due_cents &&
      proposal.unapplied_cents === d.unapplied_cents && uniform === d.quarterly_installment_cents &&
      equal(proposal.installments, d.installments);
  } catch { return false; }
}
