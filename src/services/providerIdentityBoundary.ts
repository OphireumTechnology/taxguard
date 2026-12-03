import { useRef, useState } from 'react';

export function useProviderIdentityBoundary() {
  const [identityKey, setIdentityKey] = useState('provider-only:0');
  const currentRef = useRef(identityKey);
  currentRef.current = identityKey;

  return {
    key: identityKey,
    capture: () => currentRef.current,
    isCurrent: (proof: string) => proof === currentRef.current,
    current: () => ({ email: '' }),
    reset: () => setIdentityKey(`provider-only:${Date.now()}`),
  };
}
