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

export const communicationsService = {
  async listThreads(...args: any[]) {
    const params = typeof args[0] === 'string' ? { clientId: args[0] } : args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/communications/threads${qs}`);
  },
  async threads(...args: any[]) {
    return communicationsService.listThreads(...args);
  },
  async inbox(...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/communications/inbox${qs}`);
  },
  async getThread(threadId: string, ..._args: any[]) {
    return apiRequest(`/api/communications/threads/${encodeURIComponent(threadId)}`);
  },
  async thread(threadId: string, ..._args: any[]) {
    return communicationsService.getThread(threadId);
  },
  async createThread(...args: any[]) {
    const body = typeof args[0] === 'object' && args[0] ? args[0] : { clientId: args[0], args };
    return apiRequest('/api/communications/threads', { method: 'POST', body });
  },
  async sendMessage(threadId: string, ...args: any[]) {
    const body = typeof args[0] === 'object' && args[0] ? args[0] : { args };
    return apiRequest(`/api/communications/threads/${encodeURIComponent(threadId)}/messages`, { method: 'POST', body });
  },
  async post(threadId: string, ...args: any[]) {
    return communicationsService.sendMessage(threadId, ...args);
  },
  async markRead(threadId: string, ...args: any[]) {
    return apiRequest(`/api/communications/threads/${encodeURIComponent(threadId)}/read`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async setStatus(threadId: string, ...args: any[]) {
    return apiRequest(`/api/communications/threads/${encodeURIComponent(threadId)}/status`, {
      method: 'PATCH',
      body: { status: args[0], args },
    });
  },
};
