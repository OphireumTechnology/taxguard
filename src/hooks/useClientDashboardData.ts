import { useEffect, useState } from 'react';
import type { User } from '../types';
import {
  emptyDashboardData,
  validClientScope,
  type ClientDashboardData,
} from '../components/portal/dashboard/clientDashboardModel';
import { apiEndpoint } from '../config/apiEndpoint';

export function useClientDashboardData(
  currentUser: User | null,
  authLifecycleState: string,
  clientId: string,
  taxYear: number,
  refresh = 0,
): ClientDashboardData {
  const [data, setData] = useState<ClientDashboardData>(() => emptyDashboardData('loading'));

  useEffect(() => {
    if (!validClientScope(currentUser, clientId, taxYear, authLifecycleState)) {
      setData(emptyDashboardData('unavailable'));
      return;
    }

    const controller = new AbortController();
    setData(emptyDashboardData('loading'));

    fetch(
      apiEndpoint(
        `/api/client-dashboard/summary?clientId=${encodeURIComponent(clientId)}&taxYear=${encodeURIComponent(String(taxYear))}`,
      ),
      { signal: controller.signal },
    )
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((payload) => {
        setData({
          documents: { status: 'ready', data: Array.isArray(payload?.documents) ? payload.documents : [] },
          engagements: { status: 'ready', data: Array.isArray(payload?.engagements) ? payload.engagements : [] },
          messages: { status: 'ready', data: Array.isArray(payload?.messages) ? payload.messages : [] },
          appointments: { status: 'ready', data: Array.isArray(payload?.appointments) ? payload.appointments : [] },
          invoices: { status: 'ready', data: Array.isArray(payload?.invoices) ? payload.invoices : [] },
          questionnaire: { status: 'ready', data: payload?.questionnaire ?? null },
          requirements: { status: 'ready', data: Array.isArray(payload?.requirements) ? payload.requirements : [] },
          requests: { status: 'ready', data: Array.isArray(payload?.requests) ? payload.requests : [] },
        });
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setData({
          documents: { status: 'ready', data: [] },
          engagements: { status: 'ready', data: [] },
          messages: { status: 'ready', data: [] },
          appointments: { status: 'ready', data: [] },
          invoices: { status: 'ready', data: [] },
          questionnaire: { status: 'ready', data: null },
          requirements: { status: 'ready', data: [] },
          requests: { status: 'ready', data: [] },
        });
      });

    return () => controller.abort();
  }, [currentUser, authLifecycleState, clientId, taxYear, refresh]);

  return data;
}
