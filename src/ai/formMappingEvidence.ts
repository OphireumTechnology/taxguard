/**
 * A30 staged mapping evidence. Verifies reported links and selected document versions,
 * not the authenticity of a tax rule or a canonical return mapping.
 */
type Row = Record<string, unknown>;
type Pin = { source_id: string; document_record_id: string; document_version: number; source_hash: string };
export class MappingEvidenceError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}
const invalid = (): never => { throw new MappingEvidenceError('MAPPING_INVALID_EVIDENCE'); };
const factKey = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(v)) return invalid();
  return v;
};
const reference = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/.test(v)) return invalid();
  return v;
};
const integer = (v: unknown): number => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) return invalid();
  return v;
};
const positive = (v: unknown): number => {
  const n = integer(v); if (n < 1) return invalid(); return n;
};
const boolean = (v: unknown): boolean => {
  if (typeof v !== 'boolean') return invalid(); return v;
};
const hash = (v: unknown): string => {
  if (typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) return invalid();
  return v;
};
function record(v: unknown, keys?: readonly string[]): Row {
  if (!v || typeof v !== 'object' || Array.isArray(v) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(v)) ||
      Object.keys(v).length > 100 || (keys && Object.keys(v).some(k => !keys.includes(k)))) return invalid();
  return v as Row;
}
export function mappingSchemaVersion(formId: string, year: number): string | null {
  return formId === 'FORM_1040' && (year === 2024 || year === 2025) ? `FORM_1040:${year}:v1` : null;
}
export function canonicalFormLine(formId: string, year: number, key: string): string | undefined {
  if (!mappingSchemaVersion(formId, year)) return;
  const line = new Map([
    ['w2_wages_cents', '1a'], ['taxable_interest_cents', '2b'], ['ordinary_dividends_cents', '3b'],
    ['agi_cents', year === 2025 ? '11a' : '11'], ['deduction_cents', year === 2025 ? '12e' : '12'],
    ['taxable_income_cents', '15'], ['total_tax_cents', '24'],
  ]).get(key);
  return line ? 'Line ' + line : undefined;
}
function formLine(v: unknown): string {
  if (typeof v !== 'string' || !/^Line [0-9]{1,3}[a-z]?$/.test(v)) return invalid();
  return v;
}
const distinct = (a: Pin, b: Pin) => a.source_id !== b.source_id &&
  a.document_record_id !== b.document_record_id && a.source_hash !== b.source_hash;

/** The normalized report is retained for deterministic revalidation at decision time. */
export function checkFormMappingEvidence(value: unknown, formId: string, year: number,
  mapped: unknown, unresolved: unknown, pins: readonly Pin[]) {
  const issues: string[] = [];
  if (value === undefined) return {
    status: 'REPORTED_EVIDENCE_REQUIRED', issues: ['MAPPING_EVIDENCE_REQUIRED'], report: null,
    line_checks: [], evidence_pins: [], schema_approval_verified: false,
  };
  if (!Array.isArray(mapped) || !Array.isArray(unresolved) || mapped.length > 100 || unresolved.length > 300) return invalid();
  const input = record(value, ['form_id', 'tax_year', 'snapshot_ref', 'schema', 'rule_approval', 'lines', 'previous_snapshot']);
  if (input.tax_year !== year || input.form_id !== formId) throw new MappingEvidenceError('MAPPING_EVIDENCE_SCOPE_MISMATCH');
  const snapshotRef = reference(input.snapshot_ref), expectedSchema = mappingSchemaVersion(formId, year);
  const used = new Map<string, Pin>();
  function pin(id: unknown): Pin {
    const sourceId = reference(id);
    const found = pins.filter(p => p.source_id === sourceId);
    if (found.length !== 1) throw new MappingEvidenceError('MAPPING_EVIDENCE_SOURCE_UNAVAILABLE', 403);
    const p = found[0];
    if (!p || typeof p.document_record_id !== 'string' || !p.document_record_id.trim() ||
        !Number.isSafeInteger(p.document_version) || p.document_version < 1 ||
        typeof p.source_hash !== 'string' || !/^[0-9a-f]{64}$/.test(p.source_hash))
      throw new MappingEvidenceError('MAPPING_EVIDENCE_SOURCE_UNAVAILABLE', 403);
    const selected = { source_id: p.source_id, document_record_id: p.document_record_id,
      document_version: p.document_version, source_hash: p.source_hash };
    used.set(sourceId, selected);
    return selected;
  }
  const s = record(input.schema, ['source_id', 'version']);
  const schemaPin = pin(s.source_id);
  const schema = { source_id: schemaPin.source_id, version: reference(s.version) };
  const a = record(input.rule_approval, ['source_id', 'approval_ref', 'schema_source_id', 'schema_version', 'snapshot_ref', 'approved']);
  const approvalPin = pin(a.source_id);
  const ruleApproval = { source_id: approvalPin.source_id, approval_ref: reference(a.approval_ref),
    schema_source_id: reference(a.schema_source_id), schema_version: reference(a.schema_version),
    snapshot_ref: reference(a.snapshot_ref), approved: boolean(a.approved) };
  if (!expectedSchema || schema.version !== expectedSchema) issues.push('SCHEMA_VERSION_UNSUPPORTED_OR_CHANGED');
  if (!ruleApproval.approved) issues.push('MAPPING_APPROVAL_NOT_REPORTED');
  if (ruleApproval.schema_source_id !== schema.source_id || ruleApproval.schema_version !== schema.version ||
      ruleApproval.snapshot_ref !== snapshotRef) issues.push('MAPPING_APPROVAL_CONTEXT_MISMATCH');
  if (!distinct(schemaPin, approvalPin)) issues.push('SCHEMA_APPROVAL_SOURCE_REUSED');
  const previous = input.previous_snapshot == null ? null : (() => {
    const r = record(input.previous_snapshot, ['source_id', 'snapshot_ref', 'schema_version', 'values']);
    const p = pin(r.source_id);
    const values = Object.fromEntries(Object.entries(record(r.values)).map(([k, v]) => [factKey(k), integer(v)]));
    return { source_id: p.source_id, snapshot_ref: reference(r.snapshot_ref), schema_version: reference(r.schema_version), values };
  })();
  const priorPin = previous ? pin(previous.source_id) : null;
  if (previous && (previous.snapshot_ref === snapshotRef || previous.schema_version !== schema.version))
    issues.push('PREVIOUS_SNAPSHOT_CONTEXT_MISMATCH');
  if (priorPin && (!distinct(priorPin, schemaPin) || !distinct(priorPin, approvalPin)))
    issues.push('PREVIOUS_SNAPSHOT_SOURCE_REUSED');
  if (!Array.isArray(input.lines) || input.lines.length > 100) return invalid();
  const seenKeys = new Set<string>(), seenRefs = new Set<string>(), seenLines = new Set<string>();
  const reports = Array.from(input.lines, v => {
    const row = record(v, ['fact_key', 'form_line', 'mapping_ref', 'snapshot_ref', 'source_id', 'document_version', 'source_hash', 'value_cents']);
    const key = factKey(row.fact_key), mappingRef = reference(row.mapping_ref), line = formLine(row.form_line);
    if (seenKeys.has(key) || seenRefs.has(mappingRef) || seenLines.has(line)) return invalid();
    seenKeys.add(key); seenRefs.add(mappingRef); seenLines.add(line);
    return { fact_key: key, form_line: line, mapping_ref: mappingRef, snapshot_ref: reference(row.snapshot_ref),
      source_id: pin(row.source_id).source_id, document_version: positive(row.document_version),
      source_hash: hash(row.source_hash), value_cents: integer(row.value_cents) };
  });
  const seenMapped = new Set<string>();
  const lineChecks = Array.from(mapped, raw => {
    const row = record(raw, ['fact_key', 'form_line', 'value', 'previous_value', 'change', 'source_id', 'document_version']);
    const key = factKey(row.fact_key), value = integer(row.value), line = formLine(row.form_line);
    if (seenMapped.has(key)) return invalid();
    seenMapped.add(key);
    const p = pin(row.source_id);
    const prior = row.previous_value === null ? null : integer(row.previous_value);
    const expectedChange = prior === null ? 'ADD' : prior === value ? 'UNCHANGED' : 'UPDATE';
    const report = reports.find(r => r.fact_key === key);
    const gaps: string[] = [];
    if (line !== canonicalFormLine(formId, year, key) || row.change !== expectedChange ||
        positive(row.document_version) !== p.document_version) gaps.push('STAGED_LINE_INVALID');
    if (!report) gaps.push('LINE_MAPPING_REPORT_REQUIRED');
    else {
      if (report.form_line !== line || report.snapshot_ref !== snapshotRef || report.value_cents !== value)
        gaps.push('LINE_MAPPING_CONTEXT_MISMATCH');
      if (report.source_id !== p.source_id || report.document_version !== p.document_version || report.source_hash !== p.source_hash)
        gaps.push('LINE_FACT_PIN_MISMATCH');
    }
    if (!distinct(p, schemaPin) || !distinct(p, approvalPin) || (priorPin && !distinct(p, priorPin)))
      gaps.push('LINE_SOURCE_REUSES_PREREQUISITE');
    if (prior !== null && (!previous || !Object.prototype.hasOwnProperty.call(previous.values, key) || previous.values[key] !== prior))
      gaps.push('PREVIOUS_VALUE_UNVERIFIED');
    if (prior === null && previous && Object.prototype.hasOwnProperty.call(previous.values, key))
      gaps.push('PREVIOUS_VALUE_CONFLICT');
    return { fact_key: key, form_line: line, evidence_pin: p, previous_value: prior, gaps };
  });
  if (reports.some(r => !seenMapped.has(r.fact_key))) issues.push('MAPPING_REPORT_HAS_UNSTAGED_LINES');
  if (previous && Object.keys(previous.values).some(k => !seenMapped.has(k))) issues.push('PREVIOUS_SNAPSHOT_HAS_UNSTAGED_LINES');
  if (!lineChecks.length || unresolved.length) issues.push('UNRESOLVED_FORM_FIELDS');
  if (lineChecks.some(c => c.gaps.length)) issues.push('LINE_MAPPING_EVIDENCE_INCOMPLETE');
  const report = { tax_year: year, form_id: formId, snapshot_ref: snapshotRef, schema, rule_approval: ruleApproval,
    lines: reports, previous_snapshot: previous };
  return { status: issues.length ? 'REPORTED_LINKS_INCOMPLETE' : 'REPORTED_LINKS_MATCH',
    issues, report, line_checks: lineChecks, evidence_pins: [...used.values()], schema_approval_verified: false };
}

/** Recompute from persisted staged rows and pinned source versions; do not trust a readiness flag. */
export function mappingProposalApproval(data: Row, year: number, pins: readonly Pin[]): boolean {
  try {
    if (typeof data.form_id !== 'string' || data.schema_version !== mappingSchemaVersion(data.form_id, year) ||
        !Array.isArray(data.unmapped_keys) || data.unmapped_keys.length ||
        data.return_mutated !== false || data.return_use !== 'BLOCKED') return false;
    const stored = record(data.mapping_evidence);
    if (stored.status !== 'REPORTED_LINKS_MATCH' || stored.schema_approval_verified !== false) return false;
    return checkFormMappingEvidence(stored.report, data.form_id, year, data.mapped_lines, data.unmapped_keys, pins).status === 'REPORTED_LINKS_MATCH';
  } catch { return false; }
}
