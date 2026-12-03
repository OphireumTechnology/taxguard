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

export const documentRequestService = {
  async list(...args: any[]) {
    const params = typeof args[0] === 'string' ? { clientId: args[0] } : args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/document-requests${qs}`);
  },
  async missing(...args: any[]) {
    const params = typeof args[0] === 'string' ? { clientId: args[0] } : args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/document-requests/missing${qs}`);
  },
  async create(...args: any[]) {
    const body = typeof args[0] === 'object' && args[0] ? args[0] : { clientId: args[0], ...(args[1] || {}) };
    return apiRequest('/api/document-requests', { method: 'POST', body });
  },
  async link(requestId: string, ...args: any[]) {
    return apiRequest(`/api/document-requests/${encodeURIComponent(requestId)}/link`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async remind(requestId: string, ...args: any[]) {
    return apiRequest(`/api/document-requests/${encodeURIComponent(requestId)}/remind`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async resolve(requestId: string, ...args: any[]) {
    return apiRequest(`/api/document-requests/${encodeURIComponent(requestId)}/resolve`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async templates(..._args: any[]) {
    return apiRequest('/api/document-requests/templates');
  },
  async saveTemplate(...args: any[]) {
    return apiRequest('/api/document-requests/templates', {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async applyTemplate(templateId: string, ...args: any[]) {
    return apiRequest(`/api/document-requests/templates/${encodeURIComponent(templateId)}/apply`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async notifications(...args: any[]) {
    const params = typeof args[0] === 'string' ? { clientId: args[0] } : args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/notifications${qs}`);
  },
  async markRead(notificationId: string, ..._args: any[]) {
    return apiRequest(`/api/notifications/${encodeURIComponent(notificationId)}/read`, { method: 'POST' });
  },
  async hiddenCount(..._args: any[]) {
    return apiRequest('/api/notifications/hidden-count');
  },
  async getPreferences(..._args: any[]) {
    return apiRequest('/api/notifications/preferences');
  },
  async preferences(..._args: any[]) {
    return apiRequest('/api/notifications/preferences');
  },
  async updatePreferences(payload: NotificationPreferences, ..._args: any[]) {
    return apiRequest('/api/notifications/preferences', { method: 'PATCH', body: payload });
  },
  async setPreference(...args: any[]) {
    return apiRequest('/api/notifications/preferences', {
      method: 'PATCH',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
};
