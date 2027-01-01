// Preserve blocking diagnostics across the A31 to A32 handoff.
const blockingDiagnostics = new Set([
  'DIAG_W2_MISMATCH', 'DIAG_W2_WAGE_MISMATCH', 'DIAG_MISSING_SCHEDULE_C',
  'DIAG_WITHHOLDING_WITHOUT_W2', 'DIAG_MFJ_MISSING_SPOUSE', 'DIAG_INCOMPLETE',
]);

export function draftExceptions(input: unknown) {
  if (!Array.isArray(input) || input.length > 100) throw new TypeError('INVALID_EXCEPTION_LIST');
  const seen = new Set<string>();
  return input.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new TypeError('INVALID_EXCEPTION');
    const { code, severity, task_id, source_id } = item as Record<string, unknown>;
    if (typeof code !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_.-]{0,95}$/.test(code) ||
        typeof severity !== 'string' || !['LOW','INFO','WARNING','MEDIUM','MATERIAL','HIGH','CRITICAL'].includes(severity.toUpperCase()))
      throw new TypeError('INVALID_EXCEPTION_RULE');
    function ref(value: unknown) {
      if (value === undefined) return null;
      if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(value)) throw new TypeError('INVALID_EXCEPTION_REFERENCE');
      return value;
    }
    const task = ref(task_id);
    const key = JSON.stringify([code.toUpperCase(), task, ref(source_id)]);
    if (seen.has(key)) throw new TypeError('DUPLICATE_EXCEPTION');
    seen.add(key);
    const category = /W2|CALC|MISMATCH|VARIANCE/i.test(code) ? 'RECONCILIATION'
      : /MISSING|INCOMPLETE|EVIDENCE/i.test(code) ? 'DOCUMENTATION' : 'REVIEW';
    const reported = severity.toUpperCase();
    const level = blockingDiagnostics.has(code.toUpperCase()) ? 'CRITICAL' : reported;
    const critical = level === 'CRITICAL';
    const blocking = critical || level === 'HIGH';
    return { code, severity: level, reported_severity: reported, category, task_id: task, source_id: ref(source_id),
      routed_to_role: critical ? 'CPA_EA' : 'REVIEWER', blocking, auto_resolved: false,
      next_step: category === 'RECONCILIATION' ? 'Reconcile the affected totals and repeat the failed check.'
        : category === 'DOCUMENTATION' ? 'Collect missing evidence and repeat the failed check.'
        : 'Investigate the failed rule and document the resolution.' };
  });
}
