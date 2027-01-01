/**
 * A28 reconciles reported arithmetic and versioned document references. The
 * actual approved rule-set replay belongs to TaxEngineStore.verifyReturn.
 * No document selection or matching numbers establishes tax correctness.
 */
import { canonical } from './planningComparison';

type Pin = { source_id: string; document_record_id: string; document_version: number; source_hash: string };
type Data = Readonly<Record<string, unknown>>;
export class CalculationEvidenceError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}
function fail(code: string, status = 400): never { throw new CalculationEvidenceError(code, status); }
function object(value: unknown, keys: readonly string[], code: string): Data {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.includes(k))) fail(code);
  return value as Data;
}
function cents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) fail('CALC_VERIFICATION_INVALID_INPUTS');
  return value;
}
function ref(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(value)) fail('CALC_INVALID_REFERENCE');
  return value;
}
const totalKeys = ['computed_total_tax_cents', 'total_payments_and_credits_cents', 'balance_due_cents', 'refund_cents'] as const;
const contextKeys = ['source_id', 'snapshot_source_id', 'engine_version', 'rule_set_id', 'calculation_ref', 'snapshot_ref', 'tax_year'];
const outputKeys = [...contextKeys, ...totalKeys];

export function reconcileCalculation(payload: Data, year: number, evidence: readonly Pin[]) {
  if (!Number.isInteger(year) || year < 2000 || year > 2200) fail('CALC_EVIDENCE_YEAR_MISMATCH');
  const gaps: string[] = [];
  const missingEvidence: string[] = [];
  const discrepancies: string[] = [];
  const used = new Map<string, Pin>();
  function source(value: unknown, error: string): Pin {
    if (typeof value !== 'string' || !value.trim()) fail(error, 403);
    const pin = evidence.find(p => p.source_id === value);
    if (!pin) fail(error, 403);
    if (typeof pin.document_record_id !== 'string' || !pin.document_record_id ||
        !Number.isSafeInteger(pin.document_version) || pin.document_version < 1 ||
        typeof pin.source_hash !== 'string' || !/^[0-9a-f]{64}$/i.test(pin.source_hash)) fail('CALC_INVALID_EVIDENCE_PIN');
    const normalized = { source_id: pin.source_id, document_record_id: pin.document_record_id,
      document_version: pin.document_version, source_hash: pin.source_hash };
    used.set(pin.source_id, normalized);
    return normalized;
  }
  function distinct(a: Pin, b: Pin) {
    if (a.source_id === b.source_id || a.document_record_id === b.document_record_id ||
        a.source_hash.toLowerCase() === b.source_hash.toLowerCase()) fail('CALC_EVIDENCE_NOT_DISTINCT', 400);
  }
  function reference(key: string) {
    if (payload[key] === undefined) { gaps.push(key); return null; }
    return ref(payload[key]);
  }
  function reported(key: string) {
    if (payload[key] === undefined) { gaps.push(key); return null; }
    return cents(payload[key]);
  }
  const snapshot = reference('snapshot_source_id');
  const snapshotPin = snapshot === null ? null : source(snapshot, 'CALC_SNAPSHOT_OUT_OF_SCOPE');
  const engine = reference('engine_version');
  const rules = reference('rule_set_id');
  const tax = cents(payload.computed_total_tax_cents);
  const paid = cents(payload.total_payments_and_credits_cents);
  const due = reported('reported_balance_due_cents');
  const refund = reported('reported_refund_cents');
  const expectedDue = Math.max(0, tax - paid);
  const expectedRefund = Math.max(0, paid - tax);
  if (due !== null && due !== expectedDue) discrepancies.push('balance_due');
  if (refund !== null && refund !== expectedRefund) discrepancies.push('refund');
  const expected = { computed_total_tax_cents: tax, total_payments_and_credits_cents: paid,
    balance_due_cents: expectedDue, refund_cents: expectedRefund };

  function reconcile(key: string, total: number) {
    const items = payload[key];
    if (items === undefined) { gaps.push(key); return { lines: null, sum: null }; }
    if (!Array.isArray(items) || !items.length || items.length > 256) fail('CALC_INVALID_COMPONENTS');
    const lines: number[] = [];
    let sum = 0;
    for (const item of items) {
      const line = cents(item);
      sum = cents(sum + line);
      lines.push(line);
    }
    if (sum !== total) discrepancies.push(key);
    return { lines, sum };
  }
  const taxLines = reconcile('tax_components_cents', tax);
  const paymentLines = reconcile('payment_components_cents', paid);
  const links = payload.calculation_evidence === undefined ? {} :
    object(payload.calculation_evidence, ['tax_year', 'snapshot_ref', 'primary_output', 'tax_component_evidence', 'payment_component_evidence'],
      'CALC_INVALID_EVIDENCE');
  if (links.tax_year === undefined) missingEvidence.push('tax_year');
  else if (links.tax_year !== year) fail('CALC_EVIDENCE_YEAR_MISMATCH');
  const snapshotRef = links.snapshot_ref === undefined ? null : ref(links.snapshot_ref);
  if (!snapshotRef) missingEvidence.push('snapshot_ref');

  function output(raw: unknown, kind: 'primary_output' | 'comparison_output') {
    const row = object(raw, outputKeys, kind === 'comparison_output' ? 'CALC_INVALID_COMPARISON' : 'CALC_INVALID_PRIMARY_OUTPUT');
    const pin = source(row.source_id, kind === 'comparison_output' ? 'CALC_COMPARISON_OUT_OF_SCOPE' : 'CALC_PRIMARY_OUT_OF_SCOPE');
    if (pin.source_id === snapshot) fail(kind === 'comparison_output' ? 'CALC_COMPARISON_OUT_OF_SCOPE' : 'CALC_PRIMARY_OUT_OF_SCOPE', 403);
    if (snapshotPin) distinct(snapshotPin, pin);
    if (!snapshot || !engine || !rules || row.snapshot_source_id !== snapshot ||
        row.engine_version !== engine || row.rule_set_id !== rules) fail('CALC_COMPARISON_CONTEXT_MISMATCH');
    const calculationRef = row.calculation_ref === undefined ? null : ref(row.calculation_ref);
    if (calculationRef === null) missingEvidence.push(kind + '.calculation_ref');
    if (row.tax_year === undefined) missingEvidence.push(kind + '.tax_year');
    else if (row.tax_year !== year) fail('CALC_EVIDENCE_YEAR_MISMATCH');
    const reportedSnapshot = row.snapshot_ref === undefined ? null : ref(row.snapshot_ref);
    if (reportedSnapshot === null) missingEvidence.push(kind + '.snapshot_ref');
    else if (!snapshotRef || reportedSnapshot !== snapshotRef) fail('CALC_COMPARISON_CONTEXT_MISMATCH');
    const values = { computed_total_tax_cents: cents(row.computed_total_tax_cents),
      total_payments_and_credits_cents: cents(row.total_payments_and_credits_cents),
      balance_due_cents: cents(row.balance_due_cents), refund_cents: cents(row.refund_cents) };
    const variances: Record<string, number> = {};
    for (const key of totalKeys) {
      variances[key] = values[key] - expected[key];
      if (variances[key] !== 0) discrepancies.push(kind + '.' + key);
    }
    return { pin, variances, facts: { source_id: pin.source_id, snapshot_source_id: snapshot, engine_version: engine,
      rule_set_id: rules, calculation_ref: calculationRef, snapshot_ref: reportedSnapshot,
      tax_year: row.tax_year === undefined ? null : year, ...values } };
  }
  const primary = links.primary_output === undefined ? null : output(links.primary_output, 'primary_output');
  if (!primary) missingEvidence.push('primary_output');
  const comparison = payload.comparison_output === undefined ? null : output(payload.comparison_output, 'comparison_output');
  if (!comparison) missingEvidence.push('comparison_output');
  if (primary && comparison) {
    distinct(primary.pin, comparison.pin);
    if (primary.facts.calculation_ref && comparison.facts.calculation_ref &&
        primary.facts.calculation_ref.toLowerCase() === comparison.facts.calculation_ref.toLowerCase())
      fail('CALC_DUPLICATE_CALCULATION_REFERENCE');
  }

  const componentIds = new Set<string>();
  function bindComponents(key: 'tax_component_evidence' | 'payment_component_evidence', lines: number[] | null) {
    const raw = links[key];
    if (raw === undefined) {
      missingEvidence.push(key);
      return [];
    }
    if (!Array.isArray(raw) || raw.length > 256) fail('CALC_INVALID_COMPONENT_EVIDENCE');
    const indexes = new Set<number>();
    const rows: { component_index: number; component_id: string; amount_cents: number; source_id: string }[] = [];
    for (const item of raw) {
      const row = object(item, ['component_index', 'component_id', 'amount_cents', 'source_id'], 'CALC_INVALID_COMPONENT_EVIDENCE');
      const index = row.component_index;
      const componentId = ref(row.component_id);
      if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= 256 ||
          (lines !== null && index >= lines.length) || indexes.has(index) || componentIds.has(componentId.toLowerCase()))
        fail('CALC_INVALID_COMPONENT_EVIDENCE');
      indexes.add(index);
      componentIds.add(componentId.toLowerCase());
      const amount = cents(row.amount_cents);
      const pin = source(row.source_id, 'CALC_COMPONENT_OUT_OF_SCOPE');
      if (lines !== null && amount !== lines[index]) discrepancies.push(key + '[' + index + '].amount_cents');
      rows.push({ component_index: index, component_id: componentId, amount_cents: amount, source_id: pin.source_id });
    }
    if (lines === null || rows.length !== lines.length) missingEvidence.push(key);
    return rows.sort((a, b) => a.component_index - b.component_index);
  }
  const taxLinks = bindComponents('tax_component_evidence', taxLines.lines);
  const paymentLinks = bindComponents('payment_component_evidence', paymentLines.lines);
  const pins = [...used.values()].sort((a, b) => a.source_id.localeCompare(b.source_id));
  const mismatch = discrepancies.length > 0;
  const arithmeticComplete = !mismatch && gaps.length === 0;
  const complete = arithmeticComplete && missingEvidence.length === 0;
  const shownDiscrepancies = discrepancies.slice(0, 8).join(', ') +
    (discrepancies.length > 8 ? ' and ' + (discrepancies.length - 8) + ' more (see structured details)' : '');
  const summary = 'Reported tax ' + tax + ', payments/credits ' + paid +
    ', expected due ' + expectedDue + ', expected refund ' + expectedRefund + ' cents. ' +
    (mismatch ? 'Calculation discrepancies in ' + shownDiscrepancies + '.' :
      complete ? 'Reported component amounts and both evidence-linked outputs agree; actual engine replay and approval remain unverified.' :
        'Incomplete verification. ' + (gaps.length ? 'Supply ' + gaps.join(', ') + '. ' : '') +
          (missingEvidence.length ? 'Missing evidence: ' + missingEvidence.join(', ') + '. ' : '') +
          'Reviewer confirmation and actual engine replay required.');
  return {
    summary, mismatch, complete, sources: pins.map(p => p.source_id),
    data: {
      tax_year: year,
      verified_tie_out: due === expectedDue && refund === expectedRefund,
      components_and_balances_match: arithmeticComplete,
      evidence_linked_comparison_match: complete,
      verification_status: mismatch ? 'MISMATCH' : complete ? 'REPORTED_EVIDENCE_MATCH' : arithmeticComplete ? 'ARITHMETIC_ONLY' : 'INCOMPLETE',
      engine_replayed: false, snapshot_approval_verified: false, rule_set_approved: false,
      filing_authorized: false, return_use: 'BLOCKED',
      snapshot_source_id: snapshot, engine_version: engine, rule_set_id: rules,
      comparison_source_id: comparison?.pin.source_id ?? null,
      comparison_minus_expected_cents: comparison?.variances ?? null,
      primary_minus_expected_cents: primary?.variances ?? null,
      missing_inputs: gaps, missing_evidence: missingEvidence, discrepancies,
      tax_component_sum_cents: taxLines.sum, payment_component_sum_cents: paymentLines.sum,
      computed_total_tax_cents: tax, total_payments_and_credits_cents: paid,
      reported_balance_due_cents: due, reported_refund_cents: refund,
      expected_balance_due_cents: expectedDue, expected_refund_cents: expectedRefund,
      tax_components_cents: taxLines.lines, payment_components_cents: paymentLines.lines,
      calculation_evidence: { tax_year: links.tax_year === undefined ? null : year, snapshot_ref: snapshotRef,
        primary_output: primary?.facts ?? null, comparison_output: comparison?.facts ?? null,
        tax_component_evidence: taxLinks, payment_component_evidence: paymentLinks },
      linked_evidence_pins: pins,
    },
  };
}

/** True when every stored figure, gap and link follows from the stored entries, complete or not. For showing a result. */
export function calculationIsConsistent(data: Data, year: number, pins: readonly Pin[]): boolean {
  const known = (row: unknown) => row === null || row === undefined ? undefined : Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null));
  try {
    const { comparison_output, ...links } = data.calculation_evidence as Data;
    const entries = ['snapshot_source_id', 'engine_version', 'rule_set_id', 'computed_total_tax_cents', 'total_payments_and_credits_cents', 'reported_balance_due_cents',
      'reported_refund_cents', 'tax_components_cents', 'payment_components_cents'].map(key => [key, data[key]]);
    const rebuilt = reconcileCalculation({ ...known(Object.fromEntries(entries)), comparison_output: known(comparison_output),
      calculation_evidence: { ...known(links), primary_output: known(links.primary_output) } }, year, pins);
    return JSON.stringify(canonical(rebuilt.data)) === JSON.stringify(canonical(data));
  } catch { return false; }
}
