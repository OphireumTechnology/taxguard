import { apiRequest } from './api';

export interface B2tMappingSet {
  setId: string;
  version: number;
  status: string;
  mappings: Array<{ accountId: string; categoryCode: string }>;
}

export interface B2tAdjustment {
  adjustmentId: string;
  categoryCode: string;
  amountCents: number;
  adjustmentType: string;
  description: string;
  status: string;
}

export interface B2tWorkpaper {
  workpaperId: string;
  createdAt: string;
  status: string;
  reconciled: boolean;
  unmappedAccounts: number;
  generatedBy: string;
  snapshot: {
    categories: Array<{
      categoryCode: string;
      label: string;
      bookCents: number;
      adjustmentCents: number;
      taxBasisCents: number;
    }>;
    unmapped: Array<{ accountNumber: string; netCents: number }>;
  };
}

export interface B2tOverview {
  mappingSets: B2tMappingSet[];
  adjustments: B2tAdjustment[];
  workpapers: B2tWorkpaper[];
}

export class BookToTaxRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'BookToTaxRequestError';
  }
}

export function newB2tKey(): string {
  return `b2t_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function centsText(cents: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    (cents || 0) / 100
  );
}

export function bookToTaxMessage(error: unknown): string {
  if (error instanceof BookToTaxRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Book-to-tax service unavailable.';
}

export const bookToTaxApi = {
  async overview(clientId: string, taxYear: number, family: string): Promise<B2tOverview> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/${taxYear}/${encodeURIComponent(family)}/overview`);
  },
  async categories(family: string): Promise<{ items: Array<{ categoryCode: string; label: string }> }> {
    return apiRequest(`/book-to-tax/categories?family=${encodeURIComponent(family)}`);
  },
  async openSet(clientId: string, taxYear: number, family: string): Promise<B2tMappingSet> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/${taxYear}/${encodeURIComponent(family)}/sets`, {
      method: 'POST',
    });
  },
  async setMapping(clientId: string, setId: string, accountId: string, categoryCode: string | null): Promise<unknown> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/sets/${encodeURIComponent(setId)}/mappings`, {
      method: 'PUT',
      body: JSON.stringify({ accountId, categoryCode }),
    });
  },
  async reviewSet(clientId: string, setId: string, decision: 'submit' | 'approve' | 'reject', note?: string): Promise<unknown> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/sets/${encodeURIComponent(setId)}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
  async prepareAdjustment(
    clientId: string,
    payload: { taxYear: number; returnFamily: string; categoryCode: string; amount: string; adjustmentType: string; description: string },
    idempotencyKey: string
  ): Promise<unknown> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/adjustments`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  },
  async reviewAdjustment(clientId: string, adjustmentId: string, approve: boolean, note?: string): Promise<unknown> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/adjustments/${encodeURIComponent(adjustmentId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ approve, note }),
    });
  },
  async generateWorkpaper(clientId: string, taxYear: number, family: string): Promise<unknown> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/${taxYear}/${encodeURIComponent(family)}/workpapers`, {
      method: 'POST',
    });
  },
  async reviewWorkpaper(clientId: string, workpaperId: string, approve: boolean, note?: string): Promise<unknown> {
    return apiRequest(`/book-to-tax/${encodeURIComponent(clientId)}/workpapers/${encodeURIComponent(workpaperId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ approve, note }),
    });
  },
};
