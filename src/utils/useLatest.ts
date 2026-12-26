import { useCallback, useRef } from 'react';

/**
 * Call the returned function when a question is asked; it gives a function that says whether that question is still the
 * newest one. A slow answer about one client must never replace what is shown for the client opened after it.
 */
export function useLatest(): () => () => boolean {
  const asked = useRef(0);
  return useCallback(() => { const mine = ++asked.current; return () => mine === asked.current; }, []);
}

/**
 * The function of the newest drawing, under one name that never changes. A save that ends after the person chose another
 * filter must fetch the list for that filter, not the one that was open when it started.
 */
export function useNewest<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const newest = useRef(fn); newest.current = fn;
  return useCallback((...args: A) => newest.current(...args), []);
}
