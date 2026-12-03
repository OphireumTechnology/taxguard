import { apiRequest } from './api';

export type ThreadCategory = 'GENERAL' | 'DOCUMENTS' | 'BILLING' | 'TAX_RETURN' | 'COMPLIANCE' | 'URGENT' | string;
export type MessageVisibility = 'CLIENT_VISIBLE' | 'INTERNAL_ONLY' | string;

export const THREAD_CATEGORIES: Array<[ThreadCategory, string]> = [
  ['GENERAL', 'General Inquiry'],
  ['DOCUMENTS', 'Documents & Checklist'],
  ['TAX_RETURN', 'Tax Return'],
  ['BILLING', 'Billing & Engagement'],
  ['COMPLIANCE', 'Compliance & Notices'],
  ['URGENT', 'Urgent Action'],
];

export interface CommMessage {
  id: string;
  threadId: string;
  senderId?: string;
  senderName?: string;
  senderRole?: string;
  body: string;
  visibility?: MessageVisibility;
  createdAt: string;
  [key: string]: any;
}

export interface CommThread {
  id: string;
  clientId?: string;
  subject: string;
  category?: ThreadCategory;
  status?: string;
  unreadCount?: number;
  lastMessageAt?: string;
  messages?: CommMessage[];
  [key: string]: any;
}

export class CommunicationRequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'COMM_ERROR') {
    super(message);
    this.name = 'CommunicationRequestError';
    this.status = status;
    this.code = code;
  }
}

export function communicationErrorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to send or load secure messages.';
}

export function newCommKey(): string {
  return 'comm-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export const communicationsService: Record<string, any> = new Proxy(
  {
    async listThreads(params?: Record<string, any>) {
      const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
      return apiRequest(`/api/communications/threads${qs}`);
    },
    async getThread(threadId: string) {
      return apiRequest(`/api/communications/threads/${encodeURIComponent(threadId)}`);
    },
    async createThread(payload: Record<string, any>, idempotencyKey?: string) {
      return apiRequest('/api/communications/threads', { method: 'POST', body: payload, idempotencyKey });
    },
    async sendMessage(threadId: string, payload: Record<string, any>, idempotencyKey?: string) {
      return apiRequest(`/api/communications/threads/${encodeURIComponent(threadId)}/messages`, {
        method: 'POST',
        body: payload,
        idempotencyKey,
      });
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/communications/${prop}`);
    },
  }
);
