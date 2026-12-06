export function beginProviderOnlyIdentityFlow(): () => void {
  return () => {
    // Release provider-only isolation lease when invitation or recovery flow unmounts.
  };
}
