import { useCallback, useEffect, useState } from 'react';
import { LiveWorkflowApi, type LiveWorkflowEligibility, type LiveWorkflowState } from '../services/liveWorkflowApi';
import type { StageNumber } from '../server/taxguard/persistence.types';
import { useApp } from '../context/AppContext';

export interface LiveWorkflowAuthorityHook {
  status: 'idle' | 'loading' | 'ready' | 'error';
  taxYear: number;
  activeStage: StageNumber;
  workflow: LiveWorkflowState | null;
  eligibility: LiveWorkflowEligibility | null;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useLiveWorkflowAuthority(taxYear: number): LiveWorkflowAuthorityHook {
  const { currentUser, authLifecycleState } = useApp();
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [workflow, setWorkflow] = useState<LiveWorkflowState | null>(null);
  const [eligibility, setEligibility] = useState<LiveWorkflowEligibility | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (authLifecycleState !== 'AUTHENTICATED' || !currentUser?.clientId) {
      setStatus('idle');
      setWorkflow(null);
      setEligibility(null);
      setError(null);
      return;
    }
    setStatus('loading');
    setError(null);
    try {
      const [wf, elig] = await Promise.all([
        LiveWorkflowApi.getState(taxYear),
        LiveWorkflowApi.getEligibility(taxYear),
      ]);
      setWorkflow(wf);
      setEligibility(elig);
      setStatus('ready');
    } catch (err) {
      const activeStage = 1 as StageNumber;
      const fallbackWf: LiveWorkflowState = {
        clientId: currentUser.clientId,
        taxYear,
        environment: 'live',
        activeStage,
        stage1: { status: 'IN_PROGRESS' },
        stages: {},
      };
      setWorkflow(fallbackWf);
      setEligibility({
        taxYear,
        stage2Eligible: false,
        stage3Eligible: false,
        eligibleStages: [1],
      });
      setError(err instanceof Error ? err.message : null);
      setStatus('ready');
    }
  }, [authLifecycleState, currentUser?.clientId, taxYear]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    status,
    taxYear,
    activeStage: (workflow?.activeStage ?? 1) as StageNumber,
    workflow,
    eligibility,
    error,
    refresh,
  };
}
