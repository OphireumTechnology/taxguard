/**
 * A27 compares reported calculator outcomes; it does not run a tax engine, certify
 * a baseline, approve a rule set, or authorize a tax plan. The case planning service
 * owns those separate workflows. All amounts are integer cents.
 */
type Pin = { source_id: string; document_record_id: string; document_version: number; source_hash: string };
type RecordValue = Readonly<Record<string, unknown>>;
export class PlanningComparisonError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}
function invalid(code = 'TAX_PLANNING_INVALID_EVIDENCE'): never { throw new PlanningComparisonError(code); }
function object(value: unknown, keys: string[], code = 'TAX_PLANNING_INVALID_EVIDENCE'): RecordValue {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !keys.includes(k))) invalid(code);
  return value as RecordValue;
}
function label(value: unknown, limit: number): string {
  if (typeof value !== 'string' || !value.trim() || value.length > limit ||
      Array.from(value).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127))
    invalid('TAX_PLANNING_INVALID_LABEL');
  return value.trim();
}
function cents(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    invalid('TAX_PLANNING_INVALID_SCENARIO');
  return value;
}
type Scenario = {
  strategy_name: string; scenario_tax_cents: number; estimated_savings_cents: number;
  implementation_cost_cents: number | null; net_benefit_cents: number | null; tax_change: string;
};
const calculationKeys = ['source_id', 'tax_year', 'calculation_ref', 'rule_set', 'total_tax_cents'];

export function comparePlanning(payload: RecordValue, year: number, pins: readonly Pin[]) {
  if (!Number.isInteger(year) || year < 2000 || year > 2200) invalid('TAX_PLANNING_EVIDENCE_YEAR_MISMATCH');
  const baselineTax = cents(payload.baseline_tax_cents);
  const scenarioTax = cents(payload.scenario_tax_cents);
  const strategyName = payload.strategy_name === undefined ? 'Unnamed Strategy' : label(payload.strategy_name, 100);
  const rules = payload.rule_set === undefined ? null : label(payload.rule_set, 100);
  const assumptions = payload.assumptions === undefined ? null : label(payload.assumptions, 500);
  const rows: Scenario[] = [];
  const missingCosts: string[] = [];
  const combinedCosts: { strategy_name: string; total_cost_cents: number }[] = [];
  const names = new Set<string>();
  function compare(name: string, tax: number, cost: unknown) {
    const expense = cost === undefined ? null : cents(cost);
    const key = name.toLowerCase();
    if (names.has(key) || (expense !== null && !Number.isSafeInteger(tax + expense)))
      invalid('TAX_PLANNING_INVALID_SCENARIO');
    names.add(key);
    if (expense === null) missingCosts.push(name);
    else combinedCosts.push({ strategy_name: name, total_cost_cents: tax + expense });
    const savings = baselineTax - tax;
    rows.push({ strategy_name: name, scenario_tax_cents: tax, estimated_savings_cents: savings,
      implementation_cost_cents: expense, net_benefit_cents: expense === null ? null : savings - expense,
      tax_change: savings > 0 ? 'DECREASE' : savings < 0 ? 'INCREASE' : 'UNCHANGED' });
  }
  compare(strategyName, scenarioTax, payload.implementation_cost_cents);
  const alternatives = payload.alternatives === undefined ? [] : payload.alternatives;
  if (!Array.isArray(alternatives) || alternatives.length > 9) invalid('TAX_PLANNING_INVALID_ALTERNATIVES');
  for (const entry of alternatives) {
    const row = object(entry, ['strategy_name', 'scenario_tax_cents', 'implementation_cost_cents'], 'TAX_PLANNING_INVALID_ALTERNATIVE');
    compare(label(row.strategy_name, 100), cents(row.scenario_tax_cents), row.implementation_cost_cents);
  }
  const gaps: string[] = [];
  if (!rules) gaps.push('rule_set');
  if (!assumptions) gaps.push('assumptions');
  if (!pins.length) gaps.push('baseline_evidence');

  const blockers: string[] = [];
  const used = new Map<string, Pin>();
  const refs = new Set<string>();
  function source(value: unknown): string {
    const id = label(value, 128);
    const pin = pins.find(p => p.source_id === id);
    if (!pin) throw new PlanningComparisonError('TAX_PLANNING_SOURCE_OUT_OF_SCOPE', 403);
    if (!Number.isSafeInteger(pin.document_version) || pin.document_version < 1 ||
        typeof pin.document_record_id !== 'string' || !pin.document_record_id ||
        typeof pin.source_hash !== 'string' || !/^[a-f0-9]{64}$/i.test(pin.source_hash)) invalid();
    used.set(id, { source_id: id, document_record_id: pin.document_record_id,
      document_version: pin.document_version, source_hash: pin.source_hash });
    return id;
  }
  function calculation(row: RecordValue, expected: number, key: string) {
    if (row.tax_year !== year || !Number.isSafeInteger(year)) invalid('TAX_PLANNING_EVIDENCE_YEAR_MISMATCH');
    const ref = label(row.calculation_ref, 128);
    const refKey = ref.toLowerCase();
    if (refs.has(refKey)) invalid('TAX_PLANNING_DUPLICATE_CALCULATION_REFERENCE');
    refs.add(refKey);
    const amount = cents(row.total_tax_cents);
    const rule = label(row.rule_set, 100);
    if (amount !== expected) blockers.push(key + ':tax_mismatch');
    if (rule !== rules) blockers.push(key + ':rule_set_mismatch');
    return { source_id: source(row.source_id), tax_year: year, calculation_ref: ref,
      rule_set: rule, total_tax_cents: amount };
  }

  const links = payload.planning_evidence === undefined ? {} :
    object(payload.planning_evidence, ['baseline', 'scenarios', 'assumptions_source_id', 'rule_set_source_id']);
  const baseline = links.baseline === undefined ? null :
    calculation(object(links.baseline, calculationKeys), baselineTax, 'baseline');
  if (!baseline) blockers.push('baseline:missing_calculation_link');
  const assumptionsId = links.assumptions_source_id === undefined ? null : source(links.assumptions_source_id);
  const rulesId = links.rule_set_source_id === undefined ? null : source(links.rule_set_source_id);
  if (!assumptionsId) blockers.push('missing_assumptions_link');
  if (!rulesId) blockers.push('missing_rule_set_link');
  const entries = links.scenarios === undefined ? [] : links.scenarios;
  if (!Array.isArray(entries) || entries.length > rows.length) invalid();
  const linked = new Map<string, ReturnType<typeof calculation> & {
    strategy_name: string; cost_evidence: { source_id: string; amount_cents: number } | null;
  }>();
  for (const entry of entries) {
    const row = object(entry, [...calculationKeys, 'strategy_name', 'cost_evidence']);
    const name = label(row.strategy_name, 100);
    const key = name.toLowerCase();
    const comparison = rows.find(r => r.strategy_name.toLowerCase() === key);
    if (!comparison || linked.has(key)) invalid('TAX_PLANNING_UNKNOWN_OR_DUPLICATE_SCENARIO');
    const facts = calculation(row, comparison.scenario_tax_cents, comparison.strategy_name);
    let cost = null;
    if (row.cost_evidence !== undefined) {
      const costRow = object(row.cost_evidence, ['source_id', 'amount_cents']);
      const amount = cents(costRow.amount_cents);
      cost = { source_id: source(costRow.source_id), amount_cents: amount };
      if (amount !== comparison.implementation_cost_cents) blockers.push(comparison.strategy_name + ':cost_mismatch');
    }
    linked.set(key, { strategy_name: comparison.strategy_name, ...facts, cost_evidence: cost });
  }
  const scenarioLinks = [];
  for (const row of rows) {
    const link = linked.get(row.strategy_name.toLowerCase());
    if (!link) blockers.push(row.strategy_name + ':missing_calculation_link');
    else {
      scenarioLinks.push(link);
      if (!link.cost_evidence) blockers.push(row.strategy_name + ':missing_cost_link');
    }
  }
  const linkedPins = [...used.values()].sort((a, b) => a.source_id.localeCompare(b.source_id));
  // All scenarios use one reported baseline. Do not rank incomplete comparisons,
  // impute zero costs, or treat a generic selected document as a calculation.
  const comparable = !gaps.length && !missingCosts.length && !blockers.length;
  const lowest = comparable ? Math.min(baselineTax, ...combinedCosts.map(row => row.total_cost_cents)) : null;
  const leaders = combinedCosts.filter(row => row.total_cost_cents === lowest).map(row => row.strategy_name);
  const delta = baselineTax - scenarioTax;
  const change = delta === 0 ? 'unchanged' : Math.abs(delta) + ' cents ' + (delta > 0 ? 'lower' : 'higher');
  const details = rows.map(row => row.strategy_name + ': tax ' + row.scenario_tax_cents +
    ', cost ' + (row.implementation_cost_cents ?? 'missing')).join('; ');
  const rank = lowest === null ? 'Provisional; ranking withheld pending reconciliation.' :
    'Lowest reported combined cost: ' + lowest + ' cents (' +
      [...(lowest === baselineTax ? ['unchanged baseline'] : []), ...leaders].join(', ') + '). Evidence-linked comparison only.';
  return {
    summary: rows.length + ' reported scenario(s) compared. Tax under "' + strategyName + '" is ' + change +
      '. Baseline ' + baselineTax + ' cents. Reported tax and cost (cents): ' + details + '. ' + rank + ' CPA/EA review required.',
    data: { strategy_name: strategyName, tax_year: year, baseline_tax_cents: baselineTax,
      scenario_tax_cents: scenarioTax, estimated_savings_cents: delta, comparisons: rows,
      combined_costs: combinedCosts, missing_costs_for: missingCosts,
      lowest_total_cost_cents: lowest, lowest_cost_strategies: leaders,
      baseline_among_lowest: lowest === null ? null : lowest === baselineTax,
      maximum_net_benefit_cents: lowest === null ? null : baselineTax - lowest,
      rule_set: rules, assumptions, missing_inputs: gaps,
      planning_evidence: { baseline, scenarios: scenarioLinks, assumptions_source_id: assumptionsId, rule_set_source_id: rulesId },
      linked_evidence_pins: linkedPins, evidence_review_blockers: blockers,
      comparison_status: comparable ? 'EVIDENCE_LINKED_REPORTED_COMPARISON' : 'PROVISIONAL',
      baseline_approval_verified: false, scenario_calculations_verified: false, rule_set_approved: false,
      presentation_authorized: false, filing_authorized: false, return_use: 'BLOCKED' },
    sources: linkedPins.map(p => p.source_id),
  };
}

// PostgreSQL JSONB may reorder object keys. Re-derive the complete output from
// persisted raw facts and authoritative version pins, comparing values, not key order.
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, canonical(v)]));
  return value;
}

/** True when every stored figure, gap and link follows from the stored entries, complete or not. For showing a result. */
export function planningIsConsistent(data: RecordValue, year: number, pins: readonly Pin[]): boolean {
  const known = (row: RecordValue) => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== null));
  try {
    const rows = data.comparisons as RecordValue[], links = data.planning_evidence as RecordValue;
    const entries = rows.map(r => known({ strategy_name: r.strategy_name, scenario_tax_cents: r.scenario_tax_cents, implementation_cost_cents: r.implementation_cost_cents }));
    const rebuilt = comparePlanning({ ...entries[0], baseline_tax_cents: data.baseline_tax_cents, ...known({ rule_set: data.rule_set, assumptions: data.assumptions }),
      alternatives: entries.slice(1), planning_evidence: known({ ...links, scenarios: (links.scenarios as RecordValue[]).map(known) }) }, year, pins);
    return JSON.stringify(canonical(rebuilt.data)) === JSON.stringify(canonical(data));
  } catch { return false; }
}

/** Only permits an independent human to approve the comparison as an advisory.
 * Legacy, incomplete or altered outputs fail closed. Never approves a tax plan. */
export function planningProposalApproval(data: RecordValue, year: number, pins: readonly Pin[]): boolean {
  try {
    if (data.comparison_status !== 'EVIDENCE_LINKED_REPORTED_COMPARISON' ||
        !Array.isArray(data.comparisons) || !data.comparisons.length || data.comparisons.length > 10) return false;
    const rows = data.comparisons as RecordValue[];
    const first = rows[0];
    const rebuilt = comparePlanning({
      strategy_name: data.strategy_name, baseline_tax_cents: data.baseline_tax_cents,
      scenario_tax_cents: first.scenario_tax_cents, implementation_cost_cents: first.implementation_cost_cents,
      rule_set: data.rule_set, assumptions: data.assumptions, planning_evidence: data.planning_evidence,
      alternatives: rows.slice(1).map(r => ({ strategy_name: r.strategy_name,
        scenario_tax_cents: r.scenario_tax_cents, implementation_cost_cents: r.implementation_cost_cents })),
    }, year, pins);
    return rebuilt.data.comparison_status === 'EVIDENCE_LINKED_REPORTED_COMPARISON' &&
      JSON.stringify(canonical(rebuilt.data)) === JSON.stringify(canonical(data));
  } catch { return false; }
}
