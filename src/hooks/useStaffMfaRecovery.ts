import { useCallback, useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';
import type { StaffRecoveryQuery } from '../types/staffRecovery';
import { canManageStaff, staffSessionKey } from './useStaffAccessDirectory';

export const RECOVERY_CATEGORIES = [
  'lost_authenticator',
  'damaged_device',
  'replaced_device',
  'locked_out',
] as const;

export type RecoveryCategory = (typeof RECOVERY_CATEGORIES)[number];

export interface RecoveryInput {
  requestId: string;
  targetUid: string;
  reasonCategory: RecoveryCategory;
  reason: string;
}

export interface RecoveryRow {
  requestId: string;
  targetUid: string;
  targetName?: string;
  targetRole?: string;
  status: string;
  reasonCategory: RecoveryCategory;
  reason: string;
  makerUid: string;
  checkerUid?: string | null;
  createdAt: string;
  approvedAt?: string | null;
  completedAt?: string | null;
  completedBy?: string | null;
  cancelledAt?: string | null;
  jobStatus: 'pending' | 'leased' | 'reset_verified' | 'enrollment_verified' | 'completed' | 'failed' | null;
  jobAttempts?: number;
  jobLastError?: string | null;
  actions: {
    complete?: boolean;
    retry?: boolean;
    cancel?: boolean;
    [key: string]: boolean | undefined;
  };
}

export function normalizeRecoveryInput(raw: RecoveryInput): RecoveryInput {
  const targetUid = raw.targetUid.trim();
  const reason = raw.reason.trim();
  if (!targetUid || !reason || reason.length > 1000) {
    throw new Error('Target staff UID and a recorded reason are required.');
  }
  return {
    requestId: raw.requestId,
    targetUid,
    reasonCategory: RECOVERY_CATEGORIES.includes(raw.reasonCategory) ? raw.reasonCategory : 'lost_authenticator',
    reason,
  };
}

export function recoveryCanApprove(row: RecoveryRow, actorUid?: string): boolean {
  return row.status === 'pending_approval' && Boolean(actorUid) && row.makerUid !== actorUid && row.targetUid !== actorUid;
}

export function validateRecoveryResult(
  value: any,
  requestId: string,
  targetUid: string,
  expectedStatus: string,
) {
  if (!value || value.requestId !== requestId || value.targetUid !== targetUid || value.status !== expectedStatus) {
    throw new Error('Recovery action confirmation could not be verified.');
  }
}

export function useStaffMfaRecovery(user: User | null, authStatus: string, externalRefresh = 0) {
  const token = getStoredToken();
  const sessionKey = staffSessionKey(user, authStatus, token);
  const allowed = canManageStaff(user, authStatus, token);
  const [query, setQuery] = useState<StaffRecoveryQuery>({ limit: 25 });
  const [reloadTick, setReloadTick] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'unavailable' | 'error'>('loading');
  const [items, setItems] = useState<RecoveryRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const refresh = useCallback(() => setReloadTick((n) => n + 1), []);

  useEffect(() => {
    if (!allowed) {
      setStatus('unavailable');
      setItems([]);
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    const qs = new URLSearchParams({ limit: String(query.limit ?? 25) });
    if (query.status) qs.set('status', query.status);
    if (query.cursor) qs.set('cursor', query.cursor);

    fetch(`/api/staff-access/recovery?${qs.toString()}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (res.status === 503) {
          setStatus('unavailable');
          setItems([]);
          return;
        }
        if (!res.ok) throw new Error('Failed');
        const body = await res.json();
        const rows = Array.isArray(body?.items) ? body.items : [];
        setItems(rows);
        setNextCursor(body?.nextCursor ?? null);
        setStatus(rows.length === 0 ? 'empty' : 'ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('error');
          setItems([]);
        }
      });
    return () => controller.abort();
  }, [allowed, query.status, query.limit, query.cursor, token, externalRefresh, reloadTick]);

  return {
    allowed,
    sessionKey,
    query,
    setStatus: (s: StaffRecoveryQuery['status']) => setQuery((q) => ({ ...q, status: s || undefined, cursor: undefined })),
    setLimit: (limit: number) => setQuery((q) => ({ ...q, limit, cursor: undefined })),
    firstPage: () => setQuery((q) => ({ ...q, cursor: undefined })),
    nextPage: () => {
      if (nextCursor) setQuery((q) => ({ ...q, cursor: nextCursor }));
    },
    nextCursor,
    status,
    items,
    refresh,
  };
}
