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

export const billingApi: Record<string, any> = new Proxy(
  {
    async listInvoices(params?: Record<string, any>) {
      const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
      return apiRequest(`/api/billing/invoices${qs}`);
    },
    async listClientInvoices(clientId?: string) {
      const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
      return apiRequest(`/api/billing/client/invoices${qs}`);
    },
    async getAging() {
      return apiRequest('/api/billing/aging');
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/billing/${prop}`);
    },
  }
);
