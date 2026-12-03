import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export const STAGE_NAMES: string[] = [
  'Onboard',
  'Collect',
  'Validate',
  'Record',
  'Reconcile',
  'Review',
  'Report',
  'Plan',
  'Prepare Taxes',
  'Approve',
  'Sign',
  'File',
  'Government Feedback',
  'Resolve',
  'Monitor',
  'Archive',
  'Renew',
  'Repeat',
];

export function stageLabel(stage: number): string {
  const name = STAGE_NAMES[stage - 1] ?? `Stage ${stage}`;
  return `${String(stage).padStart(2, '0')} ${name}`;
}

export function checkLabel(key: string): string {
  return key.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
}

export function dependencyLabel(dep?: string | null): string {
  if (!dep) return 'Awaiting dependency';
  switch (dep) {
    case 'VERIFIED_TAX_ENGINE_REQUIRED':
      return 'Blocked until a verified tax engine rule set is approved';
    case 'STAGE_1_APPROVAL_REQUIRED':
      return 'Requires Stage 01 approval';
    case 'STAGE_2_COLLECTION_REQUIRED':
      return 'Requires Stage 02 collection completeness';
    default:
      return dep.replace(/_/g, ' ');
  }
}

export interface CaseQueueItem {
  caseId: string;
  clientId: string;
  clientName?: string | null;
  engagementId: string;
  taxYear: number;
  returnFamily?: string | null;
  activeStage: number;
  status: string;
  myRole: 'preparer' | 'reviewer' | 'manager' | string;
  blockedDependency?: string | null;
  awaitingReviewer?: boolean;
  nextDeadline?: string | null;
}

export interface CaseStageRecord {
  stage: number;
  status: string;
  evidenceType?: string | null;
  approvedAt?: string | null;
}

export interface CaseEventRecord {
  action: string;
  toStage: number;
  evidenceType?: string | null;
  reason?: string | null;
  actorUid: string;
  at: string;
}

export interface CaseDetail {
  case: {
    caseId: string;
    clientId: string;
    engagementId: string;
    taxYear: number;
    returnFamily?: string | null;
    activeStage: number;
    status: string;
    holdReason?: string | null;
    preparerUid: string;
    reviewerUid: string;
    version: number;
  };
  stagePolicy: {
    evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED' | string;
    dependency?: string | null;
    checklist?: string[];
  };
  stages: CaseStageRecord[];
  pendingChecks?: Record<string, boolean>;
  events: CaseEventRecord[];
}

export class CaseRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'CaseRequestError';
    this.status = status;
    this.code = code;
  }
}

export function caseMessage(err: unknown): string {
  if (err instanceof CaseRequestError) {
    switch (err.code) {
      case 'CASE_VERSION_CONFLICT':
        return 'This case changed since it was loaded. Refresh and try again.';
      case 'CASE_STAGE_BLOCKED':
        return 'This stage cannot advance until all gate requirements are met.';
      default:
        return err.message || 'Case workflow request failed.';
    }
  }
  return err instanceof Error ? err.message : 'Case workflow request failed.';
}

export function restaffCandidates(
  teamRows: Array<{ engagementId: string; taxYear: number; role: string; userId: string }>,
  caseRecord: { engagementId: string; taxYear: number; preparerUid: string; reviewerUid: string },
  role: 'preparer' | 'reviewer'
): string[] {
  const currentUid = role === 'preparer' ? caseRecord.preparerUid : caseRecord.reviewerUid;
  const matches = teamRows
    .filter(
      (r) =>
        r.engagementId === caseRecord.engagementId &&
        r.taxYear === caseRecord.taxYear &&
        r.role === role &&
        r.userId !== currentUid
    )
    .map((r) => r.userId);
  return [...new Set(matches)].sort();
}

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new CaseRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/cases${path}`), {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-session-token': token,
      'Content-Type': 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new CaseRequestError(res.status, data?.code || 'CASE_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const caseService = {
  queue(filters: { role?: string } = {}): Promise<{ items: CaseQueueItem[] }> {
    const q = new URLSearchParams(filters.role ? { role: filters.role } : {});
    const qs = q.toString();
    return call('GET', qs ? `/queue?${qs}` : '/queue');
  },

  detail(caseId: string): Promise<CaseDetail> {
    return call('GET', `/${encodeURIComponent(caseId)}`);
  },

  advance(
    caseId: string,
    fromStage: number,
    version: number,
    attestation?: { confirmed: string[]; statement: string }
  ): Promise<CaseDetail> {
    return call('POST', `/${encodeURIComponent(caseId)}/advance`, {
      fromStage,
      version,
      ...(attestation ? { attestation } : {}),
    });
  },

  returnTo(
    caseId: string,
    toStage: number,
    version: number,
    reason: string
  ): Promise<CaseDetail> {
    return call('POST', `/${encodeURIComponent(caseId)}/return`, {
      toStage,
      version,
      reason,
    });
  },

  hold(
    caseId: string,
    hold: boolean,
    version: number,
    reason: string
  ): Promise<CaseDetail> {
    return call('POST', `/${encodeURIComponent(caseId)}/hold`, {
      hold,
      version,
      reason,
    });
  },

  restaff(
    caseId: string,
    role: 'preparer' | 'reviewer',
    userId: string,
    version: number,
    reason: string
  ): Promise<CaseDetail> {
    return call('POST', `/${encodeURIComponent(caseId)}/restaff`, {
      role,
      userId,
      version,
      reason,
    });
  },
};
