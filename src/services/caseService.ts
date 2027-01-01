/** Browser client for /api/cases (durable 18-stage case workflow). */
import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export class CaseRequestError extends Error {
  constructor(public readonly status: number, public readonly code?: string, public readonly failedChecks: string[] = []) { super(code || 'CASE_REQUEST_FAILED'); }
}
export interface CaseQueueItem { caseId: string; clientId: string; clientName: string | null; engagementId: string; taxYear: number; returnFamily: string | null; status: string;
  activeStage: number; preparerUid: string; reviewerUid: string; version: number; myRole: 'preparer' | 'reviewer' | 'manager'; awaitingReviewer: boolean;
  blockedDependency: string | null; nextDeadline: string | null; openTasks: number }
export interface CaseDetail {
  case: { caseId: string; clientId: string; engagementId: string; taxYear: number; returnFamily: string | null; status: string; holdReason: string | null; activeStage: number;
    preparerUid: string; reviewerUid: string; version: number };
  stagePolicy: { evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED'; checklist?: string[]; dependency?: string };
  pendingChecks: Record<string, boolean> | null;
  stages: Array<{ stage: number; status: string; approvedBy: string | null; approvedAt: string | null; evidenceType: string | null }>;
  events: Array<{ action: string; fromStage: number | null; toStage: number; evidenceType: string | null; reason: string | null; actorUid: string; actorRole: string; at: string }>;
  notes: Array<{ noteId: string; body: string; authorUid: string; createdAt: string }>;
}
export interface CaseNotice { noticeId: string; agency: string; jurisdiction: string; noticeCode: string; noticeDate: string; receivedDate: string; responseDue: string | null; overdue: boolean;
  amountCents: number | null; summary: string; status: 'OPEN' | 'IN_PROGRESS' | 'READY_FOR_REVIEW' | 'CLOSED'; outcome: string | null; recordedBy: string; preparedBy: string | null; closedBy: string | null; version: number }
export interface CaseException { exceptionId: string; kind: string; summary: string; documentId: string | null; documentVersion: number | null; status: 'OPEN' | 'ANSWERED' | 'CLOSED'; version: number;
  openedBy: string; openedAt: string; canClose: boolean; history: Array<{ action: 'ANSWERED' | 'RETURNED' | 'CLOSED'; note: string; by: string; at: string }> }
export interface CaseRenewal { renewalId: string; fromYear: number; toYear: number; engagementId: string; engagementStatus: string;
  items: Array<{ itemId: string; category: string; description: string; amountCents: number | null; status: 'PROPOSED' | 'CONFIRMED' | 'REJECTED'; proposedBy: string; decidedBy: string | null; decisionReason: string | null }> }
export interface CaseFileSeal { sealId: string; sha256: string; itemCount: number; sealedBy: string; sealedAt: string }
type SealItem = { kind: string; id: string; version: number };
export interface CaseFileBytes { documents: number; matches: number; neverChecked: number; oldestCheck: string | null; problems: Array<{ id: string; version: number; outcome: 'DIFFERS' | 'UNREADABLE'; at: string }> }
export interface CaseFileCheck { intact: boolean; changed: SealItem[]; missing: SealItem[]; added: SealItem[] }
async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new CaseRequestError(401, 'AUTH_REQUIRED');
  const response = await fetch(apiEndpoint('/api/cases' + path), { method, cache: 'no-store', credentials: 'omit',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => null);
  if (getStoredToken() !== token) throw new CaseRequestError(409, 'SESSION_CHANGED');
  if (!response.ok) throw new CaseRequestError(response.status, typeof data?.code === 'string' ? data.code : undefined, Array.isArray(data?.failedChecks) ? data.failedChecks : []);
  return data as T;
}
const id = (caseId: string) => '/' + encodeURIComponent(caseId);
export const caseService = {
  queue: (filter: { role?: string } = {}) => request<{ items: CaseQueueItem[]; nextCursor: string | null }>('GET', filter.role ? '/?role=' + encodeURIComponent(filter.role) : '/'),
  detail: (caseId: string) => request<CaseDetail>('GET', id(caseId)),
  create: (input: { clientId: string; engagementId: string; taxYear: number; returnFamily: string }, key: string) => request<{ caseId: string }>('POST', '/', input, key),
  advance: (caseId: string, fromStage: number, version: number, attestation?: { confirmed: string[]; statement: string }) =>
    request<{ activeStage: number; version: number }>('POST', id(caseId) + '/advance', { fromStage, version, attestation }),
  returnTo: (caseId: string, toStage: number, version: number, reason: string) => request('POST', id(caseId) + '/return', { toStage, version, reason }),
  addNote: (caseId: string, body: string, key: string) => request<{ noteId: string; created: boolean }>('POST', id(caseId) + '/notes', { body }, key),
  hold: (caseId: string, hold: boolean, version: number, reason: string) => request('POST', id(caseId) + '/hold', { hold, version, reason }),
  /** Managers and administrators: move the case's preparer or reviewer to a person who already holds that live assignment. */
  restaff: (caseId: string, role: 'preparer' | 'reviewer', userId: string, version: number, reason: string) =>
    request<{ role: string; previousUid: string; newUid: string; version: number }>('POST', id(caseId) + '/team', { role, userId, version, reason }),
  exceptions: (caseId: string) => request<{ items: CaseException[] }>('GET', id(caseId) + '/exceptions').then(r => r.items),
  openException: (caseId: string, input: { kind: string; summary: string; documentId?: string }, key: string) => request<{ exceptionId: string; created: boolean }>('POST', id(caseId) + '/exceptions', input, key),
  moveException: (caseId: string, x: CaseException, action: 'answer' | 'return' | 'close', note: string) =>
    request('POST', id(caseId) + '/exceptions/' + encodeURIComponent(x.exceptionId) + '/' + action, { version: x.version, note }),
  notices: (caseId: string) => request<{ items: CaseNotice[] }>('GET', id(caseId) + '/notices').then(r => r.items),
  recordNotice: (caseId: string, input: Record<string, unknown>, key: string) => request<{ noticeId: string; created: boolean }>('POST', id(caseId) + '/notices', input, key),
  moveNotice: (caseId: string, noticeId: string, change: { to: string; version: number; outcome?: string; reason?: string }) =>
    request('POST', id(caseId) + '/notices/' + encodeURIComponent(noticeId) + '/status', change),
  fileSeals: (caseId: string) => request<{ items: CaseFileSeal[] }>('GET', id(caseId) + '/file-seals').then(r => r.items),
  sealFile: (caseId: string) => request<CaseFileSeal & { created: boolean }>('POST', id(caseId) + '/file-seals', {}),
  fileBytes: (caseId: string) => request<CaseFileBytes>('GET', id(caseId) + '/file-bytes'),
  /** The server reads some files per request, so this asks again until every file was read once. */
  compareFiles: async (caseId: string, wanted: () => boolean) => {
    let since: string | undefined;
    for (;;) {
      const part = await request<{ since: string; checked: number; remaining: number }>('POST', id(caseId) + '/file-bytes', since ? { since } : {});
      if (!part.remaining || !part.checked || !wanted()) return;
      since = part.since;
    }
  },
  checkSeal: (caseId: string, sealId: string) => request<CaseFileCheck>('GET', id(caseId) + '/file-seals/' + encodeURIComponent(sealId) + '/check'),
  renewal: (caseId: string) => request<{ renewal: CaseRenewal | null }>('GET', id(caseId) + '/renewal').then(r => r.renewal),
  renew: (caseId: string) => request<{ engagementId: string; toYear: number; created: boolean }>('POST', id(caseId) + '/renewal', {}),
  proposeRenewalItem: (caseId: string, input: { category: string; description: string; amountCents: number | null }, key: string) =>
    request<{ itemId: string; created: boolean }>('POST', id(caseId) + '/renewal/items', input, key),
  decideRenewalItem: (caseId: string, itemId: string, decision: 'CONFIRMED' | 'REJECTED', reason: string) =>
    request('POST', id(caseId) + '/renewal/items/' + encodeURIComponent(itemId) + '/decision', { decision, reason }),
};
/** People who may take over a case role: they already hold that live assignment for the case's engagement and year. */
export function restaffCandidates(team: ReadonlyArray<{ role: string; userId: string; engagementId: string | null; taxYear: number | null }>,
  target: { engagementId: string; taxYear: number; preparerUid: string; reviewerUid: string }, role: 'preparer' | 'reviewer'): string[] {
  const current = role === 'preparer' ? target.preparerUid : target.reviewerUid;
  return [...new Set(team.filter(t => t.role === role && (t.engagementId === null || t.engagementId === target.engagementId)
    && (t.taxYear === null || t.taxYear === target.taxYear) && t.userId !== current).map(t => t.userId))].sort();
}
export const STAGE_NAMES = ['Onboard', 'Collect', 'Validate', 'Record', 'Reconcile', 'Review', 'Report', 'Plan', 'Prepare Taxes', 'Approve', 'Sign', 'File',
  'Government Feedback', 'Resolve', 'Monitor', 'Archive', 'Renew', 'Repeat'];
export const stageLabel = (n: number) => `${String(n).padStart(2, '0')} ${STAGE_NAMES[n - 1] ?? ''}`;
const DEPENDENCIES: Record<string, string> = {
  VERIFIED_TAX_ENGINE_REQUIRED: 'Blocked: tax preparation requires a verified tax engine (owner decision H07).',
  E_SIGNATURE_INTEGRATION_REQUIRED: 'Blocked: signatures require a commissioned e-signature integration.',
  FILING_NOT_AUTHORIZED: 'Blocked: electronic filing is not authorized.', UPSTREAM_STAGES_BLOCKED: 'Blocked until earlier stages are available.',
};
export const dependencyLabel = (code?: string | null) => (code && DEPENDENCIES[code]) || 'Blocked by an external dependency.';
// Server-derived gate checks (taxguard_case_system_checks and taxguard_case_evidence_checks), in plain language.
// Attestation items are snake_case and read as written.
const CHECKS: Record<string, string> = {
  clientActive: 'the client is active', engagementActive: 'the engagement is active', taxYearActive: 'the tax year is active',
  preparerAssigned: 'a preparer is assigned', reviewerAssigned: 'a reviewer is assigned', independentReviewer: 'the reviewer is not the preparer',
  clientOnboardingCompleted: 'client onboarding is approved', postedEntries: 'journal entries are posted', ledgerBalanced: 'the ledger balances',
  noEntriesAwaitingReview: 'no journal entry is awaiting review', allBankTransactionsPosted: 'every bank transaction is posted',
  closedReconciliation: 'a reconciliation is closed', noReconciliationInProgress: 'no reconciliation is in progress',
  approvedWorkpaperRecorded: 'an approved book-to-tax workpaper is recorded', requiredDocumentRequestsResolved: 'required document requests are resolved',
  noDocumentsAwaitingScan: 'no document is awaiting its scan', noDocumentsAwaitingReview: 'no document is awaiting review',
  noOutstandingReplacementRequests: 'no requested replacement is outstanding', noUndecidedExtractionProposals: 'every proposed extracted value is accepted, corrected or rejected',
};
export const checkLabel = (check: string) => CHECKS[check] ?? check.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').toLowerCase();
export function caseMessage(error: unknown): string {
  if (!(error instanceof CaseRequestError)) return 'The case service did not confirm this action. Refresh and try again.';
  if (error.code === 'STAGE_GATE_NOT_MET') return 'Stage requirements are not met: ' + (error.failedChecks.map(checkLabel).join('; ') || 'see the case detail') + '.';
  if (error.code?.startsWith('STAGE_BLOCKED_')) return dependencyLabel(error.code.slice('STAGE_BLOCKED_'.length));
  const known: Record<string, string> = {
    STAGE_ATTESTATION_REQUIRES_REVIEWER: 'Only the case reviewer can attest this stage.', STAGE_RETURN_REQUIRES_REVIEWER: 'Only the reviewer or a manager can return a case.',
    PRACTICE_IDEMPOTENCY_CONFLICT: 'An earlier attempt was already recorded with another text. The notes have been refreshed; check them before you try again.',
    CASE_VERSION_CONFLICT: 'The case changed since it was loaded. Refresh and try again.', CASE_NOT_ACTIVE: 'The case is on hold or closed.',
    STAGE_SEQUENCE_INVALID: 'Stages advance one at a time from the current stage.', CASE_TEAM_INCOMPLETE: 'Assign an independent preparer and reviewer first.',
    CASE_STORE_UNAVAILABLE: 'Case workflow is not enabled in this environment.', STATUS_REASON_REQUIRED: 'Enter a reason of 5 to 500 characters.',
    RETURN_REASON_REQUIRED: 'Enter a reason of at least 10 characters.',
    CASE_ASSIGNEE_NOT_ASSIGNED: 'That person no longer holds this role for the case\'s engagement and tax year. Refresh the team and try again.',
    ASSIGNMENT_SEGREGATION_OF_DUTIES: 'Not allowed: the reviewer must be independent of anyone who prepared this case.',
    PRACTICE_MANAGER_REQUIRED: 'Only a practice manager or administrator can change the case team.',
    CASE_EXCEPTION_INPUT_INVALID: 'Write at least 5 characters, without a taxpayer number.', CASE_EXCEPTION_CONFLICT: 'An earlier attempt was recorded with another text. The list has been refreshed; check it first.',
    CASE_EXCEPTION_VERSION_CONFLICT: 'This point changed since it was loaded. The list has been refreshed.', CASE_EXCEPTION_STATUS_INVALID: 'This step does not follow the current status.',
    CASE_EXCEPTION_REVIEWER_REQUIRED: 'Only the case reviewer or a manager who did not write the answer can decide on it.', CASE_EXCEPTION_DOCUMENT_UNAVAILABLE: 'That document does not belong to this case or has not passed its scan.',
    NOTICE_INPUT_INVALID: 'Check the letter: office, code, dates in the right order and a summary of at least 5 characters without a taxpayer number.',
    NOTICE_ALREADY_RECORDED: 'This letter is already recorded for this case.', NOTICE_CONFLICT: 'An earlier attempt was recorded with other details. The list has been refreshed; check it first.',
    NOTICE_VERSION_CONFLICT: 'The letter changed since it was loaded. The list has been refreshed.', NOTICE_STATUS_INVALID: 'This step does not follow the current status.',
    NOTICE_OUTCOME_REQUIRED: 'Choose an outcome before you ask for a review.', NOTICE_REASON_REQUIRED: 'Enter a reason of at least 5 characters.',
    NOTICE_REVIEWER_REQUIRED: 'Only the case reviewer or a manager who did not prepare the outcome can close it.', NOTICE_DOCUMENT_UNAVAILABLE: 'That document does not belong to this case or has not passed its scan.',
    RENEWAL_YEAR_NOT_STARTED: 'The next tax year has not started yet.', RENEWAL_REVIEWER_REQUIRED: 'Only the case reviewer or a manager who did not propose the item can decide it.',
    RENEWAL_ITEM_DECIDED: 'This item was already decided. The list has been refreshed.', RENEWAL_ITEM_CONFLICT: 'An earlier attempt was recorded with other details. The list has been refreshed.',
    RENEWAL_INPUT_INVALID: 'Enter a description of at least 5 characters without a taxpayer number, and an amount of zero or more.', RENEWAL_REASON_REQUIRED: 'Enter a reason of at least 5 characters.',
    CASE_FILE_EMPTY: 'This case has no checked documents, workpapers or return versions yet.', CASE_FILE_SEAL_DENIED: 'Only the case reviewer or a manager can seal the case file or compare its stored files.', VAULT_STORAGE_UNAVAILABLE: 'The file store does not answer. Nothing was recorded for the files that could not be asked. Try again later.',
    CASE_BUSY: 'Someone else is changing this case right now. Try again.', CASE_FOLLOW_UP_UNAVAILABLE: 'Letters and renewals are not enabled in this environment.',
    CASE_INPUT_INVALID: 'Choose a different person and enter a reason of 10 to 500 characters.',
  };
  return (error.code && known[error.code]) || (error.status === 403 ? 'Your role is not authorized for this action.' : 'The case service did not confirm this action.');
}
