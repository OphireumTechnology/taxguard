import { apiRequest } from './api';

export type EscalationLevelName = 'normal' | 'warning' | 'urgent' | 'critical' | string;

export const DEADLINE_AUTHORITIES = ['IRS', 'STATE', 'LOCAL', 'FIRM'] as const;
export const DEADLINE_CATEGORIES = ['FILING', 'EXTENSION', 'ESTIMATED_TAX', 'PAYROLL', 'INFORMATION_RETURN', 'INTERNAL'] as const;

export const ENGAGEMENT_TRANSITIONS: Record<string, string[]> = {
  intake: ['onboarding', 'collecting'],
  onboarding: ['collecting', 'in_progress'],
  collecting: ['in_progress', 'preparing'],
  in_progress: ['review', 'ready_for_signature'],
  preparing: ['review'],
  review: ['ready_for_signature', 'in_progress'],
  ready_for_signature: ['filed', 'review'],
  filed: ['completed', 'archived'],
  completed: ['archived'],
};

export interface PracticeClientRow {
  id: string;
  clientId?: string;
  name: string;
  email?: string;
  entityType?: string;
  status?: string;
  assignedAccountantId?: string;
  assignedAccountantName?: string;
  [key: string]: any;
}

export interface PracticeClientEngagement {
  engagementId: string;
  title: string;
  status: string;
  taxYears: Array<{ taxYear: number; [key: string]: any }>;
  [key: string]: any;
}

export interface PracticeClientDetail extends PracticeClientRow {
  engagements?: PracticeClientEngagement[];
  deadlines?: Array<Record<string, any>>;
  tasks?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface PracticeSummary {
  activeClients?: number;
  openEngagements?: number;
  pendingReviews?: number;
  upcomingDeadlines?: number;
  [key: string]: any;
}

export interface PracticeSearch {
  clients?: PracticeClientRow[];
  cases?: Array<Record<string, any>>;
  documents?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface MyWork {
  tasks?: Array<Record<string, any>>;
  deadlines?: Array<Record<string, any>>;
  cases?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface Workload {
  staff?: Array<Record<string, any>>;
  unassignedTasks?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface DeadlineEscalations {
  items?: Array<Record<string, any>>;
  summary?: Record<string, number>;
  [key: string]: any;
}

export interface StaffNotifications {
  items?: Array<Record<string, any>>;
  unreadCount?: number;
  [key: string]: any;
}

export class PracticeRequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'PRACTICE_ERROR') {
    super(message);
    this.name = 'PracticeRequestError';
    this.status = status;
    this.code = code;
  }
}

export function practiceMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to complete practice management request.';
}

export function newPracticeKey(): string {
  return 'prac-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export const practiceService = {
  async getSummary(..._args: any[]) {
    return apiRequest('/api/practice/summary');
  },
  async summary(..._args: any[]) {
    return apiRequest('/api/practice/summary');
  },
  async listClients(...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/practice/clients${qs}`);
  },
  async getClient(clientId: string, ..._args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}`);
  },
  async clientDetail(clientId: string, ..._args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}`);
  },
  async setClientStatus(clientId: string, ...args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}/status`, {
      method: 'PATCH',
      body: { status: args[0], args },
    });
  },
  async createEngagement(clientId: string, ...args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}/engagements`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async setEngagementStatus(engagementId: string, ...args: any[]) {
    return apiRequest(`/api/practice/engagements/${encodeURIComponent(engagementId)}/status`, {
      method: 'PATCH',
      body: { status: args[0], args },
    });
  },
  async addTaxYear(clientId: string, ...args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}/tax-years`, {
      method: 'POST',
      body: { taxYear: args[0], args },
    });
  },
  async assign(clientId: string, ...args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}/assign`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async addNote(clientId: string, ...args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}/notes`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async addDeadline(clientId: string, ...args: any[]) {
    return apiRequest(`/api/practice/clients/${encodeURIComponent(clientId)}/deadlines`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async resolveDeadline(deadlineId: string, ...args: any[]) {
    return apiRequest(`/api/practice/deadlines/${encodeURIComponent(deadlineId)}/resolve`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async createTask(...args: any[]) {
    return apiRequest('/api/practice/tasks', {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async setTaskStatus(taskId: string, ...args: any[]) {
    return apiRequest(`/api/practice/tasks/${encodeURIComponent(taskId)}/status`, {
      method: 'PATCH',
      body: { status: args[0], args },
    });
  },
  async reassignTask(taskId: string, ...args: any[]) {
    return apiRequest(`/api/practice/tasks/${encodeURIComponent(taskId)}/reassign`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async search(query: string, ..._args: any[]) {
    return apiRequest(`/api/practice/search?q=${encodeURIComponent(query)}`);
  },
  async getMyWork(..._args: any[]) {
    return apiRequest('/api/practice/my-work');
  },
  async myWork(..._args: any[]) {
    return apiRequest('/api/practice/my-work');
  },
  async getWorkload(..._args: any[]) {
    return apiRequest('/api/practice/workload');
  },
  async workload(..._args: any[]) {
    return apiRequest('/api/practice/workload');
  },
  async getDeadlineEscalations(..._args: any[]) {
    return apiRequest('/api/practice/escalations');
  },
  async deadlineEscalations(..._args: any[]) {
    return apiRequest('/api/practice/escalations');
  },
  async getNotifications(..._args: any[]) {
    return apiRequest('/api/practice/notifications');
  },
  async notifications(..._args: any[]) {
    return apiRequest('/api/practice/notifications');
  },
  async markNotificationRead(notificationId: string, ..._args: any[]) {
    return apiRequest(`/api/practice/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'POST',
    });
  },
};
