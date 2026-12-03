import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';
import { safeCases, type AccountantCase } from '../components/workspace/accountantDashboardModel';

const ACCOUNTANT_ROLES = new Set([
  'accountant',
  'senior_accountant',
  'tax_accountant',
  'admin',
  'administrator',
  'founder',
  'super_admin',
  'super_administrator',
]);

export function accountantAccess(user: User | null, authState: string, token: string | null): boolean {
  return Boolean(
    authState === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      user.tenantId &&
      token &&
      ACCOUNTANT_ROLES.has(String(user.role || '').toLowerCase()),
  );
}

export function useAccountantDashboardData(user: User | null, authState: string, refresh: number) {
  const token = getStoredToken();
  const allowed = accountantAccess(user, authState, token);
  const session = `${user?.id || 'anon'}:${user?.tenantId || ''}:${token || ''}`;
  const [rows, setRows] = useState<AccountantCase[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailableFields, setUnavailableFields] = useState<string[]>([]);

  useEffect(() => {
    if (!allowed || !user?.tenantId) {
      setRows([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch('/api/workspace/accountant', {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Accountant dashboard data unavailable');
        const body = await res.json();
        setRows(safeCases(Array.isArray(body?.cases) ? body.cases : [], user.tenantId!));
        setUnavailableFields(Array.isArray(body?.unavailableFields) ? body.unavailableFields : []);
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Unable to load cases');
          setRows([]);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [allowed, user?.tenantId, token, refresh]);

  return { allowed, session, rows, loading, error, unavailableFields };
}
