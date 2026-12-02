import { apiRequest } from './api';

export interface DocumentRequestItem {
  requestId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  title: string;
  description?: string;
  category: string;
  status: 'OPEN' | 'SUBMITTED' | 'FULFILLED' | 'WAIVED' | 'CANCELLED' | string;
  dueDate?: string | null;
  acceptedTypes: string[];
  documents: Array<Record<string, any>>;
  rowVersion?: number;
  resolutionReason?: string | null;
  required?: boolean;
  overdue?: boolean;
  clientName?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface ClientNotification {
  notificationId: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: string;
  [key: string]: any;
}

export interface ChecklistTemplate {
  templateId: string;
  name: string;
  title?: string;
  category?: string;
  status: string;
  version: number;
  items: Array<{ title: string; category: string; required?: boolean }>;
  description?: string;
  [key: string]: any;
}

export interface NotificationPreferences {
  emailEnabled?: boolean;
  smsEnabled?: boolean;
  inAppEnabled?: boolean;
  channels: Record<string, string>;
  categories: Array<{
    category: string;
    label?: string;
    enabled?: boolean;
    required?: boolean;
    inApp?: boolean;
    mandatory?: boolean;
    version: number;
  }>;
  version?: number;
  [key: string]: any;
}

export function requestMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'The document requests service could not confirm this action.';
}

export function requestStatusText(status: string): string {
  const map: Record<string, string> = {
    OPEN: 'Open — Upload needed',
    SUBMITTED: 'Submitted — Pending review',
    FULFILLED: 'Accepted',
    WAIVED: 'Waived',
    CANCELLED: 'Cancelled',
  };
  return map[status] || status;
}

export const documentRequestService = {
  async missing(taxYear?: number, overdueOnly?: boolean): Promise<{ items: DocumentRequestItem[] }> {
    const qs = new URLSearchParams();
    if (taxYear) qs.set('taxYear', String(taxYear));
    if (overdueOnly) qs.set('overdueOnly', 'true');
    const query = qs.toString();
    return apiRequest(`/document-requests/missing${query ? `?${query}` : ''}`);
  },
  async list(clientId: string): Promise<{ items: DocumentRequestItem[] }> {
    return apiRequest(`/document-requests/clients/${encodeURIComponent(clientId)}`);
  },
  async link(
    clientId: string,
    requestId: string,
    documentId: string,
    version: number
  ): Promise<unknown> {
    return apiRequest(
      `/document-requests/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/link`,
      {
        method: 'POST',
        body: JSON.stringify({ documentId, version }),
      }
    );
  },
  async create(clientId: string, payload: Record<string, unknown>): Promise<DocumentRequestItem> {
    return apiRequest(`/document-requests/clients/${encodeURIComponent(clientId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async remind(clientId: string, requestId: string): Promise<unknown> {
    return apiRequest(
      `/document-requests/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/remind`,
      { method: 'POST' }
    );
  },
  async resolve(
    clientId: string,
    requestId: string,
    action: string,
    reason?: string,
    rowVersion?: number
  ): Promise<unknown> {
    return apiRequest(
      `/document-requests/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/${action}`,
      {
        method: 'POST',
        body: JSON.stringify({ reason, rowVersion }),
      }
    );
  },
  async decide(
    clientId: string,
    requestId: string,
    action: string,
    note?: string
  ): Promise<unknown> {
    return this.resolve(clientId, requestId, action, note);
  },
  async templates(): Promise<{ items: ChecklistTemplate[] }> {
    return apiRequest('/document-requests/templates');
  },
  async saveTemplate(payload: Record<string, unknown>): Promise<ChecklistTemplate> {
    return apiRequest('/document-requests/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async applyTemplate(
    clientId: string,
    payloadOrTemplateId: string | Record<string, unknown>,
    engagementId?: string,
    taxYear?: number,
    dueDate?: string
  ): Promise<unknown> {
    const body =
      typeof payloadOrTemplateId === 'string'
        ? { templateId: payloadOrTemplateId, engagementId, taxYear, dueDate }
        : payloadOrTemplateId;
    return apiRequest(`/document-requests/clients/${encodeURIComponent(clientId)}/apply-template`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  async notifications(clientId: string): Promise<{ unread: number; items: ClientNotification[] }> {
    return apiRequest(`/notifications/clients/${encodeURIComponent(clientId)}`);
  },
  async markRead(clientId: string, notificationId: string): Promise<{ read: boolean }> {
    return apiRequest(
      `/notifications/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(notificationId)}/read`,
      { method: 'POST' }
    );
  },
  async getPreferences(clientId: string): Promise<NotificationPreferences> {
    return apiRequest(`/notifications/clients/${encodeURIComponent(clientId)}/preferences`);
  },
  async preferences(clientId: string): Promise<NotificationPreferences> {
    return this.getPreferences(clientId);
  },
  async hiddenCount(clientId: string): Promise<number> {
    const res = await apiRequest<{ hidden?: number }>(`/notifications/clients/${encodeURIComponent(clientId)}/hidden-count`).catch(() => ({ hidden: 0 }));
    return Number(res?.hidden || 0);
  },
  async savePreferences(clientId: string, prefs: NotificationPreferences): Promise<NotificationPreferences> {
    return apiRequest(`/notifications/clients/${encodeURIComponent(clientId)}/preferences`, {
      method: 'PUT',
      body: JSON.stringify(prefs),
    });
  },
  async setPreference(clientId: string, category: string, enabled: boolean, version: number): Promise<unknown> {
    return apiRequest(`/notifications/clients/${encodeURIComponent(clientId)}/preferences`, {
      method: 'PATCH',
      body: JSON.stringify({ category, enabled, version }),
    });
  },
};
