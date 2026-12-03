import { useEffect, useState } from 'react';
import {
  emptyDashboardData,
  type ClientDashboardData,
} from '../components/portal/dashboard/clientDashboardModel';
import { getStoredToken } from '../services/api';
import type { User } from '../types';

export function useClientDashboardData(
  user: User | null,
  authLifecycleState: string,
  clientId: string,
  taxYear: number,
  refresh: number,
): ClientDashboardData {
  const [data, setData] = useState<ClientDashboardData>(() => emptyDashboardData('loading'));

  useEffect(() => {
    const token = getStoredToken();
    if (authLifecycleState !== 'AUTHENTICATED' || !user || !clientId || !token) {
      setData(emptyDashboardData('unavailable'));
      return;
    }
    const controller = new AbortController();
    setData(emptyDashboardData('loading'));
    fetch(`/api/client/dashboard?clientId=${encodeURIComponent(clientId)}&taxYear=${taxYear}`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}`, 'x-session-token': token },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Dashboard read unavailable');
        const body = await res.json();
        setData({
          documents: { status: 'ready', data: Array.isArray(body?.documents) ? body.documents : [] },
          engagements: { status: 'ready', data: Array.isArray(body?.engagements) ? body.engagements : [] },
          messages: { status: 'ready', data: Array.isArray(body?.messages) ? body.messages : [] },
          appointments: { status: 'ready', data: Array.isArray(body?.appointments) ? body.appointments : [] },
          invoices: { status: 'ready', data: Array.isArray(body?.invoices) ? body.invoices : [] },
          questionnaire: { status: 'ready', data: body?.questionnaire ?? null },
          requirements: { status: 'ready', data: Array.isArray(body?.requirements) ? body.requirements : [] },
          requests: { status: 'ready', data: Array.isArray(body?.requests) ? body.requests : [] },
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setData(emptyDashboardData('unavailable'));
        }
      });
    return () => controller.abort();
  }, [user, authLifecycleState, clientId, taxYear, refresh]);

  return data;
}
