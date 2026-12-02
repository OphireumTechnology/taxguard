import { apiRequest } from './api';

export const THREAD_CATEGORIES = ['GENERAL', 'DOCUMENTS', 'BILLING', 'TAX_RETURN', 'SCHEDULING'] as const;
export type ThreadCategory = (typeof THREAD_CATEGORIES)[number];
export type MessageVisibility = 'CLIENT_VISIBLE' | 'INTERNAL_ONLY';

export interface CommThread {
  threadId: string;
  clientId: string;
  subject: string;
  category: ThreadCategory;
  status: string;
  unread: number;
  awaitingStaffReply?: boolean;
  lastMessageAt?: string;
  [key: string]: any;
}

export interface CommMessage {
  messageId: string;
  threadId: string;
  senderName: string;
  senderRole: string;
  visibility: MessageVisibility;
  body: string;
  createdAt: string;
  [key: string]: any;
}

export class CommunicationRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'CommunicationRequestError';
  }
}

export function newCommKey(): string {
  return `comm_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function communicationErrorText(error: unknown): string {
  if (error instanceof CommunicationRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'The communications service could not confirm this request.';
}

export const communicationsService = {
  async threads(clientId: string, signal?: AbortSignal): Promise<CommThread[]> {
    const res = await apiRequest<{ items?: CommThread[] } | CommThread[]>(
      `/communications/clients/${encodeURIComponent(clientId)}/threads`,
      { signal }
    );
    return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
  },
  async inbox(signal?: AbortSignal): Promise<CommThread[]> {
    const res = await apiRequest<{ items?: CommThread[] } | CommThread[]>('/communications/inbox', { signal });
    return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
  },
  async thread(
    clientId: string,
    threadId: string,
    signal?: AbortSignal
  ): Promise<{ thread: CommThread; messages: CommMessage[] }> {
    return apiRequest(
      `/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}`,
      { signal }
    );
  },
  async markRead(clientId: string, threadId: string): Promise<unknown> {
    return apiRequest(
      `/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/read`,
      { method: 'POST' }
    );
  },
  async createThread(
    clientId: string,
    payload: { subject: string; body: string; category: ThreadCategory; engagementId?: string },
    idempotencyKey: string
  ): Promise<{ thread: CommThread; messages: CommMessage[] }> {
    return apiRequest(`/communications/clients/${encodeURIComponent(clientId)}/threads`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  },
  async post(
    clientId: string,
    threadId: string,
    body: string,
    idempotencyKey: string,
    visibility: MessageVisibility = 'CLIENT_VISIBLE'
  ): Promise<CommMessage> {
    return apiRequest(
      `/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ body, visibility, idempotencyKey }),
      }
    );
  },
  async setStatus(clientId: string, threadId: string, status: string): Promise<unknown> {
    return apiRequest(
      `/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/status`,
      { method: 'POST', body: JSON.stringify({ status }) }
    );
  },
  async archive(clientId: string, threadId: string): Promise<unknown> {
    return apiRequest(
      `/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/archive`,
      { method: 'POST' }
    );
  },
};
