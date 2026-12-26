import { expect, it } from 'vitest';
import { claimPagePartReload, isPagePartFailure } from '../components/common/pagePartFailure';

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

it('knows a missing page part from a real error', () => {
  for (const m of ['Failed to fetch dynamically imported module: https://x/assets/A.js', 'error loading dynamically imported module', 'Importing a module script failed.', 'Unable to preload CSS for /assets/Shell.css'])
    expect(isPagePartFailure(m), m).toBe(true);
  for (const m of ['Cannot read properties of undefined', 'Failed to fetch', '', undefined]) expect(isPagePartFailure(m), String(m)).toBe(false);
});

it('loads the page again once a minute at most, and not while offline', () => {
  const s = memory();
  expect(claimPagePartReload(s, false, 1_000_000)).toBe(false);
  expect(claimPagePartReload(s, true, 1_000_000)).toBe(true);
  expect(claimPagePartReload(s, true, 1_059_999)).toBe(false);
  expect(claimPagePartReload(s, true, 1_060_000)).toBe(true);
});

it('never reloads when the browser keeps no memory of it', () => {
  expect(claimPagePartReload({ getItem: () => { throw new Error('blocked'); }, setItem: () => undefined }, true)).toBe(false);
  expect(claimPagePartReload({ getItem: () => null, setItem: () => undefined }, true)).toBe(false);
});
