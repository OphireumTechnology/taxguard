/** Browser client for the diagnostics of administrators (/api/diagnostics, proposal 20261226160000). */
import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';
import type { CheckResult, DiagnosticModuleId, DiagnosticSeverity, FindingState, RepairClass } from '../shared/diagnosticCatalog';

export class DiagnosticsRequestError extends Error {
  constructor(public readonly status: number, public readonly code?: string) { super(code || 'DIAGNOSTICS_REQUEST_FAILED'); }
}
export interface ModuleView { module: DiagnosticModuleId; state: 'PASSED' | 'FINDINGS' | 'INCOMPLETE' | 'NOT_MEASURED'; checks: number; passed: number; findings: number; notMeasured: number; worst: DiagnosticSeverity | null }
export interface DiagnosticsOverview {
  lastRun: { runId: string; at: string; startedBy: string; serverCommit: string | null; results: CheckResult[] } | null;
  history: Array<{ runId: string; at: string; passed: number; findings: number; notMeasured: number }>;
  modules: ModuleView[] | null; openBySeverity: Partial<Record<DiagnosticSeverity, number>>;
  casesByStage: Record<string, number>; jobsByStatus: Record<string, number>; agentJobsByStatus: Record<string, number>;
  work: { waiting: Record<'corrections' | 'verifications' | 'falseAlarms' | 'journalEntries' | 'invoices' | 'credits' | 'documents' | 'agentResults', number>;
    steps: Array<{ findingId: string; checkId: string; subject: string; to: FindingState; reference: string | null; actor: string; at: string }> };
  evidence: { state: string; commit: string | null; collectedAt: string | null }; runningCommit: string | null;
  live: { checkedAt: string; process: { state: string; uptimeSeconds: number }; database: { state: string; migrationReadiness: string }; identity: { state: string }; storage: { state: string };
    scanner: { state: string }; ai: { state: string }; securityEvents: { mode: string; failed?: number; dropped?: number }; serverErrors: number | null; alerts: Array<{ condition: string; blocksReadiness: boolean }> };
}
export interface FindingRow { findingId: string; checkId: string; subject: string; detail: string | null; severity: DiagnosticSeverity; repairClass: RepairClass; state: FindingState; present: boolean; timesReopened: number;
  firstSeenAt: string; lastSeenAt: string; version: number }
export interface FindingDetail extends FindingRow { lastMeasuredAt: string; rootCause: string | null; recommendation: string | null; recommendedBy: string | null; approvedBy: string | null; repairReference: string | null; repairedBy: string | null;
  testReference: string | null; verifiedBy: string | null; measuredCommit: string | null; measuredEnvironment: string | null; events: Array<{ action: string; from: string | null; to: string; note: string | null; reference: string | null; actor: string; at: string }> }

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, key?: string): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new DiagnosticsRequestError(401, 'AUTH_REQUIRED');
  const response = await fetch(apiEndpoint('/api/diagnostics' + path), { method, cache: 'no-store', credentials: 'omit',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => null);
  if (getStoredToken() !== token) throw new DiagnosticsRequestError(409, 'SESSION_CHANGED');
  if (!response.ok) throw new DiagnosticsRequestError(response.status, typeof data?.code === 'string' ? data.code : undefined);
  return data as T;
}
export const diagnosticsService = {
  overview: () => request<DiagnosticsOverview>('GET', ''),
  run: (key: string) => request<{ runId: string; created: boolean; newFindings: number; reopened: number }>('POST', '/runs', {}, key),
  findings: (filter: { module?: string; open?: boolean; limit: number; offset: number }) => {
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
    return request<{ total: number; items: FindingRow[] }>('GET', '/findings?' + q);
  },
  finding: (id: string) => request<FindingDetail>('GET', '/findings/' + encodeURIComponent(id)),
  move: (id: string, step: { to: FindingState; version: number; note: string; reference?: string }) => request<{ state: FindingState; version: number }>('POST', `/findings/${encodeURIComponent(id)}/move`, step),
};
const MESSAGES: Record<string, string> = {
  DIAGNOSTIC_SECOND_PERSON_REQUIRED: 'Another administrator has to do this step.', DIAGNOSTIC_VERSION_CONFLICT: 'Somebody changed this finding in the meantime. It was loaded again.',
  DIAGNOSTIC_STEP_INVALID: 'This step is not possible now. The finding was loaded again.', DIAGNOSTIC_NOT_YET_CLEAR: 'Run a diagnosis after the repair first. The finding must be gone in it.',
  DIAGNOSTIC_REFERENCE_REQUIRED: 'Name the change or the test record in the reference field.', DIAGNOSTIC_NOTE_REQUIRED: 'Write a note of at least 5 characters.',
  DIAGNOSTIC_INPUT_INVALID: 'Check the note and the reference. They must not hold a taxpayer number.', STAFF_FRESH_SIGN_IN_REQUIRED: 'Sign in again to do this.', STORED_SESSION_REQUIRED: 'Diagnostics are not available with the local development sign-in. They need a sign-in that is stored in the database.', SESSION_AUTHORITY_DENIED: 'Your session is no longer valid. Sign in again.',
};
export const diagnosticsMessage = (e: unknown): string => e instanceof DiagnosticsRequestError && e.code && MESSAGES[e.code] ? MESSAGES[e.code]
  : e instanceof DiagnosticsRequestError && e.status === 403 ? 'Your role is not authorized for this action.' : 'The server did not confirm this action. Load the page again before you repeat it.';
