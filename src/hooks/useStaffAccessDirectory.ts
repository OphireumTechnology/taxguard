import { useCallback, useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';
import type { StaffInvitationRecord, StaffMemberRecord } from '../types/staffAccess';

const STAFF_ADMIN_ROLES = new Set(['admin', 'administrator', 'founder', 'super_admin', 'super_administrator']);

export function staffSessionKey(user: User | null, authStatus: string, token: string | null): string {
  return `${authStatus}:${user?.id || 'anon'}:${user?.tenantId || ''}:${token || ''}`;
}

export function canManageStaff(user: User | null, authStatus: string, token: string | null): boolean {
  return Boolean(
    authStatus === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      token &&
      STAFF_ADMIN_ROLES.has(String(user.role || '').toLowerCase()),
  );
}

export function useStaffAccessDirectory(user: User | null, authStatus: string, externalRefresh = 0) {
  const token = getStoredToken();
  const sessionKey = staffSessionKey(user, authStatus, token);
  const allowed = canManageStaff(user, authStatus, token);
  const [kind, setKind] = useState<'members' | 'invitations'>('members');
  const [query, setQuery] = useState<{ status?: string; limit: number; cursor?: string }>({ limit: 25 });
  const [reloadTick, setReloadTick] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'unavailable' | 'error'>('loading');
  const [items, setItems] = useState<Array<StaffMemberRecord | StaffInvitationRecord>>([]);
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
    const qs = new URLSearchParams({ kind, limit: String(query.limit) });
    if (query.status) qs.set('status', query.status);
    if (query.cursor) qs.set('cursor', query.cursor);

    fetch(`/api/staff-access/directory?${qs.toString()}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (res.status === 503) {
          setStatus('unavailable');
          setItems([]);
          return;
        }
        if (!res.ok) throw new Error('Directory failed');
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
  }, [allowed, kind, query.status, query.limit, query.cursor, token, externalRefresh, reloadTick]);

  return {
    allowed,
    sessionKey,
    kind,
    setKind,
    query,
    setStatus: (s: string) => setQuery((q) => ({ ...q, status: s || undefined, cursor: undefined })),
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
