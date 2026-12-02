import { LiveWorkflowApi } from './liveWorkflowApi';

export interface LiveWorkflowSnapshot {
  status: 'idle' | 'loading' | 'ready' | 'error';
  workflow?: any;
  eligibility?: any;
  error?: string;
}

let snapshot: LiveWorkflowSnapshot = { status: 'idle' };
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

export const LiveWorkflowAuthority = {
  getSnapshot: (): LiveWorkflowSnapshot => snapshot,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  seedFromServerBundle: (workflow: any, eligibility: any) => {
    snapshot = { status: 'ready', workflow, eligibility };
    notify();
  },
  hydrate: async (taxYear = 2025) => {
    snapshot = { ...snapshot, status: 'loading' };
    notify();
    try {
      const [stateRes, eligRes] = await Promise.all([
        LiveWorkflowApi.getState(taxYear).catch(() => null),
        LiveWorkflowApi.getEligibility(taxYear).catch(() => null),
      ]);
      snapshot = {
        status: 'ready',
        workflow: stateRes?.workflow || stateRes || { activeStage: 1, stage1: { status: 'IN_PROGRESS' } },
        eligibility: eligRes || {},
      };
      notify();
      return snapshot;
    } catch (err: any) {
      snapshot = { status: 'error', error: err?.message || 'Unable to load workflow state.' };
      notify();
      throw err;
    }
  },
  clear: () => {
    snapshot = { status: 'idle' };
    notify();
  },
};
