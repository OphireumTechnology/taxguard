import { useEffect, useState } from 'react';
import type { User } from '../types';
import type { AccountantCase } from '../components/workspace/accountantDashboardModel';
import { api } from '../services/api';

const ACCOUNTANT_ROLES = new Set([
  'accountant',
  'cpa',
  'tax_preparer',
  'preparer',
  'admin',
  'super_admin',
  'super_administrator',
]);

export function accountantAccess(
  user: User | null | undefined,
  authLifecycleState: string
): boolean {
  return Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      ACCOUNTANT_ROLES.has(user.role)
  );
}

export function useAccountantDashboardData(
  currentUser: User | null,
  authLifecycleState: string,
  refresh = 0
) {
  const allowed = accountantAccess(currentUser, authLifecycleState);
  const session = `${currentUser?.id || ''}:${currentUser?.tenantId || ''}:${authLifecycleState}`;
  const [rows, setRows] = useState<AccountantCase[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailableFields] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    if (!allowed) {
      setRows([]);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    api.accountant
      ?.getCases?.()
      .then((res: any) => {
        if (!active) return;
        setRows(Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : []);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setRows([]);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [allowed, session, refresh]);

  return { allowed, session, rows, loading, error, unavailableFields };
}
