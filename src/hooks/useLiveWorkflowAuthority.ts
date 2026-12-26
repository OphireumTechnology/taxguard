import {
  useCallback,
  useEffect,
  useState
} from 'react';

import {
  LiveWorkflowAuthority,
  LiveWorkflowAuthoritySnapshot
} from '../services/liveWorkflowAuthority';

/**
 * Whether a newly mounted reader should load the shared authority. Not while this tax year is loading or has just
 * failed: that hydrate would republish 'loading' and remount the reader. A 'ready' snapshot is re-read quietly
 * (hydrate keeps it visible), so it is refreshed on mount as before. Sign-out clears the snapshot to 'idle'.
 */
export function shouldHydrateOnMount(
  current: Pick<LiveWorkflowAuthoritySnapshot, 'status' | 'taxYear'>,
  taxYear: number
): boolean {
  return current.taxYear !== taxYear || (current.status !== 'loading' && current.status !== 'error');
}

export function useLiveWorkflowAuthority(
  taxYear: number | null
) {

  const [
    state,
    setState
  ] = useState<LiveWorkflowAuthoritySnapshot>(
    LiveWorkflowAuthority.getSnapshot()
  );

  useEffect(() => {

    return LiveWorkflowAuthority.subscribe(
      setState
    );

  }, []);

  useEffect(() => {

    if (!taxYear) {
      return;
    }

    // Several components read the shared authority (the router and the dashboard it renders). Mounting another
    // reader must not hydrate again while this tax year is loading or has failed: a repeated
    // hydrate publishes 'loading', the router swaps the dashboard for its loading screen, the dashboard remounts
    // and hydrates again, endlessly. Explicit refresh() still re-reads the server.
    if (!shouldHydrateOnMount(LiveWorkflowAuthority.getSnapshot(), taxYear)) {
      return;
    }

    LiveWorkflowAuthority
      .hydrate(taxYear)
      .catch(() => {
        /*
         * Error is stored by authority service.
         *
         * Fail closed:
         * no stage becomes eligible.
         */
      });

  }, [taxYear]);

  const refresh =
    useCallback(async () => {

      if (!taxYear) {
        return null;
      }

      return LiveWorkflowAuthority
        .hydrate(taxYear);

    }, [taxYear]);

  return {
    ...state,

    refresh,

    canEnterStage:
      (stage: 1 | 2 | 3) =>
        LiveWorkflowAuthority
          .canEnterStage(stage),

    activeStage:
      LiveWorkflowAuthority
        .getActiveStage()
  };
}
