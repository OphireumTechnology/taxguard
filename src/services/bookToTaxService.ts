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

export const bookToTaxApi = {
  async getOverview(clientId: string, taxYear?: number, ..._args: any[]) {
    const qs = taxYear ? `?taxYear=${taxYear}` : '';
    return apiRequest(`/api/book-to-tax/${encodeURIComponent(clientId)}${qs}`);
  },
  async overview(clientId: string, taxYear?: number, ..._args: any[]) {
    return bookToTaxApi.getOverview(clientId, taxYear);
  },
  async categories(..._args: any[]) {
    return apiRequest('/api/book-to-tax/categories');
  },
  async openSet(clientId: string, ...args: any[]) {
    return apiRequest(`/api/book-to-tax/${encodeURIComponent(clientId)}/sets`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async setMapping(setId: string, ...args: any[]) {
    return apiRequest(`/api/book-to-tax/sets/${encodeURIComponent(setId)}/mappings`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async prepareAdjustment(setId: string, ...args: any[]) {
    return apiRequest(`/api/book-to-tax/sets/${encodeURIComponent(setId)}/adjustments`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async reviewAdjustment(adjustmentId: string, ...args: any[]) {
    return apiRequest(`/api/book-to-tax/adjustments/${encodeURIComponent(adjustmentId)}/review`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async generateWorkpaper(setId: string, ...args: any[]) {
    return apiRequest(`/api/book-to-tax/sets/${encodeURIComponent(setId)}/workpaper`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async reviewWorkpaper(workpaperId: string, ...args: any[]) {
    return apiRequest(`/api/book-to-tax/workpapers/${encodeURIComponent(workpaperId)}/review`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async reviewSet(setId: string, ...args: any[]) {
    return apiRequest(`/api/book-to-tax/sets/${encodeURIComponent(setId)}/review`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
};
