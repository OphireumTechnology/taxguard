import { apiRequest } from './api';

export const STAGE_NAMES = [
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
] as const;

export interface CaseQueueItem {
  caseId: string;
  clientId: string;
  clientName?: string;
  engagementId: string;
  taxYear: number;
  returnFamily?: string | null;
  activeStage: number;
  status: string;
  myRole?: string;
  blockedDependency?: string | null;
  awaitingReviewer?: boolean;
  nextDeadline?: string | null;
  dueDate?: string | null;
  [key: string]: any;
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
    preparerUid?: string | null;
    reviewerUid?: string | null;
    version: number;
    [key: string]: any;
  };
  stages: Array<{
    stage: number;
    status: string;
    evidenceType?: string;
    completedAt?: string | null;
    completedBy?: string | null;
    approvedAt?: string | null;
  }>;
  stagePolicy?: {
    evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED';
    checklist: string[];
    dependency?: string;
    dependencies?: string[];
  };
  pendingChecks?: Record<string, boolean>;
  checks?: Record<string, boolean>;
  events?: Array<{
    action: string;
    toStage: number;
    evidenceType?: string;
    reason?: string;
    actorUid: string;
    at: string;
  }>;
  [key: string]: any;
}

export function stageLabel(stage: number): string {
  const name = STAGE_NAMES[stage - 1] || `Stage ${stage}`;
  return `${String(stage).padStart(2, '0')} ${name}`;
}

export function checkLabel(code: string): string {
  return code.replace(/_/g, ' ');
}

export function dependencyLabel(code?: string): string {
  return (code || '').replace(/_/g, ' ');
}

export function caseMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'The case workflow service could not confirm this action.';
}

export function restaffCandidates(
  team: Array<{ userId: string; role: string; engagementId?: string; taxYear?: number }>,
  _caseRecord: CaseDetail['case'],
  targetRole: 'preparer' | 'reviewer'
): string[] {
  return team
    .filter((m) => m.role === targetRole)
    .map((m) => m.userId);
}

export const caseService = {
  async queue(params?: { role?: string }): Promise<{ items: CaseQueueItem[] }> {
    const qs = params?.role ? `?role=${encodeURIComponent(params.role)}` : '';
    return apiRequest(`/cases/queue${qs}`);
  },
  async detail(caseId: string): Promise<CaseDetail> {
    return apiRequest(`/cases/${encodeURIComponent(caseId)}`);
  },
  async advance(
    caseId: string,
    stage: number,
    version: number,
    attestation?: { confirmed: string[]; statement: string }
  ): Promise<unknown> {
    return apiRequest(`/cases/${encodeURIComponent(caseId)}/advance`, {
      method: 'POST',
      body: JSON.stringify({ stage, version, attestation }),
    });
  },
  async hold(caseId: string, hold: boolean, version: number, reason: string): Promise<unknown> {
    return apiRequest(`/cases/${encodeURIComponent(caseId)}/hold`, {
      method: 'POST',
      body: JSON.stringify({ hold, version, reason }),
    });
  },
  async returnTo(caseId: string, toStage: number, version: number, reason: string): Promise<unknown> {
    return apiRequest(`/cases/${encodeURIComponent(caseId)}/return`, {
      method: 'POST',
      body: JSON.stringify({ toStage, version, reason }),
    });
  },
  async restaff(
    caseId: string,
    role: 'preparer' | 'reviewer',
    userId: string,
    version: number,
    reason: string
  ): Promise<unknown> {
    return apiRequest(`/cases/${encodeURIComponent(caseId)}/restaff`, {
      method: 'POST',
      body: JSON.stringify({ role, userId, version, reason }),
    });
  },
};
