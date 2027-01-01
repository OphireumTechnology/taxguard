import { WorkforceError, type WorkforceAgentContext } from '../contracts';

type Form = { dependencies: string[]; source: string | null };
type Report = Record<string, unknown>;

/** Normalize form identifiers only, never evidence or approval references. */
export function assemblyFormId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,47}$/.test(value))
    throw new WorkforceError('RETURN_INVALID_FORM', 400);
  return value.trim().replace(/ +/g, ' ').toUpperCase();
}

function invalid(): never { throw new WorkforceError('RETURN_INVALID_ASSEMBLY_EVIDENCE', 400); }
function record(value: unknown, keys: readonly string[]): Report {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      Object.keys(value).some(k => !keys.includes(k))) return invalid();
  return value as Report;
}
function reference(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,119}$/.test(value)) return invalid();
  return value;
}
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid();
  return value;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
  return value;
}
function formSet(value: unknown, limit: number, nonempty = false): string[] {
  if (!Array.isArray(value) || value.length > limit || (nonempty && !value.length)) return invalid();
  return [...new Set(Array.from(value, assemblyFormId))].sort();
}
const equal = (a: readonly string[], b: readonly string[]) => {
  const sorted = [...b].sort();
  return a.length === sorted.length && [...a].sort().every((x, i) => x === sorted[i]);
};

/**
 * Cross-check staff-reported prerequisite metadata and bind it to authorized document pins.
 * This cannot establish the authoritative approval status, extract document contents or prepare a return.
 */
export function checkReturnAssemblyEvidence(
  ctx: WorkforceAgentContext, value: unknown, forms: ReadonlyMap<string, Form>,
  required: ReadonlySet<string>, reported: { facts: boolean; calculation: boolean; mapping: boolean; exceptions: number },
) {
  const evidence = value === undefined ? {} : record(value, ['tax_year', 'facts', 'calculation', 'case_approval', 'mappings']);
  if (value !== undefined && evidence.tax_year !== ctx.scope.tax_year)
    throw new WorkforceError('RETURN_ASSEMBLY_YEAR_MISMATCH', 400);
  const used = new Map<string, { source_id: string; document_record_id: string; document_version: number; source_hash: string }>();
  function pin(value: unknown) {
    const source = reference(value);
    const matches = ctx.evidence.filter(e => e.source_id === source);
    const e = matches[0];
    if (matches.length !== 1 || !e || e.tenant_id !== ctx.scope.tenant_id || e.client_id !== ctx.scope.client_id ||
        e.tax_case_id !== ctx.scope.tax_case_id || e.tax_year !== ctx.scope.tax_year ||
        !['RELEASED', 'VERIFIED'].includes(e.document_status) || e.quarantine_status !== 'CLEAN' ||
        !e.document_record_id || !Number.isSafeInteger(e.document_version) || e.document_version < 1 ||
        !/^[0-9a-f]{64}$/i.test(e.source_hash))
      throw new WorkforceError('RETURN_ASSEMBLY_SOURCE_NOT_AUTHORIZED', 403);
    const p = { source_id: e.source_id, document_record_id: e.document_record_id,
      document_version: e.document_version, source_hash: e.source_hash };
    used.set(source, p);
    return p;
  }
  const distinct = (a: ReturnType<typeof pin>, b: ReturnType<typeof pin>) =>
    a.source_id !== b.source_id && a.document_record_id !== b.document_record_id &&
    a.source_hash.toLowerCase() !== b.source_hash.toLowerCase();
  const facts = evidence.facts === undefined ? null : (() => {
    const r = record(evidence.facts, ['source_id', 'snapshot_ref', 'complete']);
    return { evidence_pin: pin(r.source_id), snapshot_ref: reference(r.snapshot_ref), complete: bool(r.complete) };
  })();
  const calculation = evidence.calculation === undefined ? null : (() => {
    const r = record(evidence.calculation, ['source_id', 'snapshot_ref', 'calculation_ref', 'approval_ref', 'approved']);
    return { evidence_pin: pin(r.source_id), snapshot_ref: reference(r.snapshot_ref),
      calculation_ref: reference(r.calculation_ref), approval_ref: reference(r.approval_ref), approved: bool(r.approved) };
  })();
  const approval = evidence.case_approval === undefined ? null : (() => {
    const r = record(evidence.case_approval, ['source_id', 'snapshot_ref', 'calculation_ref', 'calculation_approval_ref',
      'approval_ref', 'approved', 'open_blocking_exceptions', 'required_forms']);
    return { evidence_pin: pin(r.source_id), snapshot_ref: reference(r.snapshot_ref),
      calculation_ref: reference(r.calculation_ref), calculation_approval_ref: reference(r.calculation_approval_ref),
      approval_ref: reference(r.approval_ref), approved: bool(r.approved),
      open_blocking_exceptions: count(r.open_blocking_exceptions), required_forms: formSet(r.required_forms, 100, true) };
  })();
  const rolePins = [facts?.evidence_pin, calculation?.evidence_pin, approval?.evidence_pin]
    .filter((p): p is ReturnType<typeof pin> => p !== undefined);
  const issues: string[] = [];
  if (!facts) issues.push('FACT_SNAPSHOT_EVIDENCE_REQUIRED');
  else if (!facts.complete || !reported.facts) issues.push('FACT_SNAPSHOT_INCOMPLETE');
  if (!calculation) issues.push('CALCULATION_APPROVAL_EVIDENCE_REQUIRED');
  else if (!calculation.approved || !reported.calculation) issues.push('CALCULATION_APPROVAL_NOT_REPORTED');
  if (!approval) issues.push('CASE_APPROVAL_EVIDENCE_REQUIRED');
  else {
    if (!approval.approved) issues.push('CASE_APPROVAL_NOT_REPORTED');
    if (approval.open_blocking_exceptions !== reported.exceptions || approval.open_blocking_exceptions !== 0)
      issues.push('BLOCKING_EXCEPTION_EVIDENCE_MISMATCH');
    if (!required.size || !equal([...required], approval.required_forms))
      issues.push('REQUIRED_FORM_MANIFEST_MISMATCH');
    if (approval.required_forms.some(id => !forms.has(id))) issues.push('APPROVED_MANIFEST_FORMS_MISSING');
  }
  if (facts && calculation && facts.snapshot_ref !== calculation.snapshot_ref)
    issues.push('CALCULATION_SNAPSHOT_MISMATCH');
  if (approval && ((!facts || approval.snapshot_ref !== facts.snapshot_ref) ||
      (!calculation || approval.calculation_ref !== calculation.calculation_ref ||
        approval.calculation_approval_ref !== calculation.approval_ref)))
    issues.push('CASE_APPROVAL_CONTEXT_MISMATCH');
  if (rolePins.some((a, i) => rolePins.slice(i + 1).some(b => !distinct(a, b))))
    issues.push('PREREQUISITE_EVIDENCE_NOT_DISTINCT');
  if (!reported.mapping) issues.push('FORM_MAPPING_NOT_REPORTED_COMPLETE');
  const rows = evidence.mappings === undefined ? [] : evidence.mappings;
  if (!Array.isArray(rows) || rows.length > 100) return invalid();
  const seen = new Set<string>(), refs = new Set<string>();
  const parsed = Array.from(rows, raw => {
    const row = record(raw, ['form_id', 'source_id', 'schema_version', 'mapping_ref', 'snapshot_ref', 'calculation_ref', 'depends_on']);
    const id = assemblyFormId(row.form_id), mappingRef = reference(row.mapping_ref);
    if (!forms.has(id) || seen.has(id) || refs.has(mappingRef)) return invalid();
    seen.add(id); refs.add(mappingRef);
    return { form_id: id, evidence_pin: pin(row.source_id), schema_version: reference(row.schema_version),
      mapping_ref: mappingRef, snapshot_ref: reference(row.snapshot_ref), calculation_ref: reference(row.calculation_ref),
      depends_on: formSet(row.depends_on, 20) };
  });
  const mappings = [...forms.entries()].map(([id, form]) => {
    const row = parsed.find(r => r.form_id === id) ?? null;
    const gaps: string[] = [];
    if (!row) gaps.push('MAPPING_VERSION_EVIDENCE_REQUIRED');
    else {
      if (row.evidence_pin.source_id !== form.source) gaps.push('MAPPING_SOURCE_MISMATCH');
      if (!facts || row.snapshot_ref !== facts.snapshot_ref || !calculation ||
          row.calculation_ref !== calculation.calculation_ref) gaps.push('MAPPING_CONTEXT_MISMATCH');
      if (!equal(row.depends_on, form.dependencies)) gaps.push('MAPPING_DEPENDENCIES_MISMATCH');
      if (rolePins.some(p => !distinct(p, row.evidence_pin))) gaps.push('MAPPING_SOURCE_REUSES_PREREQUISITE');
    }
    return { form_id: id, report: row, gaps, linked: gaps.length === 0 };
  });
  if (!mappings.length || mappings.some(m => !m.linked)) issues.push('FORM_MAPPING_EVIDENCE_INCOMPLETE');
  return { tax_year: value === undefined ? null : ctx.scope.tax_year, facts, calculation, case_approval: approval,
    mappings, issues, evidence_pins: [...used.values()], links_complete: issues.length === 0,
    authoritative_approvals_verified: false, mapping_schema_verified: false, return_use: 'BLOCKED' };
}
