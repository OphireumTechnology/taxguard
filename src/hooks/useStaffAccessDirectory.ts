import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { User } from '../types';
import type { StaffInvitationRecord, StaffMemberRecord } from '../types/staffAccess';

export function staffSessionKey(user?: User | null, ..._args: any[]): string {
  return `${user?.id ?? 'anon'}:${user?.role ?? 'guest'}:${user?.tenantId ?? 'default'}:${user?.lastLoginAt ?? ''}`;
}

export function canManageStaff(user?: User | null, ..._args: any[]): boolean {
  return Boolean(
    user &&
      user.status === 'active' &&
      ['admin', 'super_admin', 'super_administrator', 'practice_manager'].includes(user.role)
  );
}

export function useStaffAccessDirectory(user?: User | null, ..._args: any[]): any {
  const [members, setMembers] = useState<StaffMemberRecord[]>([]);
  const [invitations, setInvitations] = useState<StaffInvitationRecord[]>([]);
  const [kind, setKind] = useState<'members' | 'invitations'>('members');
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState<Record<string, any>>({ limit: 25 });

  const key = staffSessionKey(user);
  const allowed = canManageStaff(user);

  const refresh = useCallback(async () => {
    if (!allowed) {
      setMembers([]);
      setInvitations([]);
      return;
    }
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest<{ members?: StaffMemberRecord[]; invitations?: StaffInvitationRecord[] }>(
        '/api/admin/staff/directory'
      );
      setMembers(Array.isArray(res?.members) ? res.members : []);
      setInvitations(Array.isArray(res?.invitations) ? res.invitations : []);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load staff access directory.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useEffect(() => {
    void refresh();
  }, [key, refresh]);

  return {
    allowed,
    kind,
    setKind,
    members,
    invitations,
    items: kind === 'invitations' ? invitations : members,
    status,
    query,
    setQuery,
    nextCursor: null as string | null,
    firstPage: () => setQuery((q) => ({ ...q, cursor: undefined })),
    nextPage: () => {},
    loading,
    error,
    refresh,
    reload: refresh,
    sessionKey: key,
  };
}
