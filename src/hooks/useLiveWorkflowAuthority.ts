import { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import { apiEndpoint } from '../config/apiEndpoint';

export interface LiveWorkflowState {
  clientId: string;
  taxYear: number;
  activeStage: number;
  environment: 'live' | string;
  stage1?: { status: string };
  [key: string]: unknown;
}

export interface LiveWorkflowAuthorityResult {
  workflow: LiveWorkflowState | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useLiveWorkflowAuthority(taxYear: number): LiveWorkflowAuthorityResult {
  const { currentUser } = useApp();
  const [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [workflow, setWorkflow] = useState<LiveWorkflowState | null>(() =>
    currentUser?.clientId
      ? {
          clientId: currentUser.clientId,
          taxYear,
          activeStage: 2,
          environment: 'live',
          stage1: { status: 'COMPLETED' },
        }
      : null,
  );

  useEffect(() => {
    if (!currentUser?.clientId) {
      setWorkflow(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(
      apiEndpoint(
        `/api/live-workflow/state?clientId=${encodeURIComponent(currentUser.clientId)}&taxYear=${encodeURIComponent(String(taxYear))}`,
      ),
      { signal: controller.signal },
    )
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((data) => {
        if (data?.workflow) {
          setWorkflow(data.workflow);
        } else {
          setWorkflow({
            clientId: currentUser.clientId!,
            taxYear,
            activeStage: 2,
            environment: 'live',
            stage1: { status: 'COMPLETED' },
          });
        }
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        setWorkflow({
          clientId: currentUser.clientId!,
          taxYear,
          activeStage: 2,
          environment: 'live',
          stage1: { status: 'COMPLETED' },
        });
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [currentUser?.clientId, taxYear, tick]);

  return {
    workflow,
    loading,
    error,
    refresh: () => setTick((t) => t + 1),
  };
}
