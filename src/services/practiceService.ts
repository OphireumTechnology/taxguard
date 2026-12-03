import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export const DEADLINE_CATEGORIES = [
  'federal_filing',
  'state_filing',
  'extension',
  'estimated_payment',
  'internal_prep',
  'client_request',
] as const;

export const DEADLINE_AUTHORITIES = ['STATUTORY', 'INTERNAL', 'ENGAGEMENT'] as const;

export const ENGAGEMENT_TRANSITIONS: Record<string, string[]> = {
  draft: ['active', 'cancelled'],
  active: ['on_hold', 'completed', 'cancelled'],
  on_hold: ['active', 'cancelled'],
  completed: [],
  cancelled: [],
};

export type EscalationLevelName = 'NORMAL' | 'APPROACHING' | 'DUE_SOON' | 'OVERDUE' | 'CRITICAL';

export interface PracticeClientRow {
  clientId: string;
  name?: string | null;
  clientType: string;
  status: string;
  engagements: number;
  team: Array<{ role: string; userId: string }>;
  openTasks: number;
  nextDeadline?: string | null;
}

export interface PracticeClientDetail {
  client: {
    clientId: string;
    name?: string | null;
    clientType: string;
    status: string;
  };
  engagements: Array<{
    engagementId: string;
    title: string;
    type: string;
    status: string;
    version: number;
    taxYears: Array<{ taxYear: number; status?: string }>;
  }>;
  team: Array<{
    assignmentId: string;
    engagementId: string;
    taxYear: number;
    role: string;
    userId: string;
  }>;
  tasks: Array<{
    taskId: string;
    title: string;
    status: string;
    assignedUserId?: string | null;
    dueDate?: string | null;
    version: number;
  }>;
  deadlines: Array<{
    deadlineId: string;
    title: string;
    category: string;
    dueDate: string;
    authorityType: string;
    taxYear?: number | null;
    status: string;
    provenance?: { sourceCitation?: string | null };
  }>;
  notes: Array<{
    noteId: string;
    body: string;
    authorUid: string;
    authorRole: string;
    createdAt: string;
  }>;
  activity: Array<{
    action: string;
    actorUid: string;
    at: string;
  }>;
}

export interface PracticeSummary {
  asOf: string;
  activeClients: number;
  casesByStage: Array<{ stage: number; active: number; onHold: number }>;
  deadlines: { dueThisWeek: number; overdue: number };
  tasks: { open: number; overdue: number };
  documentRequests: { open: number; submitted: number; overdue: number };
  documentsAwaitingReview: number;
  documentsAwaitingScan: number;
  receivables: { openInvoices: number; balanceDue: string; awaitingApproval: number };
  staffCaseCounts: Array<{ userId: string; asPreparer: number; asReviewer: number }>;
  definitions: Record<string, string>;
}

export interface Workload {
  userId?: string;
  role: string;
  openTasks: number;
  overdueTasks: number;
  byStatus: Record<string, number>;
  assignedClients: number;
  assignedEngagements: number;
  clientWideAssignments: number;
  definitions: Record<string, string>;
}

export interface DeadlineEscalations {
  counts: Record<EscalationLevelName, number>;
  deadlines: Array<{
    deadlineId: string;
    levelName: EscalationLevelName;
    title: string;
    clientId: string;
    taxYear?: number | null;
    authorityType: string;
    dueDate: string;
    hoursUntilDue: number;
  }>;
  thresholds: {
    approachingHours: number;
    dueSoonHours: number;
    criticalOverdueHours: number;
    statutoryOverdueIsCritical: boolean;
    source: string;
  };
}

export interface PracticeSearch {
  query: string;
  totalMatches: number;
  matches: Array<{
    entityType: 'client' | 'case' | 'task' | 'document_request';
    id: string;
    label: string;
    clientId: string;
    taxYear?: number | null;
    status: string;
  }>;
}

export interface StaffNotifications {
  unread: number;
  notifications: Array<{
    notificationId: string;
    available: boolean;
    createdBy: string;
    readAt: string | null;
    task?: {
      taskId: string;
      title: string;
      assignedToMe: boolean;
    } | null;
  }>;
}

export interface MyWork {
  cases: Array<{
    caseId: string;
    clientId: string;
    clientName?: string | null;
    taxYear: number;
    activeStage: number;
    status: string;
    myRole: string;
    awaitingMe: boolean;
    evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED' | string;
  }>;
  documentsToReview: Array<{ documentId: string; version: number; fileName: string; clientId: string; taxYear: number }>;
  requestsOutstanding: Array<{ requestId: string; title: string; clientId: string; taxYear: number; overdue?: boolean }>;
  entriesAwaitingMyReview: Array<{ entryId: string; entryNumber: string; description: string; clientId: string }>;
  entriesReturnedToMe: Array<{ entryId: string; entryNumber: string; description: string; clientId: string }>;
  bookToTaxAwaitingReview: number;
  definitions: Record<string, string>;
}

export class PracticeRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'PracticeRequestError';
    this.status = status;
    this.code = code;
  }
}

export function newPracticeKey(): string {
  return 'prac-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function practiceMessage(err: unknown): string {
  if (err instanceof PracticeRequestError) {
    switch (err.code) {
      case 'PRACTICE_UNAVAILABLE':
        return 'Durable practice operations are not enabled in this workspace.';
      case 'VERSION_CONFLICT':
        return 'Record changed since last load. Refresh and try again.';
      default:
        return err.message || 'Practice request failed.';
    }
  }
  return err instanceof Error ? err.message : 'Practice request failed.';
}

async function call<T>(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options: { body?: unknown; key?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new PracticeRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/practice${path}`), {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-session-token': token,
      'Content-Type': 'application/json',
      ...(options.key ? { 'Idempotency-Key': options.key } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new PracticeRequestError(res.status, data?.code || 'PRACTICE_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const practiceService = {
  listClients(params: { q?: string; status?: string; cursor?: string } = {}): Promise<{ items: PracticeClientRow[]; nextCursor: string | null }> {
    const q = new URLSearchParams();
    if (params.q) q.set('q', params.q);
    if (params.status) q.set('status', params.status);
    if (params.cursor) q.set('cursor', params.cursor);
    const qs = q.toString();
    return call('GET', qs ? `/clients?${qs}` : '/clients');
  },

  clientDetail(clientId: string): Promise<PracticeClientDetail> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}`);
  },

  createEngagement(
    clientId: string,
    body: { title: string; type: string; taxYears: number[] },
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/engagements`, { body, key });
  },

  setEngagementStatus(
    clientId: string,
    engagementId: string,
    status: string,
    version: number,
    reason?: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/status`, {
      body: { status, version, ...(reason ? { reason } : {}) },
    });
  },

  addTaxYear(clientId: string, engagementId: string, taxYear: number): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/tax-years`, {
      body: { taxYear },
    });
  },

  assign(
    clientId: string,
    engagementId: string,
    body: { taxYear: number; role: string; userId: string; reason: string },
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/assign`, {
      body,
      key,
    });
  },

  createTask(
    clientId: string,
    body: { title: string; assignedUserId?: string; dueDate?: string },
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/tasks`, { body, key });
  },

  setTaskStatus(
    clientId: string,
    taskId: string,
    status: string,
    version: number
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/tasks/${encodeURIComponent(taskId)}/status`, {
      body: { status, version },
    });
  },

  reassignTask(
    clientId: string,
    taskId: string,
    assignedUserId: string | null,
    version: number,
    reason?: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/tasks/${encodeURIComponent(taskId)}/reassign`, {
      body: { assignedUserId, version, ...(reason ? { reason } : {}) },
    });
  },

  addDeadline(
    clientId: string,
    body: { title: string; category: string; dueDate: string; authorityType: string; sourceCitation?: string; taxYear?: number },
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/deadlines`, { body, key });
  },

  resolveDeadline(
    clientId: string,
    deadlineId: string,
    status: 'MET' | 'WAIVED',
    reason?: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/deadlines/${encodeURIComponent(deadlineId)}/resolve`, {
      body: { status, ...(reason ? { reason } : {}) },
    });
  },

  addNote(clientId: string, body: string): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/notes`, { body: { body } });
  },

  setClientStatus(clientId: string, status: 'active' | 'archived', reason: string): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/status`, { body: { status, reason } });
  },

  summary(taxYear?: number): Promise<PracticeSummary> {
    const q = taxYear ? `?taxYear=${taxYear}` : '';
    return call('GET', `/summary${q}`);
  },

  myWork(): Promise<MyWork> {
    return call('GET', '/my-work');
  },

  workload(userId?: string): Promise<Workload> {
    const q = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    return call('GET', `/workload${q}`);
  },

  deadlineEscalations(minLevel = 1): Promise<DeadlineEscalations> {
    return call('GET', `/deadlines/escalations?minLevel=${minLevel}`);
  },

  notifications(): Promise<StaffNotifications> {
    return call('GET', '/notifications');
  },

  markNotificationRead(notificationId: string): Promise<void> {
    return call('POST', `/notifications/${encodeURIComponent(notificationId)}/read`);
  },

  search(query: string, limit = 25): Promise<PracticeSearch> {
    const q = new URLSearchParams({ q: query, limit: String(limit) });
    return call('GET', `/search?${q.toString()}`);
  },
};
