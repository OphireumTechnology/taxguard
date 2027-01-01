import { a10ComparisonKey } from '../../../shared/a10ReviewHistory';

export function assessControls(p: Readonly<Record<string, unknown>>, scope: {
  tenant_id: string; client_id: string; tax_case_id: string; tax_year: number;
}) {
  function invalid(): never { throw new Error('COMPLIANCE_INVALID_INPUT'); }
  function id(value: unknown) {
    if (typeof value !== 'string' || !/^[\w.:-]{1,128}$/.test(value)) return invalid();
    return value;
  }
  function gates(value: unknown) {
    if (!Array.isArray(value) || value.length > 50) return invalid();
    const result = new Set(Array.from(value, id));
    if (result.size !== value.length) return invalid();
    return result;
  }
  function count(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
    return value;
  }
  id(scope.tenant_id);
  const rows = p.control_decisions;
  const fields = ['maker_checker_violations', 'skipped_stage_gates', 'unreviewed_disclosures'];
  const reported = fields.map(field => p[field] === undefined ? null : count(p[field]));
  const actions: { decision_id: string; action: string; missing_gates: string[] }[] = [];
  let maker = 0, skipped = 0, disclosures = 0, inspected = 0;
  let version: string | null = null;
  if (rows === undefined) {
    if (reported.every(v => v === null) || p.policy_version !== undefined || p.required_gates !== undefined) return invalid();
    maker = reported[0] ?? 0;
    skipped = reported[1] ?? 0;
    disclosures = reported[2] ?? 0;
  } else {
    if (!Array.isArray(rows) || !rows.length || rows.length > 200) return invalid();
    id(scope.client_id);
    id(scope.tax_case_id);
    if (!Number.isInteger(scope.tax_year)) return invalid();
    version = id(p.policy_version);
    const required = gates(p.required_gates);
    if (!required.size) return invalid();
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row || row.tenant_id !== scope.tenant_id || row.client_id !== scope.client_id ||
          row.tax_case_id !== scope.tax_case_id || row.tax_year !== scope.tax_year)
        throw new Error('COMPLIANCE_SCOPE_DENIED');
      const decision_id = id(row.decision_id);
      if (seen.has(decision_id) || row.policy_version !== version || typeof row.disclosure !== 'boolean' ||
          (row.disclosure_reviewed !== undefined && typeof row.disclosure_reviewed !== 'boolean')) return invalid();
      seen.add(decision_id);
      const author = id(row.maker_uid);
      const completed = gates(row.completed_gates);
      const missing = [...required].filter(g => !completed.has(g));
      if (row.checker_uid == null || a10ComparisonKey(id(row.checker_uid)) === a10ComparisonKey(author)) {
        maker++;
        actions.push({ decision_id, action: 'OBTAIN_INDEPENDENT_REVIEW', missing_gates: [] });
      }
      if (missing.length) {
        skipped += missing.length;
        actions.push({ decision_id, action: 'REVIEW_MISSING_GATES', missing_gates: missing });
      }
      if (row.disclosure && row.disclosure_reviewed !== true) {
        disclosures++;
        actions.push({ decision_id, action: 'VERIFY_DISCLOSURE_APPROVAL', missing_gates: [] });
      }
    }
    inspected = seen.size;
  }
  const mismatch = reported.some((v, i) => v !== null && v !== [maker, skipped, disclosures][i]);
  return { violations: count(maker + skipped + disclosures), maker_checker_violations: maker,
    skipped_stage_gates: skipped, unreviewed_disclosures: disclosures, decisions_inspected: inspected,
    policy_version: version, policy_verified: false, count_mismatch: mismatch,
    missing_counts: inspected ? [] : fields.filter((_, i) => reported[i] === null),
    remediation: actions, corrections_applied: false };
}
