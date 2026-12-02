import { apiRequest } from './api';

export const ISSUED_INVOICE_STATUSES: readonly string[] = [
  'ISSUED',
  'PARTIALLY_PAID',
  'PAST_DUE',
  'PAID',
  'VOIDED',
];

export interface InvoiceLine {
  lineNo: number;
  serviceCode?: string;
  description: string;
  quantity: string | number;
  unitRate: string | number;
  amount: string | number;
  rateOverrideReason?: string | null;
}

export interface InvoiceCredit {
  creditId: string;
  amount: string;
  reason: string;
  status: string;
  requestedBy: string;
}

export interface InvoicePayment {
  paymentId: string;
  amount: string;
  method: string;
  status: string;
  refundedAmount: string;
}

export interface Invoice {
  invoiceId: string;
  invoiceNumber?: string | null;
  clientId: string;
  status: string;
  total: string;
  amountPaid?: string;
  balanceDue: string;
  issueDate?: string | null;
  dueDate: string;
  rowVersion: number;
  reviewNote?: string | null;
  lines: InvoiceLine[];
  credits: InvoiceCredit[];
  payments: InvoicePayment[];
}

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

export class BillingRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'BillingRequestError';
  }
}

export function newBillingKey(): string {
  return `bill_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function billingMessage(error: unknown): string {
  if (error instanceof BillingRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'The billing service could not confirm this request.';
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const billingApi = {
  async aging(): Promise<{ clients: AgingRow[]; pendingApproval: number }> {
    return apiRequest('/billing/aging');
  },
  async catalog(): Promise<{ items: Array<{ serviceCode: string; name: string; baseFee: string; isActive?: boolean }> }> {
    return apiRequest('/billing/catalog');
  },
  async invoices(clientId: string): Promise<{ items: Invoice[] }> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices`);
  },
  async clientInvoices(clientId: string): Promise<{ items: Invoice[] }> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices`);
  },
  async create(clientId: string, dueDate: string, idempotencyKey: string): Promise<Invoice> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices`, {
      method: 'POST',
      body: JSON.stringify({ dueDate, idempotencyKey }),
    });
  },
  async addLine(
    clientId: string,
    invoiceId: string,
    line: { serviceCode: string; quantity: string; unitRate?: string; overrideReason?: string },
    idempotencyKey: string
  ): Promise<Invoice> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/lines`, {
      method: 'POST',
      body: JSON.stringify({ ...line, idempotencyKey }),
    });
  },
  async transition(
    clientId: string,
    invoiceId: string,
    action: 'submit' | 'approve' | 'return' | 'void',
    rowVersion: number,
    note?: string
  ): Promise<Invoice> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ rowVersion, note }),
    });
  },
  async recordPayment(
    clientId: string,
    invoiceId: string,
    amount: string,
    method: string,
    idempotencyKey: string
  ): Promise<Invoice> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/payments`, {
      method: 'POST',
      body: JSON.stringify({ amount, method, idempotencyKey }),
    });
  },
  async requestCredit(
    clientId: string,
    invoiceId: string,
    amount: string,
    reason: string,
    idempotencyKey: string
  ): Promise<Invoice> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/credits`, {
      method: 'POST',
      body: JSON.stringify({ amount, reason, idempotencyKey }),
    });
  },
  async decideCredit(clientId: string, creditId: string, approve: boolean): Promise<unknown> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/credits/${encodeURIComponent(creditId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ approve }),
    });
  },
  async recordRefund(
    clientId: string,
    paymentId: string,
    amount: string,
    reason: string,
    idempotencyKey: string
  ): Promise<unknown> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/payments/${encodeURIComponent(paymentId)}/refund`, {
      method: 'POST',
      body: JSON.stringify({ amount, reason, idempotencyKey }),
    });
  },
  async paySandbox(
    clientId: string,
    invoiceId: string,
    amount: string,
    cardNumber: string,
    idempotencyKey: string
  ): Promise<Invoice> {
    return apiRequest(`/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/pay-sandbox`, {
      method: 'POST',
      body: JSON.stringify({ amount, cardNumber, idempotencyKey }),
    });
  },
  async document(clientId: string, invoiceId: string): Promise<Blob> {
    const res = await fetch(`/api/billing/clients/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}/document`);
    return res.blob();
  },
};
