import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export interface B2tMappingSet {
  setId: string;
  version: number;
  status: string;
  rowVersion?: number;
  reviewerNote?: string | null;
  mappings: Array<{ accountId: string; categoryCode: string }>;
}

export interface B2tWorkpaper {
  workpaperId: string;
  status: string;
  rowVersion?: number;
  createdAt: string;
  reconciled: boolean;
  unmappedAccounts: number;
  generatedBy: string;
  reviewerNote?: string | null;
  snapshot: {
    categories: Array<{
      categoryCode: string;
      label: string;
      bookCents: number;
      adjustmentCents: number;
      taxBasisCents: number;
    }>;
    unmapped: Array<{
      accountNumber: string;
      netCents: number;
    }>;
  };
}

export interface B2tOverview {
  taxYear: number;
  clientId: string;
  mappingSets: B2tMappingSet[];
  adjustments: Array<{
    adjustmentId: string;
    categoryCode: string;
    adjustmentType: string;
    description: string;
    amountCents: number;
    status: string;
    rowVersion?: number;
    reviewerNote?: string | null;
  }>;
  workpapers: B2tWorkpaper[];
}

export class BookToTaxRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'BookToTaxRequestError';
    this.status = status;
    this.code = code;
  }
}

export function newB2tKey(): string {
  return 'b2t-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function centsText(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = (abs / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${neg ? '-' : ''}$${dollars}`;
}

export function bookToTaxMessage(err: unknown): string {
  if (err instanceof BookToTaxRequestError) {
    switch (err.code) {
      case 'BOOK_TO_TAX_UNAVAILABLE':
        return 'Book-to-tax workspace is not enabled in this environment.';
      case 'VERSION_CONFLICT':
        return 'Record changed since last load. Refresh and try again.';
      default:
        return err.message || 'Book-to-tax request failed.';
    }
  }
  return err instanceof Error ? err.message : 'Book-to-tax request failed.';
}

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; key?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new BookToTaxRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/book-to-tax${path}`), {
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
    throw new BookToTaxRequestError(res.status, data?.code || 'B2T_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const bookToTaxApi = {
  overview(clientId: string, taxYear: number, returnFamily?: string): Promise<B2tOverview> {
    const q = new URLSearchParams({ taxYear: String(taxYear), ...(returnFamily ? { returnFamily } : {}) });
    return call('GET', `/clients/${encodeURIComponent(clientId)}/overview?${q.toString()}`);
  },

  categories(returnFamily?: string): Promise<{ items: Array<{ categoryCode: string; label: string; schedule?: string }> }> {
    const q = returnFamily ? `?returnFamily=${encodeURIComponent(returnFamily)}` : '';
    return call('GET', `/categories${q}`);
  },

  openSet(clientId: string, taxYear: number, returnFamily?: string, key?: string): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/sets`, {
      body: { taxYear, ...(returnFamily ? { returnFamily } : {}) },
      key,
    });
  },

  setMapping(
    clientId: string,
    setId: string,
    accountId: string,
    categoryCode: string | null,
    rowVersion?: number
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/sets/${encodeURIComponent(setId)}/mappings`, {
      body: { accountId, categoryCode, ...(rowVersion !== undefined ? { rowVersion } : {}) },
    });
  },

  reviewSet(
    clientId: string,
    setId: string,
    decision: 'submit' | 'approve' | 'return' | 'reject',
    noteOrVersion?: string | number,
    note?: string
  ): Promise<unknown> {
    const resolvedNote = typeof noteOrVersion === 'string' ? noteOrVersion : note;
    const rowVersion = typeof noteOrVersion === 'number' ? noteOrVersion : undefined;
    return call('POST', `/clients/${encodeURIComponent(clientId)}/sets/${encodeURIComponent(setId)}/review`, {
      body: {
        decision,
        ...(rowVersion !== undefined ? { rowVersion } : {}),
        ...(resolvedNote ? { note: resolvedNote } : {}),
      },
    });
  },

  prepareAdjustment(
    clientId: string,
    body: {
      taxYear: number;
      returnFamily: string;
      categoryCode: string;
      amount: string;
      adjustmentType: string;
      description: string;
    },
    key: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/adjustments`, {
      body,
      key,
    });
  },

  reviewAdjustment(
    clientId: string,
    adjustmentId: string,
    decisionOrApproved: boolean | 'approve' | 'return' | 'reject',
    noteOrVersion?: string | number,
    note?: string
  ): Promise<unknown> {
    const decision =
      typeof decisionOrApproved === 'boolean'
        ? decisionOrApproved
          ? 'approve'
          : 'reject'
        : decisionOrApproved;
    const resolvedNote = typeof noteOrVersion === 'string' ? noteOrVersion : note;
    const rowVersion = typeof noteOrVersion === 'number' ? noteOrVersion : undefined;
    return call('POST', `/clients/${encodeURIComponent(clientId)}/adjustments/${encodeURIComponent(adjustmentId)}/review`, {
      body: {
        decision,
        ...(rowVersion !== undefined ? { rowVersion } : {}),
        ...(resolvedNote ? { note: resolvedNote } : {}),
      },
    });
  },

  generateWorkpaper(clientId: string, taxYear: number, returnFamily?: string, key?: string): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/workpaper`, {
      body: { taxYear, ...(returnFamily ? { returnFamily } : {}) },
      key,
    });
  },

  reviewWorkpaper(
    clientId: string,
    workpaperId: string,
    decisionOrApproved: boolean | 'approve' | 'return' | 'reject',
    noteOrVersion?: string | number,
    note?: string
  ): Promise<unknown> {
    const decision =
      typeof decisionOrApproved === 'boolean'
        ? decisionOrApproved
          ? 'approve'
          : 'reject'
        : decisionOrApproved;
    const resolvedNote = typeof noteOrVersion === 'string' ? noteOrVersion : note;
    const rowVersion = typeof noteOrVersion === 'number' ? noteOrVersion : undefined;
    return call('POST', `/clients/${encodeURIComponent(clientId)}/workpapers/${encodeURIComponent(workpaperId)}/review`, {
      body: {
        decision,
        ...(rowVersion !== undefined ? { rowVersion } : {}),
        ...(resolvedNote ? { note: resolvedNote } : {}),
      },
    });
  },
};
