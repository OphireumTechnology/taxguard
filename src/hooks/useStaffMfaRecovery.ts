import { useCallback, useEffect, useState } from 'react';
import { api } from '../services/api';
import type { User } from '../types';
import { canManageStaff, staffSessionKey } from './useStaffAccessDirectory';

export const RECOVERY_CATEGORIES = [
  'lost_device',
  'broken_device',
  'new_phone',
  'authenticator_reset',
  'security_incident',
] as const;

export type RecoveryCategory = (typeof RECOVERY_CATEGORIES)[number] | string;

export interface RecoveryInput {
  targetUid?: string;
  requestId?: string;
  category?: RecoveryCategory;
  reason?: string;
  ticketRef?: string;
  [key: string]: any;
}

export interface RecoveryRow {
  id: string;
  targetUid?: string;
  targetEmail?: string;
  targetName?: string;
  category?: RecoveryCategory;
  status: string;
  requestedBy?: string;
  approvedBy?: string | null;
  reason?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export function normalizeRecoveryInput(input: Partial<RecoveryInput>): RecoveryInput {
  return {
    ...input,
    targetUid: String(input.targetUid || '').trim(),
    requestId: input.requestId ? String(input.requestId).trim() : undefined,
    category: (input.category || 'lost_device') as RecoveryCategory,
    reason: String(input.reason || '').trim(),
    ...(input.ticketRef ? { ticketRef: String(input.ticketRef).trim() } : {}),
  };
}

export function recoveryCanApprove(row: RecoveryRow, actorOrId?: User | string | null): boolean {
  if (!actorOrId) return false;
  if (typeof actorOrId === 'string') {
    return row.status === 'pending_approval' && row.requestedBy !== actorOrId;
  }
  if (actorOrId.status !== 'active') return false;
  if (row.status !== 'pending_approval') return false;
  return Boolean(
    row.requestedBy !== actorOrId.id && ['admin', 'super_admin', 'super_administrator'].includes(actorOrId.role)
  );
}

export function validateRecoveryResult(value: unknown, ..._args: any[]): any {
  if (!value || typeof value !== 'object') return [];
  const items = (value as { items?: unknown }).items;
  return Array.isArray(items) ? (items as RecoveryRow[]) : value;
}

export function useStaffMfaRecovery(user?: User | any, ..._args: any[]): any {
  const [rows, setRows] = useState<RecoveryRow[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<Record<string, any>>({ status: '', limit: 25 });

  const allowed = canManageStaff(user);
  const sessionKey = staffSessionKey(user);

  const refresh = useCallback(async () => {
    if (!allowed) {
      setRows([]);
      return;
    }
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await api.staffAccess.recoveryHistory(query);
      const list = Array.isArray(res?.items) ? res.items : Array.isArray(res) ? res : [];
      setRows(list);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load MFA recovery history.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, [allowed, query]);

  useEffect(() => {
    void refresh();
  }, [sessionKey, refresh]);

  return {
    allowed,
    sessionKey,
    rows,
    items: rows,
    status,
    query,
    setStatus: (next: string) => setQuery((q) => ({ ...q, status: next, cursor: undefined })),
    setLimit: (limit: number) => setQuery((q) => ({ ...q, limit, cursor: undefined })),
    nextCursor: null as string | null,
    firstPage: () => setQuery((q) => ({ ...q, cursor: undefined })),
    nextPage: () => {},
    loading,
    error,
    refresh,
    reload: refresh,
  };
}
