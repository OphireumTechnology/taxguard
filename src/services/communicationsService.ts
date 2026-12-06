import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export const THREAD_CATEGORIES = [
  'GENERAL',
  'DOCUMENTS',
  'BILLING',
  'TAX_PLANNING',
  'IRS_NOTICE',
] as const;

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
}

export interface CommMessage {
  messageId: string;
  threadId: string;
  body: string;
  senderRole: string;
  senderKind?: string;
  senderName?: string;
  own?: boolean;
  visibility: MessageVisibility;
  createdAt: string;
}

export class CommunicationRequestError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.status = status;
  }
}

export function newCommKey(): string {
  return 'comm-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36));
}

export function communicationErrorText(error: unknown): string {
  return (error as Error)?.message || 'Unable to load or send messages. Please retry.';
}

async function commFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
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
    throw new CommunicationRequestError(
      err?.error || `Communications request failed (${res.status}).`,
      res.status,
    );
  }
  return res.json();
}

export const communicationsService = {
  threads(clientId: string, signal?: AbortSignal) {
    return commFetch<CommThread[]>(
      `/api/communications/clients/${encodeURIComponent(clientId)}/threads`,
      { signal },
    );
  },
  inbox(signal?: AbortSignal) {
    return commFetch<CommThread[]>('/api/communications/inbox', { signal });
  },
  thread(clientId: string, threadId: string) {
    return commFetch<{ thread: CommThread; messages: CommMessage[] }>(
      `/api/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}`,
    );
  },
  createThread(
    clientId: string,
    payload: { subject: string; body: string; category: ThreadCategory; engagementId?: string },
    idempotencyKey?: string,
  ) {
    return commFetch<{ thread: CommThread }>(
      `/api/communications/clients/${encodeURIComponent(clientId)}/threads`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify(payload),
      },
    );
  },
  post(
    clientId: string,
    threadId: string,
    body: string,
    idempotencyKey?: string,
    visibility: MessageVisibility = 'CLIENT_VISIBLE',
  ) {
    return commFetch<CommMessage>(
      `/api/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/messages`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify({ body, visibility }),
      },
    );
  },
  markRead(clientId: string, threadId: string) {
    return commFetch(
      `/api/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/read`,
      { method: 'POST' },
    );
  },
  setStatus(clientId: string, threadId: string, status: string) {
    return commFetch(
      `/api/communications/clients/${encodeURIComponent(clientId)}/threads/${encodeURIComponent(threadId)}/status`,
      { method: 'POST', body: JSON.stringify({ status }) },
    );
  },
};
