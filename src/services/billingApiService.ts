import { apiRequest } from './api';

export interface Invoice {
  id: string;
  invoiceNumber?: string;
  clientId?: string;
  clientName?: string;
  status: string;
  totalCents?: number;
  amountDueCents?: number;
  amountPaidCents?: number;
  amount?: number;
  currency?: string;
  dueDate?: string;
  issuedAt?: string;
  paidAt?: string;
  lines?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface AgingRow {
  clientId: string;
  clientName?: string;
  currentCents: number;
  days30Cents: number;
  days60Cents: number;
  days90PlusCents: number;
  totalCents: number;
  [key: string]: any;
}

export const ISSUED_INVOICE_STATUSES: readonly string[] = ['ISSUED', 'SENT', 'PARTIALLY_PAID', 'OVERDUE', 'PAID'];

export class BillingRequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'BILLING_ERROR') {
    super(message);
    this.name = 'BillingRequestError';
    this.status = status;
    this.code = code;
  }
}

export function billingMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to complete billing request.';
}

export function newBillingKey(): string {
  return 'bill-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function saveBlob(blob: Blob, filename: string): void {
  if (typeof window === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const billingApi = {
  async listInvoices(...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/billing/invoices${qs}`);
  },
  async invoices(...args: any[]) {
    const params = typeof args[0] === 'string' ? { clientId: args[0] } : args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/billing/invoices${qs}`);
  },
  async listClientInvoices(clientId?: string, ..._args: any[]) {
    const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
    return apiRequest(`/api/billing/client/invoices${qs}`);
  },
  async catalog(..._args: any[]) {
    return apiRequest('/api/billing/catalog');
  },
  async aging(..._args: any[]) {
    return apiRequest('/api/billing/aging');
  },
  async getAging(..._args: any[]) {
    return apiRequest('/api/billing/aging');
  },
  async create(...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { clientId: args[0], ...(args[1] || {}) };
    return apiRequest('/api/billing/invoices', { method: 'POST', body: payload });
  },
  async addLine(invoiceId: string, ...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { args };
    return apiRequest(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/lines`, { method: 'POST', body: payload });
  },
  async transition(invoiceId: string, ...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { action: args[0], args };
    return apiRequest(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/transition`, { method: 'POST', body: payload });
  },
  async recordPayment(invoiceId: string, ...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { args };
    return apiRequest(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/payments`, { method: 'POST', body: payload });
  },
  async recordRefund(invoiceId: string, ...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { args };
    return apiRequest(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/refunds`, { method: 'POST', body: payload });
  },
  async requestCredit(invoiceId: string, ...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { args };
    return apiRequest(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/credits`, { method: 'POST', body: payload });
  },
  async decideCredit(creditId: string, ...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { args };
    return apiRequest(`/api/billing/credits/${encodeURIComponent(creditId)}/decide`, { method: 'POST', body: payload });
  },
  async paySandbox(invoiceId: string, ...args: any[]) {
    const payload = typeof args[0] === 'object' && args[0] ? args[0] : { args };
    return apiRequest(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/pay-sandbox`, { method: 'POST', body: payload });
  },
  async document(invoiceId: string, kind = 'invoice', ..._args: any[]) {
    return apiRequest(`/api/billing/invoices/${encodeURIComponent(invoiceId)}/document?kind=${encodeURIComponent(String(kind))}`);
  },
};
