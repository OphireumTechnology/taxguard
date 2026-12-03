import { useCallback, useEffect, useState } from 'react';

export function useHashView<T extends string>(
  first: any,
  second?: any,
  third?: any
): [T, (next: T) => void] {
  const allowedViews: readonly string[] | undefined = Array.isArray(second) ? second : undefined;
  const defaultView: T = (third !== undefined ? third : Array.isArray(second) ? first : second ?? first) as T;

  const readHash = useCallback((): T => {
    if (typeof window === 'undefined') return defaultView;
    const raw = (window.location.hash || '').replace(/^#\/?/, '').trim();
    if (!raw) return defaultView;
    if (!allowedViews || allowedViews.includes(raw)) {
      return raw as T;
    }
    return defaultView;
  }, [defaultView, allowedViews]);

  const [view, setViewState] = useState<T>(readHash);

  useEffect(() => {
    const onHashChange = () => setViewState(readHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [readHash]);

  const setView = useCallback((next: T) => {
    setViewState(next);
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${next}`);
      } catch {
        // ignore history error
      }
    }
  }, []);

  return [view, setView];
}
