import { apiRequest } from './api';

export interface B2tMappingEntry {
  accountId: string;
  categoryCode: string;
  [key: string]: any;
}

export interface B2tMappingSet {
  setId: string;
  version: number;
  status: string;
  mappings: B2tMappingEntry[];
  [key: string]: any;
}

export interface B2tOverview {
  caseId?: string;
  taxYear?: number;
  bookIncomeCents?: number;
  taxableIncomeCents?: number;
  mappingSets: B2tMappingSet[];
  adjustments: Array<Record<string, any>>;
  mappings?: B2tMappingEntry[];
  status?: string;
  [key: string]: any;
}

export class BookToTaxRequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'B2T_ERROR') {
    super(message);
    this.name = 'BookToTaxRequestError';
    this.status = status;
    this.code = code;
  }
}

export function bookToTaxMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to complete book-to-tax operation.';
}

export function centsText(cents?: number | null): string {
  const value = typeof cents === 'number' && Number.isFinite(cents) ? cents / 100 : 0;
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

export function newB2tKey(): string {
  return 'b2t-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export const bookToTaxApi: Record<string, any> = new Proxy(
  {
    async getOverview(clientId: string, taxYear?: number) {
      const qs = taxYear ? `?taxYear=${taxYear}` : '';
      return apiRequest(`/api/book-to-tax/${encodeURIComponent(clientId)}${qs}`);
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/book-to-tax/${prop}`);
    },
  }
);
