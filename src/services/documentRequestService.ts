import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';
import { VaultRequestError } from './vaultService';

export interface DocumentRequestItem {
  requestId: string;
  clientId: string;
  clientName?: string;
  engagementId: string;
  taxYear: number;
  category: string;
  title: string;
  description?: string | null;
  instructions?: string | null;
  required?: boolean;
  acceptedTypes: string[];
  status: 'OPEN' | 'SUBMITTED' | 'RESOLVED' | 'WAIVED' | string;
  dueDate?: string | null;
  overdue?: boolean;
  documentId?: string | null;
  documents: Array<{ documentId: string; fileName?: string; version?: number }>;
  resolutionReason?: string | null;
  rowVersion?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface ClientNotification {
  notificationId: string;
  title: string;
  kind: string;
  category?: string;
  createdAt: string;
  readAt: string | null;
  requestId: string | null;
}

export interface ChecklistTemplate {
  templateId: string;
  name: string;
  taxYear?: number;
  status?: string;
  version?: number;
  items: Array<{ title: string; category: string; required?: boolean; description?: string }>;
}

export interface NotificationPreferenceItem {
  category: string;
  inApp: boolean;
  mandatory: boolean;
  version: number;
}

export interface NotificationPreferences {
  categories: NotificationPreferenceItem[];
  channels: Record<string, string>;
}

export function requestStatusText(status: string): string {
  switch (status) {
    case 'OPEN':
      return 'Open';
    case 'SUBMITTED':
      return 'Document uploaded (pending review)';
    case 'RESOLVED':
      return 'Resolved';
    case 'WAIVED':
      return 'Waived';
    default:
      return status.replace(/_/g, ' ').toLowerCase();
  }
}

export function requestMessage(err: unknown): string {
  if (err instanceof VaultRequestError) {
    switch (err.code) {
      case 'DOCUMENT_REQUESTS_UNAVAILABLE':
        return 'Document requests are not available in this workspace.';
      default:
        return err.message || 'Document request failed.';
    }
  }
  return err instanceof Error ? err.message : 'Document request failed.';
}

async function call<T>(
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  options: { body?: unknown; key?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new VaultRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/document-requests${path}`), {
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
    throw new VaultRequestError(res.status, data?.code || 'DOCUMENT_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const documentRequestService = {
  list(clientId: string): Promise<{ items: DocumentRequestItem[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}`);
  },

  notifications(clientId: string): Promise<{ items: ClientNotification[]; unread: number }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/notifications`);
  },

  markRead(clientId: string, notificationId: string): Promise<{ read?: boolean; [key: string]: unknown }> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/notifications/${encodeURIComponent(notificationId)}/read`);
  },

  missing(taxYear?: number, overdueOnly?: boolean): Promise<{ items: DocumentRequestItem[] }> {
    const params = new URLSearchParams();
    if (taxYear) params.set('taxYear', String(taxYear));
    if (overdueOnly) params.set('overdueOnly', 'true');
    const q = params.toString();
    return call('GET', `/missing${q ? `?${q}` : ''}`);
  },

  templates(): Promise<{ items: ChecklistTemplate[] }> {
    return call('GET', '/templates');
  },

  applyTemplate(
    clientId: string,
    templateId: string,
    engagementId: string,
    taxYear: number,
    dueDateOrKey?: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/apply-template`, {
      body: { templateId, engagementId, taxYear, dueDate: dueDateOrKey },
    });
  },

  saveTemplate(
    inputOrName:
      | {
          templateId?: string;
          name: string;
          items: Array<{ title: string; category: string; required?: boolean; description?: string }>;
        }
      | string,
    itemsArg?: Array<{ title: string; category: string; required?: boolean; description?: string }>
  ): Promise<ChecklistTemplate> {
    const body =
      typeof inputOrName === 'string'
        ? { name: inputOrName, items: itemsArg || [] }
        : inputOrName;
    return call('POST', '/templates', { body });
  },

  create(
    clientId: string,
    body: {
      engagementId: string;
      taxYear: number;
      category: string;
      title: string;
      required?: boolean;
      description?: string;
      instructions?: string;
      dueDate?: string;
    },
    key?: string
  ): Promise<DocumentRequestItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}`, { body, key });
  },

  link(clientId: string, requestId: string, documentId: string, version?: number): Promise<DocumentRequestItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/link`, {
      body: { documentId, version },
    });
  },

  remind(clientId: string, requestId: string): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/remind`);
  },

  resolve(
    clientId: string,
    requestId: string,
    status: string,
    reason?: string,
    rowVersion?: number
  ): Promise<DocumentRequestItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/${encodeURIComponent(requestId)}/resolve`, {
      body: { status, ...(reason ? { reason } : {}), ...(rowVersion !== undefined ? { rowVersion } : {}) },
    });
  },

  preferences(clientId: string): Promise<NotificationPreferences> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/preferences`);
  },

  async hiddenCount(clientId: string): Promise<number> {
    const res = await call<{ count?: number } | number>(
      'GET',
      `/clients/${encodeURIComponent(clientId)}/notifications/hidden-count`
    );
    return typeof res === 'number' ? res : Number(res?.count ?? 0);
  },

  setPreference(
    clientId: string,
    category: string,
    inApp: boolean,
    version: number
  ): Promise<NotificationPreferenceItem> {
    return call('PUT', `/clients/${encodeURIComponent(clientId)}/preferences/${encodeURIComponent(category)}`, {
      body: { inApp, version },
    });
  },
};
