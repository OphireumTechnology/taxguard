import { useCallback, useEffect, useState } from 'react';

export function useHashView<T extends string>(
  paramName: string,
  allowed: readonly T[],
  fallback: T
): [T, (next: T) => void] {
  const read = useCallback((): T => {
    if (typeof window === 'undefined') return fallback;
    const hash = window.location.hash || '';
    const queryIndex = hash.indexOf('?');
    const params = new URLSearchParams(
      queryIndex >= 0 ? hash.slice(queryIndex + 1) : window.location.search
    );
    const val = params.get(paramName) as T | null;
    if (val && allowed.includes(val)) return val;
    return fallback;
  }, [paramName, allowed, fallback]);

  const [value, setValue] = useState<T>(read);

  useEffect(() => {
    const onHash = () => setValue(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [read]);

  const update = useCallback(
    (next: T) => {
      setValue(next);
    },
    []
  );

  return [value, update];
}
