import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export interface AgingRow {
  clientId: string;
  clientName?: string;
  totalDue: string;
  current: string;
  days1to30: string;
  days31to60: string;
  days61to90: string;
  over90: string;
  openInvoices: number;
}

export interface InvoiceLine {
  lineNo: number;
  serviceCode?: string;
  description: string;
  quantity: string;
  unitRate: string;
  amount: string;
  rateOverrideReason?: string | null;
}

export interface InvoicePayment {
  paymentId: string;
  amount: string;
  refundedAmount: string;
  method: string;
  status: string;
}

export interface InvoiceCredit {
  creditId: string;
  amount: string;
  status: string;
  requestedBy: string;
  reason: string;
}

export interface Invoice {
  invoiceId: string;
  invoiceNumber?: string | null;
  clientId: string;
  status: string;
  issueDate?: string | null;
  dueDate: string;
  total: string;
  amountPaid: string;
  balanceDue: string;
  currency?: string;
  rowVersion: number;
  reviewNote?: string | null;
  lines: InvoiceLine[];
  payments: InvoicePayment[];
  credits: InvoiceCredit[];
}

export const ISSUED_INVOICE_STATUSES = ['ISSUED', 'PARTIALLY_PAID', 'PAST_DUE', 'PAID'];

export class BillingRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'BillingRequestError';
    this.status = status;
    this.code = code;
  }
}

export function newBillingKey(): string {
  return 'bill-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function billingMessage(err: unknown): string {
  if (err instanceof BillingRequestError) {
    switch (err.code) {
      case 'BILLING_UNAVAILABLE':
        return 'Billing is not enabled in this workspace.';
      case 'INVOICE_VERSION_CONFLICT':
        return 'This invoice changed since it was loaded. Refresh and try again.';
      case 'IDEMPOTENCY_KEY_CONFLICT':
        return 'This request was already submitted.';
      default:
        return err.message || 'Billing request failed.';
    }
  }
  return err instanceof Error ? err.message : 'Billing request failed.';
}

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1000);
}

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; key?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new BillingRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/billing${path}`), {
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
    throw new BillingRequestError(res.status, data?.code || 'BILLING_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const billingApi = {
  aging(): Promise<{ clients: AgingRow[]; pendingApproval: number }> {
    return call('GET', '/aging');
  },

  catalog(): Promise<{ items: Array<{ serviceCode: string; name: string; baseFee: string; isActive: boolean }> }> {
    return call('GET', '/catalog');
  },

  invoices(clientId: string): Promise<{ items: Invoice[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/invoices`);
  },

  create(clientId: string, dueDate: string, key: string): Promise<Invoice> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/invoices`, { body: { dueDate }, key });
  },

  addLine(
    clientId: string,
    invoiceId: string,
    line: { serviceCode: string; quantity: string; unitRate?: string; overrideReason?: string },
    key: string
  ): Promise<Invoice> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/lines`, {
      body: line,
      key,
    });
  },

  transition(
    clientId: string,
    invoiceId: string,
    action: 'submit' | 'approve' | 'return' | 'void',
    rowVersion: number,
    note?: string
  ): Promise<Invoice> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/transition`, {
      body: { action, rowVersion, ...(note ? { note } : {}) },
    });
  },

  recordPayment(
    clientId: string,
    invoiceId: string,
    amount: string,
    method: string,
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/payments`, {
      body: { amount, method },
      key,
    });
  },

  requestCredit(
    clientId: string,
    invoiceId: string,
    amount: string,
    reason: string,
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/credits`, {
      body: { amount, reason },
      key,
    });
  },

  decideCredit(clientId: string, creditId: string, approve: boolean): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/credits/${encodeURIComponent(creditId)}/decision`, {
      body: { approve },
    });
  },

  recordRefund(
    clientId: string,
    paymentId: string,
    amount: string,
    reason: string,
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/payments/${encodeURIComponent(paymentId)}/refunds`, {
      body: { amount, reason },
      key,
    });
  },

  paySandbox(
    clientId: string,
    invoiceId: string,
    amount: string,
    cardNumber: string,
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/sandbox-pay`, {
      body: { amount, cardNumber },
      key,
    });
  },

  async document(clientId: string, invoiceId: string): Promise<Blob> {
    const token = getStoredToken();
    if (!token) throw new BillingRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
    const res = await fetch(
      apiEndpoint(`/api/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/document`),
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'x-session-token': token,
        },
      }
    );
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new BillingRequestError(res.status, data?.code || 'BILLING_DOCUMENT_FAILED', data?.error || data?.message);
    }
    return res.blob();
  },
};
