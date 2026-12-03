import { LiveWorkflowApi } from './liveWorkflowApi';

export interface LiveWorkflowSnapshot {
  status: 'idle' | 'loading' | 'ready' | 'unavailable' | 'error';
  workflow: any;
  eligibility: any;
  error: string | null;
  taxYear: number;
  updatedAt: number;
}

type Listener = (snapshot: LiveWorkflowSnapshot) => void;

let snapshot: LiveWorkflowSnapshot = {
  status: 'idle',
  workflow: null,
  eligibility: null,
  error: null,
  taxYear: 2025,
  updatedAt: 0,
};

const listeners = new Set<Listener>();

function emit() {
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch {
      // ignore listener error
    }
  }
}

export const LiveWorkflowAuthority = {
  getSnapshot(): LiveWorkflowSnapshot {
    return snapshot;
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  seedFromServerBundle(workflow: any, eligibility: any, taxYear = 2025): void {
    snapshot = {
      status: 'ready',
      workflow,
      eligibility,
      error: null,
      taxYear,
      updatedAt: Date.now(),
    };
    emit();
  },
  async hydrate(taxYear = 2025): Promise<LiveWorkflowSnapshot> {
    snapshot = { ...snapshot, status: 'loading', taxYear, error: null };
    emit();
    try {
      const res = await LiveWorkflowApi.getWorkflowState(taxYear);
      snapshot = {
        status: 'ready',
        workflow: res?.workflow ?? res ?? null,
        eligibility: res?.eligibility ?? null,
        error: null,
        taxYear,
        updatedAt: Date.now(),
      };
    } catch (err: any) {
      snapshot = {
        status: 'unavailable',
        workflow: null,
        eligibility: null,
        error: err?.message || 'Workflow authority is unavailable.',
        taxYear,
        updatedAt: Date.now(),
      };
    }
    emit();
    return snapshot;
  },
  clear(): void {
    snapshot = {
      status: 'idle',
      workflow: null,
      eligibility: null,
      error: null,
      taxYear: 2025,
      updatedAt: Date.now(),
    };
    emit();
  },
};
