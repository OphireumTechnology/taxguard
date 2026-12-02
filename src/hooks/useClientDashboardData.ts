import { useEffect, useState } from 'react';
import type { User } from '../types';
import {
  emptyDashboardData,
  type ClientDashboardData,
} from '../components/portal/dashboard/clientDashboardModel';
import { api } from '../services/api';

export function useClientDashboardData(
  currentUser: User | null,
  authLifecycleState: string,
  clientId: string,
  selectedTaxYear: number,
  refreshTick = 0
): ClientDashboardData {
  const [data, setData] = useState<ClientDashboardData>(() => emptyDashboardData('loading'));

  useEffect(() => {
    let active = true;
    if (
      authLifecycleState !== 'AUTHENTICATED' ||
      !currentUser ||
      !clientId
    ) {
      setData(emptyDashboardData('unavailable'));
      return;
    }

    setData(emptyDashboardData('loading'));

    Promise.allSettled([
      api.documents.getByClient(clientId, selectedTaxYear),
      api.engagements.getByClient(clientId, selectedTaxYear),
      api.messages.getByClient(clientId),
      api.appointments.getByClient(clientId),
      api.invoices.getByClient(clientId),
    ]).then(([docs, engs, msgs, appts, invs]) => {
      if (!active) return;
      setData({
        documents: {
          status: 'ready',
          data: docs.status === 'fulfilled' && Array.isArray(docs.value) ? docs.value : [],
        },
        engagements: {
          status: 'ready',
          data: engs.status === 'fulfilled' && Array.isArray(engs.value) ? engs.value : [],
        },
        messages: {
          status: 'ready',
          data: msgs.status === 'fulfilled' && Array.isArray(msgs.value) ? msgs.value : [],
        },
        appointments: {
          status: 'ready',
          data: appts.status === 'fulfilled' && Array.isArray(appts.value) ? appts.value : [],
        },
        invoices: {
          status: 'ready',
          data: invs.status === 'fulfilled' && Array.isArray(invs.value) ? invs.value : [],
        },
        questionnaire: { status: 'ready', data: null },
        requirements: { status: 'ready', data: [] },
        requests: { status: 'ready', data: [] },
      });
    });

    return () => {
      active = false;
    };
  }, [authLifecycleState, currentUser, clientId, selectedTaxYear, refreshTick]);

  return data;
}
