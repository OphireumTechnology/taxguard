import { useCallback, useEffect, useState } from 'react';

export function useHashView<T extends string>(
  paramName: string,
  allowedValues: readonly T[],
  defaultValue: T,
): [T, (next: T) => void] {
  const readFromHash = useCallback((): T => {
    if (typeof window === 'undefined') return defaultValue;
    try {
      const hash = window.location.hash.replace(/^#/, '');
      const queryPart = hash.includes('?') ? hash.split('?')[1] : window.location.search.replace(/^\?/, '');
      const params = new URLSearchParams(queryPart);
      const candidate = params.get(paramName) as T | null;
      if (candidate && allowedValues.includes(candidate)) {
        return candidate;
      }
    } catch {
      // Fallback to default
    }
    return defaultValue;
  }, [paramName, allowedValues, defaultValue]);

  const [value, setValue] = useState<T>(readFromHash);

  useEffect(() => {
    const onHashChange = () => setValue(readFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [readFromHash]);

  const update = useCallback(
    (next: T) => {
      setValue(next);
      if (typeof window !== 'undefined') {
        try {
          const url = new URL(window.location.href);
          url.searchParams.set(paramName, next);
          window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
        } catch {
          // ignore
        }
      }
    },
    [paramName],
  );

  return [value, update];
}
