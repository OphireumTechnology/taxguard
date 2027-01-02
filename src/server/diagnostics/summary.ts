import { DIAGNOSTIC_CHECKS, DIAGNOSTIC_MODULES, SEVERITIES, type CheckResult, type DiagnosticModuleId, type DiagnosticSeverity } from '../../shared/diagnosticCatalog';

export type ModuleState = 'PASSED' | 'FINDINGS' | 'INCOMPLETE' | 'NOT_MEASURED';
export interface ModuleSummary { module: DiagnosticModuleId; state: ModuleState; checks: number; passed: number; findings: number; notMeasured: number; worst: DiagnosticSeverity | null }

/** Counts only. A module is PASSED when every one of its checks was made and passed; there is no score. */
export function summarize(results: readonly CheckResult[]): { modules: ModuleSummary[] } {
  const outcome = new Map(results.map(r => [r.checkId, r.outcome]));
  return { modules: DIAGNOSTIC_MODULES.map(({ id }) => {
    const checks = DIAGNOSTIC_CHECKS.filter(c => c.module === id), found = checks.filter(c => outcome.get(c.id) === 'FINDING');
    const passed = checks.filter(c => outcome.get(c.id) === 'PASS').length, notMeasured = checks.length - passed - found.length;
    return { module: id, checks: checks.length, passed, findings: found.length, notMeasured, worst: SEVERITIES.find(s => found.some(c => c.severity === s)) ?? null,
      state: found.length ? 'FINDINGS' : notMeasured === checks.length ? 'NOT_MEASURED' : notMeasured ? 'INCOMPLETE' : 'PASSED' };
  }) };
}
