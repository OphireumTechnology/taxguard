import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * MR35 observation O1. The lazily loaded staff login page can finish mounting just after the route guard has moved a
 * signed-in user to /staff. Its mount effect must not then put /staff/login back in the address bar.
 */
const state = vi.hoisted(() => ({ effects: [] as Array<() => unknown>, user: null as null | { role: string; status: string } }));

// Server rendering ignores effects, so they are collected here and run by hand after the render.
vi.mock('react', async importOriginal => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, useEffect: (effect: () => unknown) => { state.effects.push(effect); } };
});
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ login: vi.fn(), setCurrentPage: vi.fn(), currentPage: 'staff_login', currentUser: state.user })
}));
vi.mock('../components/auth/staff-portal/StaffPortalLoginLayout', () => ({
  StaffPortalLoginLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

import { StaffLoginPage } from '../components/auth/AuthPages';

function urlAfterMount(pathname: string, user: typeof state.user) {
  const location = { pathname, hash: '', search: '' };
  vi.stubGlobal('window', {
    location, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    history: { replaceState: (_s: unknown, _t: string, url: string) => { location.pathname = url; } }
  });
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false })));
  state.user = user;
  state.effects = [];
  renderToStaticMarkup(<StaffLoginPage />);
  expect(state.effects.length).toBeGreaterThan(0);
  for (const effect of state.effects) effect();
  return location.pathname;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('staff login page and the address bar', () => {
  it.each(['admin', 'super_admin', 'practice_manager', 'accountant', 'preparer', 'reviewer', 'senior_reviewer', 'bookkeeper', 'operations'])(
    'leaves the workspace URL alone when a signed-in %s has already been moved to /staff', role => {
      expect(urlAfterMount('/staff', { role, status: 'active' })).toBe('/staff');
    });

  it('leaves /portal alone when a signed-in client has already been moved there', () => {
    expect(urlAfterMount('/portal', { role: 'client', status: 'active' })).toBe('/portal');
  });

  it('still shows /staff/login when a signed-out visitor is given the sign-in form on a staff URL', () => {
    expect(urlAfterMount('/staff', null)).toBe('/staff/login');
  });

  it('still shows /staff/login when an inactive account is given the sign-in form on a staff URL', () => {
    expect(urlAfterMount('/staff', { role: 'admin', status: 'inactive' })).toBe('/staff/login');
  });
});
