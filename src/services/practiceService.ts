import { apiRequest } from './api';

export const DEADLINE_AUTHORITIES = ['IRS', 'STATE', 'INTERNAL', 'CLIENT', 'STATUTORY'] as const;
export const DEADLINE_CATEGORIES = [
  'federal_filing',
  'state_filing',
  'extension',
  'estimated_tax',
  'internal_prep',
  'client_delivery',
] as const;

export const ENGAGEMENT_TRANSITIONS: Record<string, string[]> = {
  draft: ['active', 'cancelled'],
  active: ['on_hold', 'completed', 'cancelled', 'archived'],
  on_hold: ['active', 'cancelled', 'archived'],
  in_progress: ['on_hold', 'completed', 'cancelled'],
};

export type EscalationLevelName =
  | 'NORMAL'
  | 'APPROACHING'
  | 'DUE_SOON'
  | 'OVERDUE'
  | 'CRITICAL';

export interface PracticeClientRow {
  clientId: string;
  name?: string;
  clientType: string;
  status: string;
  engagements: number;
  team: Array<{ userId: string; role: string }>;
  openTasks: number;
  nextDeadline?: string | null;
}

export interface PracticeEngagementRecord {
  engagementId: string;
  title: string;
  status: string;
  type: string;
  version: number;
  taxYears: Array<{ taxYear: number; [key: string]: any }>;
  [key: string]: any;
}

export interface PracticeClientDetail {
  client: PracticeClientRow;
  team: Array<{
    assignmentId: string;
    userId: string;
    role: string;
    engagementId?: string;
    taxYear?: number;
    name?: string;
  }>;
  engagements: PracticeEngagementRecord[];
  tasks: Array<{
    taskId: string;
    title: string;
    status: string;
    assignedUserId?: string | null;
    dueDate?: string | null;
    version: number;
    [key: string]: any;
  }>;
  notes: Array<{
    noteId: string;
    body: string;
    authorUid: string;
    authorRole: string;
    createdAt: string;
    [key: string]: any;
  }>;
  deadlines: Array<{
    deadlineId: string;
    title: string;
    category: string;
    dueDate: string;
    authorityType: string;
    provenance?: { sourceCitation?: string };
    taxYear?: number;
    status: string;
    [key: string]: any;
  }>;
  activity: Array<{
    action: string;
    actorUid: string;
    at: string;
    [key: string]: any;
  }>;
  [key: string]: any;
}

export interface PracticeSearch {
  query: string;
  totalMatches: number;
  matches: Array<{
    id: string;
    entityType: 'client' | 'case' | 'task' | 'document_request';
    entityId: string;
    label: string;
    title: string;
    subtitle?: string;
    clientId?: string;
    taxYear?: number;
    status?: string;
    [key: string]: any;
  }>;
}

export interface DeadlineEscalations {
  thresholds: {
    source: string;
    approachingHours: number;
    dueSoonHours: number;
    criticalOverdueHours: number;
    statutoryOverdueIsCritical: boolean;
  };
  counts: Record<EscalationLevelName, number>;
  deadlines: Array<{
    deadlineId: string;
    title: string;
    clientId: string;
    taxYear?: number;
    dueDate: string;
    hoursUntilDue: number;
    levelName: EscalationLevelName;
    escalationLevel: EscalationLevelName;
    authorityType: string;
    [key: string]: any;
  }>;
}

export interface StaffNotifications {
  unread: number;
  notifications: Array<{
    notificationId: string;
    available: boolean;
    createdBy?: string;
    createdAt: string;
    read: boolean;
    readAt?: string | null;
    task?: {
      taskId: string;
      title: string;
      assignedToMe: boolean;
    };
    [key: string]: any;
  }>;
}

export interface Workload {
  role?: string;
  openTasks: number;
  overdueTasks: number;
  assignedClients: number;
  assignedEngagements: number;
  clientWideAssignments: number;
  byStatus: Record<string, number>;
  definitions: {
    openTasks: string;
    overdueTasks: string;
    assignedClients: string;
    assignedEngagements: string;
  };
  [key: string]: any;
}

export interface PracticeSummary {
  activeClients: number;
  openEngagements: number;
  openTasks: number;
  overdueDeadlines: number;
  staffCaseCounts: Array<{ userId: string; count?: number; [key: string]: any }>;
  [key: string]: any;
}

export interface MyWork {
  tasks: Array<Record<string, any>>;
  cases: Array<Record<string, any>>;
  deadlines: Array<Record<string, any>>;
  [key: string]: any;
}

export class PracticeRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'PracticeRequestError';
  }
}

export function newPracticeKey(): string {
  return `prac_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function practiceMessage(error: unknown): string {
  if (error instanceof PracticeRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'The practice operations service could not confirm this request.';
}

export const practiceService = {
  async listClients(params?: {
    q?: string;
    status?: string;
    cursor?: string;
  }): Promise<{ items: PracticeClientRow[]; nextCursor: string | null }> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.status) qs.set('status', params.status);
    if (params?.cursor) qs.set('cursor', params.cursor);
    return apiRequest(`/practice/clients${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  async clientDetail(clientId: string): Promise<PracticeClientDetail> {
    return apiRequest(`/practice/clients/${encodeURIComponent(clientId)}`);
  },
  async summary(taxYear?: number): Promise<PracticeSummary> {
    const qs = taxYear ? `?taxYear=${taxYear}` : '';
    return apiRequest(`/practice/summary${qs}`);
  },
  async myWork(): Promise<MyWork> {
    return apiRequest('/practice/my-work');
  },
  async workload(userId?: string): Promise<Workload> {
    const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    return apiRequest(`/practice/workload${qs}`);
  },
  async teamWorkload(userId?: string): Promise<Workload> {
    return this.workload(userId);
  },
  async deadlineEscalations(minLevel?: number): Promise<DeadlineEscalations> {
    const qs = minLevel !== undefined ? `?minLevel=${minLevel}` : '';
    return apiRequest(`/practice/deadline-escalations${qs}`);
  },
  async notifications(): Promise<StaffNotifications> {
    return apiRequest('/practice/notifications');
  },
  async markNotificationRead(notificationId: string): Promise<unknown> {
    return apiRequest(`/practice/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'POST',
    });
  },
  async search(query: string, limit?: number): Promise<PracticeSearch> {
    const qs = new URLSearchParams({ q: query });
    if (limit !== undefined) qs.set('limit', String(limit));
    return apiRequest(`/practice/search?${qs.toString()}`);
  },
  async createEngagement(
    clientId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<unknown> {
    return apiRequest(`/practice/clients/${encodeURIComponent(clientId)}/engagements`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  },
  async setEngagementStatus(
    clientId: string,
    engagementId: string,
    status: string,
    version?: number,
    reason?: string
  ): Promise<unknown> {
    return apiRequest(
      `/practice/clients/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ status, version, reason }),
      }
    );
  },
  async transitionEngagement(
    clientId: string,
    engagementId: string,
    action: string,
    payload?: Record<string, unknown>
  ): Promise<unknown> {
    return apiRequest(
      `/practice/clients/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/${action}`,
      {
        method: 'POST',
        body: JSON.stringify(payload || {}),
      }
    );
  },
  async addTaxYear(clientId: string, engagementId: string, taxYear: number): Promise<unknown> {
    return apiRequest(
      `/practice/clients/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/tax-years`,
      {
        method: 'POST',
        body: JSON.stringify({ taxYear }),
      }
    );
  },
  async assign(
    clientId: string,
    engagementId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<unknown> {
    return apiRequest(
      `/practice/clients/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/team`,
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, idempotencyKey }),
      }
    );
  },
  async assignTeam(clientId: string, payload: Record<string, unknown>): Promise<unknown> {
    return apiRequest(`/practice/clients/${encodeURIComponent(clientId)}/team`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async addNote(clientId: string, body: string): Promise<unknown> {
    return apiRequest(`/practice/clients/${encodeURIComponent(clientId)}/notes`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  },
  async createTask(
    clientId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<unknown> {
    return apiRequest(`/practice/clients/${encodeURIComponent(clientId)}/tasks`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  },
  async setTaskStatus(
    clientId: string,
    taskId: string,
    status: string,
    version?: number
  ): Promise<unknown> {
    return apiRequest(
      `/practice/clients/${encodeURIComponent(clientId)}/tasks/${encodeURIComponent(taskId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ status, version }),
      }
    );
  },
  async reassignTask(
    clientId: string,
    taskId: string,
    userId: string | null,
    versionOrReason?: number | string,
    reason?: string
  ): Promise<unknown> {
    const version = typeof versionOrReason === 'number' ? versionOrReason : undefined;
    const finalReason = typeof versionOrReason === 'string' ? versionOrReason : reason;
    return apiRequest(
      `/practice/clients/${encodeURIComponent(clientId)}/tasks/${encodeURIComponent(taskId)}/reassign`,
      {
        method: 'POST',
        body: JSON.stringify({ userId, version, reason: finalReason }),
      }
    );
  },
  async addDeadline(
    clientId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<unknown> {
    return apiRequest(`/practice/clients/${encodeURIComponent(clientId)}/deadlines`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  },
  async createDeadline(clientId: string, payload: Record<string, unknown>): Promise<unknown> {
    return this.addDeadline(clientId, payload);
  },
  async resolveDeadline(
    clientId: string,
    deadlineId: string,
    status: string,
    reason?: string
  ): Promise<unknown> {
    return apiRequest(
      `/practice/clients/${encodeURIComponent(clientId)}/deadlines/${encodeURIComponent(deadlineId)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({ status, reason }),
      }
    );
  },
  async updateDeadlineStatus(
    clientId: string,
    deadlineId: string,
    status: string,
    reason: string
  ): Promise<unknown> {
    return this.resolveDeadline(clientId, deadlineId, status, reason);
  },
  async setClientStatus(clientId: string, status: string, reason?: string): Promise<unknown> {
    return apiRequest(`/practice/clients/${encodeURIComponent(clientId)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status, reason }),
    });
  },
};
