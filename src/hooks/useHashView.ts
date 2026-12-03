import { useEffect, useState } from 'react';

export function useHashView<T extends string>(
  paramName: string,
  allowedValues: readonly T[],
  defaultValue: T,
): [T, (next: T) => void] {
  const read = (): T => {
    if (typeof window === 'undefined') return defaultValue;
    const rawHash = window.location.hash.replace(/^#/, '');
    const params = new URLSearchParams(rawHash);
    const val = params.get(paramName) as T | null;
    if (val && allowedValues.includes(val)) return val;
    return defaultValue;
  };

  const [value, setValue] = useState<T>(read);

  useEffect(() => {
    const onHashChange = () => setValue(read());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  });

  const update = (next: T) => {
    setValue(next);
    if (typeof window !== 'undefined') {
      const rawHash = window.location.hash.replace(/^#/, '');
      const params = new URLSearchParams(rawHash);
      params.set(paramName, next);
      window.location.hash = params.toString();
    }
  };

  return [value, update];
}
