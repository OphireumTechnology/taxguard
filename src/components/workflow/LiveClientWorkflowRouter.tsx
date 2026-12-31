import { StageOneIdentityWizard } from '../portal/StageOneIdentityWizard';
import { openingYear } from '../../utils/taxYear';
import { DashboardApplicationShell } from '../layout/DashboardApplicationShell';
import { AuthenticatedClientDashboard } from '../portal/AuthenticatedClientDashboard';
import { ClientProfileView } from '../portal/views/ClientProfileView';
import { ProfileSecurityView } from '../portal/views/ProfileSecurityView';
import { COMPANY_MAILTO_HREF } from '../../config/companyBranding';
import { getPortalOnboardingStatus, type PortalOnboardingStatus } from '../../services/portalOnboardingStatus';
import { clearLegacyWorkflowHints } from '../../services/clearLegacyWorkflowHints';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState
} from 'react';
import { useApp } from '../../context/AppContext';
import { canRenderDashboardShell } from '../layout/dashboardAccess';
import { StageOneOnboardingService } from '../../services/stageOneOnboardingService';





import {
  useLiveWorkflowAuthority
} from '../../hooks/useLiveWorkflowAuthority';

import {
  guardLiveWorkflowStage
} from '../../services/liveWorkflowRouteGuard';

/** Codes the server sends when the process-local legacy workflow store is retired in favour of the durable stores. */
const RETIRED_LEGACY_WORKFLOW_CODES: readonly string[] = ['DURABLE_ONBOARDING_PROVIDER_REQUIRED', 'DURABLE_LIVE_WORKFLOW_STORE_REQUIRED'];

interface LiveClientWorkflowRouterProps {
  clientId: string;
  taxYear: number;
  onTaxYearChange?: (year: number) => void;

  onNavigateToPortal?: () => void;
}

export const LiveClientWorkflowRouter:
React.FC<LiveClientWorkflowRouterProps> = ({
  clientId,
  taxYear,
  onTaxYearChange: externalTaxYearChange,
  onNavigateToPortal
}) => {
  const { currentUser, authLifecycleState, logout } = useApp();
  const [independentView, setIndependentView] = useState<'profile' | 'security' | 'support'>('profile');
  const [permanentOnboarding, setPermanentOnboarding] = useState<PortalOnboardingStatus | null>(null);
  const [onboardingStatusAvailable, setOnboardingStatusAvailable] = useState(false);

  const [
    selectedTaxYear,
    setSelectedTaxYear
  ] = useState(taxYear);

  const [
    viewMode,
    setViewMode
  ] = useState<'dashboard' | 'workspace' | 'review_stage1'>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.toLowerCase();
      if (hash.includes('collect') || hash.includes('stage2') || hash.includes('workspace')) {
        return 'workspace';
      }
    }
    return 'dashboard';
  });

  const yearOpened = React.useRef(false);
  const handleTaxYearChange =
      (year: number) => {
        yearOpened.current = true;
        setSelectedTaxYear(year);
        externalTaxYearChange?.(year);
      };
  // Once, when the client's engagements are known: never after the client chose a year.
  const openYear = (years: number[]) => {
    if (yearOpened.current) return;
    yearOpened.current = true;
    const year = openingYear(selectedTaxYear, years);
    if (year !== selectedTaxYear) handleTaxYearChange(year);
  };

  const authority =
    useLiveWorkflowAuthority(
      selectedTaxYear
    );

  /*
   * When a trusted stage gate succeeds, refresh the
   * authoritative Firestore state.
   *
   * The browser does NOT mark a stage complete itself.
   */
  const refreshAuthority =
    useCallback(() => {

      authority
        .refresh()
        .catch(() => {
          /*
           * Fail closed.
           * Error state is handled below.
           */
        });

    }, [authority.refresh]);

  useEffect(() => {

    /*
     * Clear any legacy workflow-completion hints that could
     * be mistaken for LIVE authority.
     *
     * Authentication/session storage is intentionally
     * preserved.
     */
    clearLegacyWorkflowHints();

  }, []);

  useEffect(() => {
    // Only a verified active owner may request their real Stage 01 status.
    // An unavailable status read cannot become an invented workflow grant.
    if (authority.status !== 'error' ||
        !canRenderDashboardShell(currentUser, authLifecycleState, 'client') ||
        currentUser?.clientId !== clientId) {
      setPermanentOnboarding(null);
      setOnboardingStatusAvailable(false);
      return;
    }
    let active = true;
    getPortalOnboardingStatus(clientId).then(status => {
      if (!active) return;
      setPermanentOnboarding(status);
      setOnboardingStatusAvailable(true);
    }).catch(() => {
      if (!active) return;
      setPermanentOnboarding(null);
      setOnboardingStatusAvailable(false);
    });
    return () => { active = false; };
  }, [authority.status, currentUser?.id, currentUser?.clientId, authLifecycleState, clientId]);

  const activeStage =
    authority.activeStage;

  const routeDecision =
    useMemo(() => {

      if (!activeStage) {
        return null;
      }

      return guardLiveWorkflowStage(
        {
          status: authority.status,
          taxYear: authority.taxYear,
          workflow: authority.workflow,
          eligibility: authority.eligibility,
          error: authority.error
        },
        activeStage
      );

    }, [
      activeStage,
      authority.status,
      authority.taxYear,
      authority.workflow,
      authority.eligibility,
      authority.error
    ]);

  /*
   * Durable deployment, not an outage: the process-local legacy workflow store is retired by design
   * (DURABLE_ONBOARDING_PROVIDER_REQUIRED / DURABLE_LIVE_WORKFLOW_STORE_REQUIRED) and the durable stores are the
   * authority. Stage 01 runs in the durable onboarding store (/api/stage-one) until the server reports onboarding
   * complete; afterwards the dashboard opens with every tax-year stage locked (it discards unverified authority),
   * while its durable, server-authorized modules (messages, documents, requests, invoices) stay available.
   * Any other failure keeps the limited-availability view below.
   */
  const retiredLegacyWorkflow = RETIRED_LEGACY_WORKFLOW_CODES.includes(String(authority.errorCode ?? ''))
    || RETIRED_LEGACY_WORKFLOW_CODES.includes(String(authority.error ?? ''));
  const serverOnboardingStatus = String(currentUser?.onboardingStatus || '').toUpperCase();
  const onboardingCompleteOnServer = serverOnboardingStatus === 'COMPLETED' || serverOnboardingStatus === 'APPROVED'
    || Boolean(currentUser?.onboardingCompletedAt);
  const activeClientSession = canRenderDashboardShell(currentUser, authLifecycleState, 'client') && currentUser?.clientId === clientId;

  // These pages stay open while another tax year (or a refresh) is loading: replacing them by the loading screen would
  // lose what the client is doing at that moment. The dashboard accepts no workflow of another year.
  const durablePagesOpen = React.useRef(false);
  useEffect(() => {
    if (authority.status !== 'loading') {
      durablePagesOpen.current = authority.status === 'error' && retiredLegacyWorkflow && onboardingCompleteOnServer && activeClientSession;
    }
  }, [authority.status, retiredLegacyWorkflow, onboardingCompleteOnServer, activeClientSession]);
  const durableDashboard = () => (
    <AuthenticatedClientDashboard
      clientId={clientId}
      selectedTaxYear={selectedTaxYear}
      onTaxYearChange={handleTaxYearChange}
      onEngagementYears={openYear}
      onEnterStageTwo={refreshAuthority}
      onReviewStageOne={refreshAuthority}
      initialNav="home"
      authority={authority}
      onServerWorkflowRefresh={refreshAuthority}
    />
  );

  if (
    !clientId ||
    !clientId.trim()
  ) {

    return (
      <div
        className="max-w-3xl mx-auto mt-10 rounded-xl border border-red-200 bg-red-50 p-6"
        role="alert"
      >
        <h2 className="font-bold text-red-900">
          LIVE Client Identity Required
        </h2>

        <p className="mt-2 text-sm text-red-800">
          A permanent TaxGuard Client ID is required before
          the LIVE workflow can be opened.
        </p>
      </div>
    );
  }

  if (authority.status === 'loading' && durablePagesOpen.current && activeClientSession) return durableDashboard();

  if (
    authority.status === 'idle' ||
    authority.status === 'loading'
  ) {

    return (
      <div
        className="max-w-3xl mx-auto mt-10 rounded-xl border border-slate-200 bg-white p-8 shadow-sm"
        aria-live="polite"
      >
        <h2 className="font-semibold text-slate-900">
          Loading TaxGuard LIVE Workspace
        </h2>

        <p className="mt-2 text-sm text-slate-600">
          Verifying your server-authoritative workflow state.
        </p>
      </div>
    );
  }

  if (
    authority.status === 'error' ||
    !authority.workflow ||
    !authority.eligibility
  ) {
    // A workflow outage is not an authentication grant. The dashboard shell and
    // profile hooks independently enforce a verified, active client session.
    if (!activeClientSession) {
      return <div role="alert" className="max-w-3xl mx-auto mt-10 rounded-xl border border-red-200 bg-red-50 p-6 text-red-900">
        An active, verified client session is required.
      </div>;
    }

    if (retiredLegacyWorkflow) {
      if (!onboardingCompleteOnServer) {
        return (
          <DashboardApplicationShell workspace="client" title="Client Onboarding" navigation={<nav aria-label="Available client account services" className="flex flex-col gap-2 p-3">
            <button type="button" className="rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-slate-700" onClick={refreshAuthority}>Refresh workflow</button>
            <button type="button" className="rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-slate-700" onClick={() => void logout()}>Sign Out</button>
          </nav>}>
            <StageOneIdentityWizard
              initialClientId={clientId}
              taxYear={selectedTaxYear}
              authoritativeActiveStage={1}
              onExitGatePassed={refreshAuthority}
              onNavigateToDashboard={refreshAuthority}
            />
          </DashboardApplicationShell>
        );
      }
      return durableDashboard();
    }

    return (
      <DashboardApplicationShell
        workspace="client"
        title="Client Account — Limited Availability"
        navigation={
          <nav aria-label="Available client account services" className="flex flex-col gap-2 p-3">
            <button type="button" onClick={() => setIndependentView('profile')} aria-current={independentView === 'profile' ? 'page' : undefined} className="rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-slate-700">My Profile</button>
            <button type="button" onClick={() => setIndependentView('security')} aria-current={independentView === 'security' ? 'page' : undefined} className="rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-slate-700">Account Security</button>
            <button type="button" onClick={() => setIndependentView('support')} aria-current={independentView === 'support' ? 'page' : undefined} className="rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-slate-700">Contact Support</button>
            <button type="button" onClick={() => void logout()} className="rounded-lg px-3 py-2 text-left text-sm text-white hover:bg-slate-700">Sign Out</button>
          </nav>
        }
      >
        <div className="space-y-5 px-4 py-6">
          <section role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
            <h2 className="font-bold">Tax-year workflow temporarily unavailable</h2>
            <p className="mt-2 text-sm">Your workflow stage and eligibility could not be verified. Tax preparation, filing and stage progression remain locked. Independent account services are available below.</p>
            {onboardingStatusAvailable && permanentOnboarding && (
              <p className="mt-2 text-sm" role="status">
                Permanent onboarding record: {permanentOnboarding.status.replaceAll('_', ' ')}
                {' · '}Revision {permanentOnboarding.revision}. This is not workflow-stage approval.
              </p>
            )}
            <button type="button" onClick={refreshAuthority} className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Retry Secure Sync</button>
          </section>
          {independentView === 'profile' && <ClientProfileView currentUser={currentUser} authLifecycleState={authLifecycleState} />}
          {independentView === 'security' && <ProfileSecurityView currentUser={currentUser} authLifecycleState={authLifecycleState} initialTab="mfa_security" />}
          {independentView === 'support' && <section className="rounded-xl border border-slate-700 bg-[#0D2745] p-5 text-slate-100">
            <h2 className="font-semibold">Client Support</h2>
            <p className="mt-2 text-sm">Contact the practice if you need assistance while workflow services are unavailable.</p>
            <a className="mt-3 inline-block text-[#D4A843] underline" href={COMPANY_MAILTO_HREF}>Email Client Support</a>
          </section>}
        </div>
      </DashboardApplicationShell>
    );
  }

  if (
    routeDecision &&
    routeDecision.allowed === false
  ) {

    return (
      <div
        className="max-w-3xl mx-auto mt-10 rounded-xl border border-amber-200 bg-amber-50 p-6"
        role="alert"
      >
        <h2 className="font-bold text-amber-900">
          Workflow Stage Locked
        </h2>

        <p className="mt-2 text-sm text-amber-800">
          {routeDecision.reason}
        </p>

        <button
          type="button"
          onClick={refreshAuthority}
          className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Refresh Workflow
        </button>
      </div>
    );
  }

  /*
   * Stage 01
   */

  if (
    authority.workflow.activeStage === 1
  ) {
    const isCompleted =
      StageOneOnboardingService.hasPassedHardExitGate(clientId, currentUser) ||
      (currentUser?.onboardingStatus || '').toUpperCase() === 'COMPLETED' ||
      (currentUser?.onboardingStatus || '').toUpperCase() === 'APPROVED' ||
      (currentUser?.onboardingStatus || '').toUpperCase() === 'SUBMITTED' ||
      Boolean(currentUser?.onboardingCompletedAt) ||
      authority.workflow.stage1.status === 'COMPLETED';

    if (isCompleted) {
      return (
        <AuthenticatedClientDashboard
          clientId={clientId}
          selectedTaxYear={selectedTaxYear}
          onTaxYearChange={handleTaxYearChange}
          onEngagementYears={openYear}
          onEnterStageTwo={() => setViewMode('workspace')}
          onReviewStageOne={() => setViewMode('review_stage1')}
          initialNav="home"
          // Server workflow authority is passed through unchanged: local onboarding hints never mark
          // Stage 01 complete or Stage 02 eligible. The dashboard shows what the server reports.
          authority={authority}
          onServerWorkflowRefresh={refreshAuthority}
        />
      );
    }

    return (
      <DashboardApplicationShell workspace="client" title="Client Onboarding" navigation={<button type="button" className="m-3 p-3 text-sm" onClick={refreshAuthority}>Refresh workflow</button>}>
      <StageOneIdentityWizard
        initialClientId={clientId}
        taxYear={selectedTaxYear}
        authoritativeActiveStage={authority.workflow.activeStage}
        onExitGatePassed={refreshAuthority}
        onNavigateToDashboard={() => {
          refreshAuthority();
          setViewMode('dashboard');
        }}
      />
      </DashboardApplicationShell>
    );
  }

  /*
   * Stage 02
   */

  if (
    authority.workflow.activeStage === 2
  ) {

    if (
      authority.eligibility
        .eligibility.stage2 !== true
    ) {

      return (
        <div
          className="max-w-3xl mx-auto mt-10 rounded-xl border border-amber-200 bg-amber-50 p-6"
          role="alert"
        >
          <h2 className="font-bold text-amber-900">
            Stage 02 Locked
          </h2>

          <p className="mt-2 text-sm text-amber-800">
            The server has not authorized Stage 02.
          </p>
        </div>
      );
    }

    if (viewMode === 'review_stage1') {
      return (
        <AuthenticatedClientDashboard
          clientId={clientId}
          selectedTaxYear={selectedTaxYear}
          onTaxYearChange={handleTaxYearChange}
          onEngagementYears={openYear}
          onEnterStageTwo={() => setViewMode('workspace')}
          onReviewStageOne={() => setViewMode('review_stage1')}
          initialNav="stage_01"
          authority={authority}
          onServerWorkflowRefresh={refreshAuthority}
        />
      );
    }

    if (viewMode === 'workspace') {
      return (
        <AuthenticatedClientDashboard
          clientId={clientId}
          selectedTaxYear={selectedTaxYear}
          onTaxYearChange={handleTaxYearChange}
          onEngagementYears={openYear}
          onEnterStageTwo={() => setViewMode('workspace')}
          onReviewStageOne={() => setViewMode('review_stage1')}
          initialNav="stage_02"
          authority={authority}
          onServerWorkflowRefresh={refreshAuthority}
        />
      );
    }

    // Default view for Stage 02: Authenticated Client Dashboard
    return (
      <AuthenticatedClientDashboard
        clientId={clientId}
        selectedTaxYear={selectedTaxYear}
        onTaxYearChange={handleTaxYearChange}
        onEngagementYears={openYear}
        onEnterStageTwo={() => setViewMode('workspace')}
        onReviewStageOne={() => setViewMode('review_stage1')}
        initialNav="home"
        authority={authority}
        onServerWorkflowRefresh={refreshAuthority}
      />
    );
  }

  /*
   * Stage 03
   */

  if (
    authority.workflow.activeStage === 3
  ) {

    if (
      authority.eligibility
        .eligibility.stage3 !== true
    ) {

      return (
        <div
          className="max-w-3xl mx-auto mt-10 rounded-xl border border-amber-200 bg-amber-50 p-6"
          role="alert"
        >
          <h2 className="font-bold text-amber-900">
            Stage 03 Locked
          </h2>

          <p className="mt-2 text-sm text-amber-800">
            Stage 03 has not been authorized by the
            server workflow.
          </p>
        </div>
      );
    }

    return (
      // Stage 03 is performed by practice staff; the client sees the canonical stage view and answers
      // clarification requests in the durable collection workspace (no browser-local validation state).
      <AuthenticatedClientDashboard
        clientId={clientId}
        selectedTaxYear={selectedTaxYear}
        onTaxYearChange={handleTaxYearChange}
        onEngagementYears={openYear}
        onEnterStageTwo={() => setViewMode('workspace')}
        onReviewStageOne={() => setViewMode('review_stage1')}
        initialNav="stage_03"
        authority={authority}
        onServerWorkflowRefresh={refreshAuthority}
      />
    );
  }

  /*
   * Stages 04 through 18: Authoritative Client Workflow
   */
  if (
    authority.workflow.activeStage >= 4 &&
    authority.workflow.activeStage <= 18
  ) {
    const stageNumStr = String(authority.workflow.activeStage).padStart(2, '0');
    return (
      <AuthenticatedClientDashboard
        clientId={clientId}
        selectedTaxYear={selectedTaxYear}
        onTaxYearChange={handleTaxYearChange}
        onEngagementYears={openYear}
        onEnterStageTwo={() => setViewMode('workspace')}
        onReviewStageOne={() => setViewMode('review_stage1')}
        initialNav={`stage_${stageNumStr}`}
        authority={authority}
        onServerWorkflowRefresh={refreshAuthority}
      />
    );
  }

  /*
   * Fail closed for an unknown server stage.
   */

  return (
    <div
      className="max-w-3xl mx-auto mt-10 rounded-xl border border-red-200 bg-red-50 p-6"
      role="alert"
    >
      <h2 className="font-bold text-red-900">
        Unsupported Workflow State
      </h2>

      <p className="mt-2 text-sm text-red-800">
        TaxGuard received an unsupported workflow stage.
        No later stage has been unlocked.
      </p>

      {onNavigateToPortal && (
        <button
          type="button"
          onClick={onNavigateToPortal}
          className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Return to Client Portal
        </button>
      )}
    </div>
  );
};
