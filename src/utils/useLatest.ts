import { useCallback, useRef } from 'react';

/**
 * Call the returned function when a question is asked; it gives a function that says whether that question is still the
 * newest one. A slow answer about one client must never replace what is shown for the client opened after it.
 */
export function useLatest(): () => () => boolean {
  const asked = useRef(0);
  return useCallback(() => { const mine = ++asked.current; return () => mine === asked.current; }, []);
}
