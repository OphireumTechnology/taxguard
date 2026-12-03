import { useCallback, useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import { useApp } from '../context/AppContext';

export interface LiveWorkflowAuthorityState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  taxYear: number;
  activeStage: number | null;
  workflow: any | null;
  eligibility: any | null;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useLiveWorkflowAuthority(taxYear: number): LiveWorkflowAuthorityState {
  const { currentUser, authLifecycleState } = useApp();
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('loading');
  const [workflow, setWorkflow] = useState<any | null>(null);
  const [eligibility, setEligibility] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = getStoredToken();
    if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || !token) {
      setWorkflow(null);
      setEligibility(null);
      setError('Authenticated client session is required.');
      setStatus('error');
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const res = await fetch(`/api/workflow/authority?taxYear=${taxYear}`, {
        headers: { Authorization: `Bearer ${token}`, 'x-session-token': token },
      });
      if (!res.ok) throw new Error('Authoritative workflow state could not be verified.');
      const data = await res.json();
      setWorkflow(data?.workflow ?? null);
      setEligibility(data?.eligibility ?? null);
      setStatus('ready');
    } catch (e) {
      setWorkflow(null);
      setEligibility(null);
      setError(e instanceof Error ? e.message : 'Authoritative workflow state could not be verified.');
      setStatus('error');
    }
  }, [authLifecycleState, currentUser, taxYear]);

  useEffect(() => {
    void load();
  }, [load]);

  return {
    status,
    taxYear,
    activeStage: typeof workflow?.activeStage === 'number' ? workflow.activeStage : null,
    workflow,
    eligibility,
    error,
    refresh: load,
  };
}
