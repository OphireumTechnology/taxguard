import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: { id: 'synthetic-client', clientId: '001', status: 'active', role: 'client', tenantId: 'tenant-test' } as any,
  lifecycle: 'AUTHENTICATED',
  logout: vi.fn(),
  refresh: vi.fn(),
  error: 'API_NOT_RELEASED' as string,
  errorCode: 'API_NOT_RELEASED' as string | null,
}));

vi.mock('../context/AppContext', () => ({ useApp: () => ({
  currentUser: state.user, authLifecycleState: state.lifecycle, logout: state.logout,
}) }));
vi.mock('../hooks/useLiveWorkflowAuthority', () => ({ useLiveWorkflowAuthority: () => ({
  status: 'error', workflow: null, eligibility: null, error: state.error, errorCode: state.errorCode,
  taxYear: 2026, activeStage: null, refresh: state.refresh,
}) }));
vi.mock('../components/layout/DashboardApplicationShell', () => ({
  DashboardApplicationShell: ({ navigation, children }: any) => <section>{navigation}{children}</section>,
}));
vi.mock('../components/portal/views/ClientProfileView', () => ({ ClientProfileView: () => <div>Verified profile service</div> }));
vi.mock('../components/portal/views/ProfileSecurityView', () => ({ ProfileSecurityView: () => <div>Verified security service</div> }));
vi.mock('../components/portal/AuthenticatedClientDashboard', () => ({ AuthenticatedClientDashboard: () => <div>Unverified workflow dashboard</div> }));
vi.mock('../components/portal/StageOneIdentityWizard', () => ({ StageOneIdentityWizard: () => <div>Unverified onboarding completion</div> }));

import { LiveClientWorkflowRouter } from '../components/workflow/LiveClientWorkflowRouter';

beforeEach(() => {
  state.user = { id: 'synthetic-client', clientId: '001', status: 'active', role: 'client', tenantId: 'tenant-test' };
  state.lifecycle = 'AUTHENTICATED';
  state.logout.mockReset();
  state.refresh.mockReset();
  state.error = 'API_NOT_RELEASED';
  state.errorCode = 'API_NOT_RELEASED';
});
const render = () => renderToStaticMarkup(<LiveClientWorkflowRouter clientId="001" taxYear={2026} />);

describe('recovery 23.3.1 workflow outage boundaries', () => {
  it('preserves authorized profile, security, support and logout access without unlocking workflow', () => {
    const html = render();
    for (const s of ['Tax-year workflow temporarily unavailable', 'My Profile', 'Account Security',
      'Contact Support', 'Sign Out', 'Retry Secure Sync', 'Verified profile service']) expect(html).toContain(s);
    expect(html).toContain('stage progression remain locked');
    expect(html).not.toContain('Unverified workflow dashboard');
    expect(html).not.toContain('Unverified onboarding completion');
  });
  it.each([
    ['UNAUTHENTICATED', 'active', 'client', '001'],
    ['ERROR', 'active', 'client', '001'],
    ['AUTHENTICATED', 'suspended', 'client', '001'],
    ['AUTHENTICATED', 'active', 'admin', '001'],
    ['AUTHENTICATED', 'active', 'client', 'another-client'],
  ])('does not expose independent services without a verified matching client session (%s, %s, %s, %s)', (lifecycle, status, role, id) => {
    state.lifecycle = lifecycle;
    state.user = { ...state.user, status, role, clientId: id };
    const html = render();
    expect(html).toContain('active, verified client session');
    expect(html).not.toContain('Verified profile service');
    expect(html).not.toContain('Email Client Support');
  });
});

describe('MR32: retired legacy workflow store on a durable deployment', () => {
  it.each([
    ['LIVE workflow request failed with status 503.', 'DURABLE_ONBOARDING_PROVIDER_REQUIRED'],
    ['DURABLE_LIVE_WORKFLOW_STORE_REQUIRED', null],
  ])('runs Stage 01 in the durable onboarding store until the server reports onboarding complete (%s, %s)', (error, code) => {
    state.error = error; state.errorCode = code;
    state.user = { ...state.user, onboardingStatus: 'NOT_STARTED' };
    const html = render();
    expect(html).toContain('Unverified onboarding completion');
    expect(html).not.toContain('Unverified workflow dashboard');
    expect(html).not.toContain('Verified profile service');
  });
  it('opens the dashboard (stages stay locked there) once the server reports onboarding complete', () => {
    state.error = 'LIVE workflow request failed with status 503.'; state.errorCode = 'DURABLE_ONBOARDING_PROVIDER_REQUIRED';
    state.user = { ...state.user, onboardingStatus: 'COMPLETED' };
    const html = render();
    expect(html).toContain('Unverified workflow dashboard');
    expect(html).not.toContain('Unverified onboarding completion');
  });
  it('a submitted, not yet approved onboarding stays in the durable Stage 01 view', () => {
    state.error = 'DURABLE_LIVE_WORKFLOW_STORE_REQUIRED'; state.errorCode = null;
    state.user = { ...state.user, onboardingStatus: 'SUBMITTED' };
    expect(render()).toContain('Unverified onboarding completion');
  });
  it.each([
    ['UNAUTHENTICATED', 'active', 'client', '001'],
    ['AUTHENTICATED', 'suspended', 'client', '001'],
    ['AUTHENTICATED', 'active', 'admin', '001'],
    ['AUTHENTICATED', 'active', 'client', 'another-client'],
  ])('still requires a verified matching client session (%s, %s, %s, %s)', (lifecycle, status, role, id) => {
    state.error = 'DURABLE_LIVE_WORKFLOW_STORE_REQUIRED'; state.errorCode = 'DURABLE_ONBOARDING_PROVIDER_REQUIRED';
    state.lifecycle = lifecycle;
    state.user = { ...state.user, status, role, clientId: id, onboardingStatus: 'COMPLETED' };
    const html = render();
    expect(html).toContain('active, verified client session');
    expect(html).not.toContain('Unverified workflow dashboard');
    expect(html).not.toContain('Unverified onboarding completion');
  });
});
