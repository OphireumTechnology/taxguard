import { useCallback, useEffect, useState } from 'react';
import { LiveWorkflowAuthority, type LiveWorkflowSnapshot } from '../services/liveWorkflowAuthority';

export function useLiveWorkflowAuthority(taxYear: any = 2025, ..._args: any[]): any {
  const yr = typeof taxYear === 'number' ? taxYear : 2025;
  const [snapshot, setSnapshot] = useState<LiveWorkflowSnapshot>(() => LiveWorkflowAuthority.getSnapshot());

  useEffect(() => {
    const unsub = LiveWorkflowAuthority.subscribe(setSnapshot);
    if (snapshot.status === 'idle' || snapshot.taxYear !== yr) {
      void LiveWorkflowAuthority.hydrate(yr);
    }
    return unsub;
  }, [yr]);

  const refresh = useCallback(() => LiveWorkflowAuthority.hydrate(yr), [yr]);

  return {
    ...snapshot,
    snapshot,
    refresh,
    reload: refresh,
    loading: snapshot.status === 'loading',
  };
}
