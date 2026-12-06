import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export interface DocumentRequestItem {
  requestId: string;
  clientId: string;
  clientName?: string;
  engagementId?: string;
  taxYear: number;
  title: string;
  category: string;
  required: boolean;
  dueDate?: string | null;
  overdue?: boolean;
  instructions?: string;
  status: string;
  resolutionReason?: string | null;
  documents: any[];
  acceptedTypes: string[];
  rowVersion: number;
}

export interface ChecklistTemplate {
  templateId: string;
  name: string;
  status: string;
  version: number;
  items: Array<{ title: string; category: string; required: boolean }>;
  lines?: string[];
}

export interface ClientNotification {
  notificationId: string;
  kind: string;
  category?: string;
  title: string;
  message?: string;
  requestId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface NotificationPreferenceCategory {
  category: string;
  inApp: boolean;
  mandatory: boolean;
  version: number;
}

export interface NotificationPreferences {
  version?: number;
  categories: NotificationPreferenceCategory[];
  channels: Record<string, string>;
}

export function requestStatusText(status: string): string {
  const map: Record<string, string> = {
    OPEN: 'Open',
    REQUESTED: 'Requested',
    SUBMITTED: 'Submitted',
    FULFILLED: 'Fulfilled',
    WAIVED: 'Waived',
    CANCELLED: 'Cancelled',
    RESOLVED: 'Resolved',
  };
  return map[status] ?? status;
}

export function requestMessage(error: unknown): string {
  return (error as Error)?.message || 'Document request action could not be completed.';
}

async function reqFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(apiEndpoint(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `Document request failed (${res.status}).`);
  }
  return res.json();
}

export const documentRequestService = {
  list(clientId: string) {
    return reqFetch<{ items: DocumentRequestItem[] }>(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}`,
    );
  },
  missing(taxYear?: number, overdueOnly = false) {
    const qs = new URLSearchParams();
    if (taxYear) qs.set('taxYear', String(taxYear));
    if (overdueOnly) qs.set('overdueOnly', 'true');
    return reqFetch<{ items: DocumentRequestItem[] }>(
      `/api/document-requests/missing?${qs.toString()}`,
    );
  },
  create(clientId: string, payload: Record<string, unknown>) {
    return reqFetch(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}`,
      { method: 'POST', body: JSON.stringify(payload) },
    );
  },
  link(clientId: string, requestId: string, documentId: string, version: number) {
    return reqFetch(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/link`,
      { method: 'POST', body: JSON.stringify({ documentId, version }) },
    );
  },
  remind(clientId: string, requestId: string) {
    return reqFetch(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/remind`,
      { method: 'POST' },
    );
  },
  resolve(
    clientId: string,
    requestId: string,
    actionOrReason?: string,
    reason?: string,
    rowVersion?: number,
  ) {
    const body =
      reason !== undefined
        ? { action: actionOrReason, reason, rowVersion }
        : { reason: actionOrReason };
    return reqFetch(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/resolve`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },
  templates() {
    return reqFetch<{ items: ChecklistTemplate[] }>('/api/document-requests/templates');
  },
  saveTemplate(payload: Record<string, unknown>) {
    return reqFetch('/api/document-requests/templates', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  applyTemplate(
    clientId: string,
    templateIdOrPayload: string | Record<string, unknown>,
    engagementId?: string,
    taxYear?: number,
    dueDate?: string,
  ) {
    const body =
      typeof templateIdOrPayload === 'string'
        ? { templateId: templateIdOrPayload, engagementId, taxYear, dueDate }
        : templateIdOrPayload;
    return reqFetch(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/apply-template`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },
  notifications(clientId: string) {
    return reqFetch<{ unread: number; items: ClientNotification[] }>(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/notifications`,
    );
  },
  markRead(clientId: string, notificationId: string) {
    return reqFetch<{ read: boolean }>(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/notifications/${encodeURIComponent(notificationId)}/read`,
      { method: 'POST' },
    );
  },
  preferences(clientId: string) {
    return reqFetch<NotificationPreferences>(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/preferences`,
    );
  },
  setPreference(clientId: string, category: string, enabled: boolean, version: number) {
    return reqFetch<NotificationPreferences>(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/preferences`,
      { method: 'PUT', body: JSON.stringify({ category, enabled, version }) },
    );
  },
  async hiddenCount(clientId: string): Promise<number> {
    const res = await reqFetch<{ count: number } | number>(
      `/api/document-requests/clients/${encodeURIComponent(clientId)}/notifications/hidden-count`,
    );
    return typeof res === 'number' ? res : res?.count ?? 0;
  },
};
