import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export type ThreadCategory = 'GENERAL' | 'DOCUMENTS' | 'BILLING' | 'TAX_RETURN' | 'SCHEDULING';
export type MessageVisibility = 'CLIENT_VISIBLE' | 'INTERNAL_ONLY';

export const THREAD_CATEGORIES: Array<[ThreadCategory, string]> = [
  ['GENERAL', 'General question'],
  ['DOCUMENTS', 'Documents'],
  ['BILLING', 'Billing'],
  ['TAX_RETURN', 'Tax return'],
  ['SCHEDULING', 'Scheduling'],
];

export interface CommThread {
  threadId: string;
  clientId: string;
  subject: string;
  category: ThreadCategory;
  status: 'ACTIVE' | 'RESOLVED' | 'ARCHIVED';
  unread: number;
  awaitingStaffReply: boolean;
  lastMessageAt: string;
  engagementId?: string;
}

export interface CommMessage {
  messageId: string;
  threadId: string;
  body: string;
  visibility: MessageVisibility;
  own: boolean;
  senderKind: 'client' | 'staff';
  senderRole: string;
  createdAt: string;
}

export class CommunicationRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'CommunicationRequestError';
    this.status = status;
    this.code = code;
  }
}

export function newCommKey(): string {
  return 'comm-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function communicationErrorText(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'COMMUNICATIONS_UNAVAILABLE':
      return 'Messaging is not enabled in this workspace.';
    case 'THREAD_ARCHIVED':
      return 'This conversation has been archived.';
    case 'AUTH_REQUIRED':
      return 'Sign in required to send or read messages.';
    default:
      return (error as { message?: string })?.message || 'Unable to process message request.';
  }
}

async function call<T>(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options: { body?: unknown; key?: string; signal?: AbortSignal } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new CommunicationRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/communications${path}`), {
    method,
    cache: 'no-store',
    signal: options.signal,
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
    throw new CommunicationRequestError(res.status, data?.code || 'COMM_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const communicationsService = {
  threads(clientId: string, signal?: AbortSignal): Promise<CommThread[]> {
    return call<CommThread[]>('GET', `/clients/${encodeURIComponent(clientId)}/threads`, { signal });
  },

  thread(clientId: string, threadId: string): Promise<{ thread: CommThread; messages: CommMessage[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}`);
  },

  markRead(clientId: string, threadId: string): Promise<void> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/read`);
  },

  createThread(
    clientId: string,
    draft: { subject: string; body: string; category: ThreadCategory; engagementId?: string },
    key: string
  ): Promise<{ thread: CommThread; message: CommMessage }> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/threads`, { body: draft, key });
  },

  post(
    clientId: string,
    threadId: string,
    body: string,
    key: string,
    visibility: MessageVisibility = 'CLIENT_VISIBLE'
  ): Promise<CommMessage> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/messages`, {
      body: { body, visibility },
      key,
    });
  },

  setStatus(
    clientId: string,
    threadId: string,
    status: 'ACTIVE' | 'RESOLVED' | 'ARCHIVED'
  ): Promise<CommThread> {
    return call('PATCH', `/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}`, {
      body: { status },
    });
  },

  inbox(signal?: AbortSignal): Promise<CommThread[]> {
    return call<CommThread[]>('GET', '/inbox', { signal });
  },
};
