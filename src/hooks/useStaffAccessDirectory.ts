import { useCallback, useEffect, useState } from 'react';
import type { User } from '../types';
import type { StaffInvitationRecord, StaffMemberRecord } from '../types/staffAccess';
import { apiEndpoint } from '../config/apiEndpoint';

export function canManageStaff(
  user: User | null,
  authStatus: string,
  token?: string | null,
): boolean {
  if (token !== undefined && !token) return false;
  return Boolean(
    authStatus === 'AUTHENTICATED' &&
      user &&
      ['admin', 'super_admin', 'super_administrator'].includes(user.role) &&
      user.status === 'active',
  );
}

export function staffSessionKey(
  user: User | null,
  authStatus: string,
  token: string | null,
): string {
  return `${user?.id ?? 'anon'}:${user?.tenantId ?? 'none'}:${authStatus}:${token ? 'tok' : 'no'}`;
}

export function useStaffAccessDirectory(
  user: User | null,
  authStatus: string,
  refreshTick = 0,
) {
  const allowed = canManageStaff(user, authStatus);
  const token = typeof window !== 'undefined' ? window.localStorage.getItem('taxguard_auth_token') : null;
  const sessionKey = staffSessionKey(user, authStatus, token);

  const [kind, setKind] = useState<'members' | 'invitations'>('members');
  const [query, setQuery] = useState<{ status?: string; limit?: number; cursor?: string }>({
    status: '',
    limit: 25,
  });
  const [localRefresh, setLocalRefresh] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'unavailable' | 'error'>('loading');
  const [items, setItems] = useState<Array<StaffMemberRecord | StaffInvitationRecord>>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);

  const refresh = useCallback(() => setLocalRefresh((n) => n + 1), []);
  const setStatusFilter = useCallback(
    (s: string) => setQuery((q) => ({ ...q, status: s, cursor: undefined })),
    [],
  );
  const setLimit = useCallback(
    (limit: number) => setQuery((q) => ({ ...q, limit, cursor: undefined })),
    [],
  );
  const firstPage = useCallback(() => setQuery((q) => ({ ...q, cursor: undefined })), []);
  const nextPage = useCallback(() => {
    if (nextCursor) setQuery((q) => ({ ...q, cursor: nextCursor }));
  }, [nextCursor]);

  useEffect(() => {
    if (!allowed) {
      setStatus('unavailable');
      setItems([]);
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    const params = new URLSearchParams();
    params.set('kind', kind);
    if (query.status) params.set('status', query.status);
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);

    fetch(apiEndpoint(`/api/staff-access/directory?${params.toString()}`), {
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        const list = Array.isArray(data?.items) ? data.items : [];
        setItems(list);
        setNextCursor(data?.nextCursor ?? null);
        setStatus(list.length === 0 ? 'empty' : 'ready');
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setItems([]);
        setStatus('empty');
      });
    return () => controller.abort();
  }, [allowed, kind, query.status, query.limit, query.cursor, refreshTick, localRefresh]);

  return {
    allowed,
    sessionKey,
    kind,
    setKind,
    query,
    setStatus: setStatusFilter,
    setLimit,
    firstPage,
    nextPage,
    nextCursor,
    status,
    items,
    refresh,
  };
}
