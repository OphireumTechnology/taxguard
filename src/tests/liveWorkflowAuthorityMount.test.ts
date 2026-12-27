import { describe, expect, it } from 'vitest';
import { shouldHydrateOnMount } from '../hooks/useLiveWorkflowAuthority';

// MR32: a second reader (the dashboard inside the router) must not re-hydrate a tax year that was loading or has
// failed; a repeated hydrate republished 'loading', unmounted the dashboard and looped endlessly.
describe('useLiveWorkflowAuthority mount hydration', () => {
  it('hydrates when nothing was loaded yet or after sign-out cleared the snapshot', () => {
    expect(shouldHydrateOnMount({ status: 'idle', taxYear: null }, 2025)).toBe(true);
    expect(shouldHydrateOnMount({ status: 'idle', taxYear: 2025 }, 2025)).toBe(true);
  });
  it('hydrates a different tax year', () => {
    expect(shouldHydrateOnMount({ status: 'ready', taxYear: 2024 }, 2025)).toBe(true);
    expect(shouldHydrateOnMount({ status: 'error', taxYear: 2024 }, 2025)).toBe(true);
  });
  it.each(['loading', 'error'] as const)('does not hydrate the same tax year again when it is %s', status => {
    expect(shouldHydrateOnMount({ status, taxYear: 2025 }, 2025)).toBe(false);
  });
  it('re-reads a ready tax year quietly, as before', () => {
    expect(shouldHydrateOnMount({ status: 'ready', taxYear: 2025 }, 2025)).toBe(true);
  });
});
