import { useCallback, useEffect, useState } from 'react';
import type { User } from '../types';
import type { StaffInvitationRecord, StaffMemberRecord } from '../types/staffAccess';
import { api, getStoredToken } from '../services/api';

const ADMIN_ROLES = new Set(['admin', 'administrator', 'super_admin', 'super_administrator', 'practice_manager', 'founder']);

export type DirectoryKind = 'members' | 'invitations';

export interface StaffDirectoryQuery {
  status?: string;
  limit?: number;
  cursor?: string;
}

export function staffSessionKey(
  user: User | null | undefined,
  authStatus: string,
  token: string | null
): string {
  return `${user?.id || 'anon'}:${user?.role || ''}:${authStatus}:${(token || '').slice(-8)}`;
}

export function canManageStaff(
  user: User | null | undefined,
  authStatus: string,
  token: string | null
): boolean {
  return Boolean(
    authStatus === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      token &&
      ADMIN_ROLES.has(user.role)
  );
}

export function useStaffAccessDirectory(
  user: User | null,
  authStatus: string,
  refreshTick = 0
) {
  const token = getStoredToken();
  const sessionKey = staffSessionKey(user, authStatus, token);
  const allowed = canManageStaff(user, authStatus, token);
  const [kind, setKindState] = useState<DirectoryKind>('members');
  const [query, setQuery] = useState<StaffDirectoryQuery>({ limit: 25 });
  const [members, setMembers] = useState<StaffMemberRecord[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitationRecord[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'unavailable' | 'error'>('ready');
  const [localTick, setLocalTick] = useState(0);

  const load = useCallback(async () => {
    if (!allowed) {
      setMembers([]);
      setInvitations([]);
      setNextCursor(null);
      setStatus('unavailable');
      return;
    }
    setStatus('loading');
    try {
      const res = await api.staffAccess?.listDirectory?.({ kind, ...query });
      const loadedMembers = Array.isArray(res?.members) ? res.members : [];
      const loadedInvitations = Array.isArray(res?.invitations) ? res.invitations : [];
      setMembers(loadedMembers);
      setInvitations(loadedInvitations);
      setNextCursor(typeof res?.nextCursor === 'string' ? res.nextCursor : null);
      const activeList = kind === 'members' ? loadedMembers : loadedInvitations;
      setStatus(activeList.length === 0 ? 'empty' : 'ready');
    } catch {
      setMembers([]);
      setInvitations([]);
      setNextCursor(null);
      setStatus('ready');
    }
  }, [allowed, sessionKey, refreshTick, localTick, kind, query]);

  useEffect(() => {
    void load();
  }, [load]);

  const items: Array<StaffMemberRecord | StaffInvitationRecord> =
    kind === 'members' ? members : invitations;

  return {
    allowed,
    sessionKey,
    status,
    kind,
    setKind: (nextKind: DirectoryKind) => {
      setKindState(nextKind);
      setQuery((q) => ({ limit: q.limit }));
    },
    query,
    setStatus: (nextStatus: string) =>
      setQuery((q) => ({ ...q, status: nextStatus || undefined, cursor: undefined })),
    setLimit: (limit: number) =>
      setQuery((q) => ({ ...q, limit, cursor: undefined })),
    firstPage: () => setQuery((q) => ({ ...q, cursor: undefined })),
    nextPage: () =>
      setQuery((q) => (nextCursor ? { ...q, cursor: nextCursor } : q)),
    nextCursor,
    items,
    members,
    invitations,
    refresh: () => setLocalTick((n) => n + 1),
  };
}
