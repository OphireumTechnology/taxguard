import { apiRequest } from './api';

export interface DocumentRequestItem {
  id: string;
  clientId?: string;
  title: string;
  description?: string;
  category?: string;
  status: string;
  dueDate?: string;
  taxYear?: number;
  required?: boolean;
  createdAt?: string;
  [key: string]: any;
}

export interface ChecklistTemplate {
  id: string;
  name: string;
  entityType?: string;
  items: Array<{ title: string; category?: string; required?: boolean }>;
  [key: string]: any;
}

export interface ClientNotification {
  id: string;
  title: string;
  message: string;
  category?: string;
  read?: boolean;
  createdAt: string;
  [key: string]: any;
}

export interface NotificationPreferences {
  emailEnabled?: boolean;
  smsEnabled?: boolean;
  documentReminders?: boolean;
  appointmentReminders?: boolean;
  statusUpdates?: boolean;
  [key: string]: any;
}

export function requestMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to process document request.';
}

export function requestStatusText(status?: string): string {
  const map: Record<string, string> = {
    OPEN: 'Requested',
    PENDING: 'Pending Upload',
    SUBMITTED: 'Submitted',
    UNDER_REVIEW: 'Under Review',
    APPROVED: 'Verified',
    REJECTED: 'Needs Replacement',
    WAIVED: 'Not Applicable',
    CLOSED: 'Completed',
  };
  return map[(status || '').toUpperCase()] || status || 'Open';
}

export const documentRequestService: Record<string, any> = new Proxy(
  {
    async list(params?: Record<string, any>) {
      const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
      return apiRequest(`/api/document-requests${qs}`);
    },
    async create(payload: Record<string, any>) {
      return apiRequest('/api/document-requests', { method: 'POST', body: payload });
    },
    async getPreferences() {
      return apiRequest('/api/notifications/preferences');
    },
    async updatePreferences(payload: NotificationPreferences) {
      return apiRequest('/api/notifications/preferences', { method: 'PATCH', body: payload });
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/document-requests/${prop}`);
    },
  }
);
