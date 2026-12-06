import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export interface PracticeSearchMatch {
  entityType: 'client' | 'case' | 'task' | 'document_request' | string;
  id: string;
  label: string;
  clientId: string;
  taxYear?: number | null;
  status: string;
}

export interface PracticeSearch {
  query: string;
  totalMatches: number;
  matches: PracticeSearchMatch[];
}

export class PracticeRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const practiceService = {
  async search(query: string, limit = 50): Promise<PracticeSearch> {
    const token = getStoredToken();
    const res = await fetch(
      apiEndpoint(
        `/api/practice/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(String(limit))}`,
      ),
      {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      },
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new PracticeRequestError(err?.error || `Search failed (${res.status}).`, res.status);
    }
    return res.json();
  },
};
