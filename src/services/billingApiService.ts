import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export interface InvoiceLine {
  lineNo: number;
  serviceCode?: string;
  description: string;
  quantity: string | number;
  unitRate: string | number;
  amount: string | number;
  rateOverrideReason?: string;
}

export interface InvoiceCredit {
  creditId: string;
  amount: string | number;
  requestedBy: string;
  reason: string;
  status: string;
}

export interface InvoicePayment {
  paymentId: string;
  amount: string | number;
  method: string;
  status: string;
  refundedAmount: string | number;
}

export interface Invoice {
  invoiceId: string;
  invoiceNumber: string;
  clientId?: string;
  issueDate: string;
  dueDate: string;
  total: string | number;
  amountPaid: string | number;
  balanceDue: string | number;
  currency?: string;
  status: 'DRAFT' | 'PENDING_APPROVAL' | 'ISSUED' | 'PARTIALLY_PAID' | 'PAID' | 'PAST_DUE' | 'VOID' | string;
  reviewNote?: string;
  rowVersion: number;
  lines: InvoiceLine[];
  credits: InvoiceCredit[];
  payments: InvoicePayment[];
}

export interface AgingRow {
  clientId: string;
  clientName?: string;
  totalDue: string | number;
  current: string | number;
  days1to30: string | number;
  days31to60: string | number;
  days61to90: string | number;
  over90: string | number;
  openInvoices: number;
  days30?: number;
  days60?: number;
  days90Plus?: number;
  total?: number;
}

export const ISSUED_INVOICE_STATUSES: string[] = ['ISSUED', 'PARTIALLY_PAID', 'PAST_DUE', 'PAID'];

export class BillingRequestError extends Error {
  code: string;
  status?: number;
  constructor(message: string, code = 'BILLING_ERROR', status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function newBillingKey(): string {
  return 'bill-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36));
}

export function billingMessage(error: unknown): string {
  if (error instanceof BillingRequestError) return error.message;
  return (error as Error)?.message || 'Billing request could not be completed.';
}

export function saveBlob(blob: Blob, filename: string): void {
  if (typeof window === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function billingFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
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
    throw new BillingRequestError(
      err?.error || `Billing request failed (${res.status}).`,
      err?.code || (res.status === 503 ? 'BILLING_UNAVAILABLE' : 'BILLING_ERROR'),
      res.status,
    );
  }
  return res.json();
}

export const billingApi = {
  invoices(clientId?: string) {
    const path = clientId
      ? `/api/billing/clients/${encodeURIComponent(clientId)}/invoices`
      : '/api/billing/invoices';
    return billingFetch<{ items: Invoice[] }>(path);
  },
  catalog() {
    return billingFetch<{ items: any[] }>('/api/billing/catalog');
  },
  aging() {
    return billingFetch<{ clients: AgingRow[]; pendingApproval: number; rows?: AgingRow[] }>('/api/billing/aging');
  },
  create(clientIdOrPayload: string | Record<string, unknown>, dueDate?: string, idempotencyKey?: string) {
    if (typeof clientIdOrPayload === 'string') {
      return billingFetch<Invoice>(`/api/billing/clients/${encodeURIComponent(clientIdOrPayload)}/invoices`, {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify({ dueDate }),
      });
    }
    return billingFetch<Invoice>('/api/billing/invoices', {
      method: 'POST',
      body: JSON.stringify(clientIdOrPayload),
    });
  },
  addLine(
    clientIdOrInvoiceId: string,
    invoiceIdOrLine: string | Record<string, unknown>,
    line?: Record<string, unknown>,
    idempotencyKey?: string,
  ) {
    if (typeof invoiceIdOrLine === 'string') {
      return billingFetch<Invoice>(
        `/api/billing/clients/${encodeURIComponent(clientIdOrInvoiceId)}/invoices/${encodeURIComponent(invoiceIdOrLine)}/lines`,
        {
          method: 'POST',
          headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
          body: JSON.stringify(line ?? {}),
        },
      );
    }
    return billingFetch<Invoice>(`/api/billing/invoices/${encodeURIComponent(clientIdOrInvoiceId)}/lines`, {
      method: 'POST',
      body: JSON.stringify(invoiceIdOrLine),
    });
  },
  transition(
    clientIdOrInvoiceId: string,
    invoiceIdOrAction: string,
    actionOrUndefined?: string,
    rowVersion?: number,
    note?: string,
  ) {
    if (actionOrUndefined !== undefined) {
      return billingFetch<Invoice>(
        `/api/billing/clients/${encodeURIComponent(clientIdOrInvoiceId)}/invoices/${encodeURIComponent(invoiceIdOrAction)}/transition`,
        {
          method: 'POST',
          body: JSON.stringify({ action: actionOrUndefined, rowVersion, note }),
        },
      );
    }
    return billingFetch<Invoice>(`/api/billing/invoices/${encodeURIComponent(clientIdOrInvoiceId)}/transition`, {
      method: 'POST',
      body: JSON.stringify({ action: invoiceIdOrAction }),
    });
  },
  paySandbox(
    clientId: string,
    invoiceId: string,
    amount: string | number,
    cardNumber: string,
    idempotencyKey: string,
  ) {
    return billingFetch(
      `/api/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/pay-sandbox`,
      {
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({ amount, cardNumber }),
      },
    );
  },
  recordPayment(
    clientIdOrInvoiceId: string,
    invoiceIdOrPayload: string | Record<string, unknown>,
    amount?: string | number,
    method?: string,
    idempotencyKey?: string,
  ) {
    if (typeof invoiceIdOrPayload === 'string') {
      return billingFetch(
        `/api/billing/clients/${encodeURIComponent(clientIdOrInvoiceId)}/invoices/${encodeURIComponent(invoiceIdOrPayload)}/payments`,
        {
          method: 'POST',
          headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
          body: JSON.stringify({ amount, method }),
        },
      );
    }
    return billingFetch(`/api/billing/invoices/${encodeURIComponent(clientIdOrInvoiceId)}/payments`, {
      method: 'POST',
      body: JSON.stringify(invoiceIdOrPayload),
    });
  },
  recordRefund(
    clientIdOrInvoiceId: string,
    paymentIdOrPayload: string | Record<string, unknown>,
    amount?: string | number,
    reason?: string,
    idempotencyKey?: string,
  ) {
    if (typeof paymentIdOrPayload === 'string') {
      return billingFetch(
        `/api/billing/clients/${encodeURIComponent(clientIdOrInvoiceId)}/payments/${encodeURIComponent(paymentIdOrPayload)}/refund`,
        {
          method: 'POST',
          headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
          body: JSON.stringify({ amount, reason }),
        },
      );
    }
    return billingFetch(`/api/billing/invoices/${encodeURIComponent(clientIdOrInvoiceId)}/refunds`, {
      method: 'POST',
      body: JSON.stringify(paymentIdOrPayload),
    });
  },
  requestCredit(
    clientIdOrInvoiceId: string,
    invoiceIdOrPayload: string | Record<string, unknown>,
    amount?: string | number,
    note?: string,
    idempotencyKey?: string,
  ) {
    if (typeof invoiceIdOrPayload === 'string') {
      return billingFetch(
        `/api/billing/clients/${encodeURIComponent(clientIdOrInvoiceId)}/invoices/${encodeURIComponent(invoiceIdOrPayload)}/credits`,
        {
          method: 'POST',
          headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
          body: JSON.stringify({ amount, reason: note }),
        },
      );
    }
    return billingFetch(`/api/billing/invoices/${encodeURIComponent(clientIdOrInvoiceId)}/credits`, {
      method: 'POST',
      body: JSON.stringify(invoiceIdOrPayload),
    });
  },
  decideCredit(
    clientIdOrCreditId: string,
    creditIdOrDecision: string | boolean,
    approved?: boolean,
  ) {
    if (approved !== undefined) {
      return billingFetch(
        `/api/billing/clients/${encodeURIComponent(clientIdOrCreditId)}/credits/${encodeURIComponent(String(creditIdOrDecision))}/decide`,
        {
          method: 'POST',
          body: JSON.stringify({ approved }),
        },
      );
    }
    return billingFetch(`/api/billing/credits/${encodeURIComponent(clientIdOrCreditId)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ decision: creditIdOrDecision }),
    });
  },
  async document(clientId: string, invoiceId: string): Promise<Blob> {
    const token = getStoredToken();
    const res = await fetch(
      apiEndpoint(`/api/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/pdf`),
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    if (!res.ok) {
      throw new BillingRequestError(`Unable to download invoice PDF (${res.status}).`, 'BILLING_ERROR', res.status);
    }
    return res.blob();
  },
};
