import { StageOneIdentityWizard } from '../portal/StageOneIdentityWizard';
import { DashboardApplicationShell } from '../layout/DashboardApplicationShell';
import { AuthenticatedClientDashboard } from '../portal/AuthenticatedClientDashboard';
import { clearLegacyWorkflowHints } from '../../services/clearLegacyWorkflowHints';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useState
} from 'react';
import { useApp } from '../../context/AppContext';
import { StageOneOnboardingService } from '../../services/stageOneOnboardingService';





import {
  useLiveWorkflowAuthority
} from '../../hooks/useLiveWorkflowAuthority';

import {
  guardLiveWorkflowStage
} from '../../services/liveWorkflowRouteGuard';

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
  const { currentUser } = useApp();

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

  const handleTaxYearChange =
      (year: number) => {
        setSelectedTaxYear(year);
        externalTaxYearChange?.(year);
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

    /*
     * The tax-year workflow state could not be verified (for example the legacy workflow store is retired
     * once durable storage is configured: DURABLE_LIVE_WORKFLOW_STORE_REQUIRED). Stages stay closed: the
     * dashboard discards unverified authority and opens no stage. The client's durable, server-authorized
     * modules (messages, documents, requests, invoices, records) remain reachable instead of the whole
     * portal being replaced by this notice.
     */
    return (
      <>
        <div
          className="max-w-3xl mx-auto mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"
          role="alert"
        >
          <h2 className="font-bold text-amber-900">
            LIVE Workflow Temporarily Unavailable
          </h2>

          <p className="mt-2 text-sm text-amber-800">
            {authority.error ||
              'Authoritative workflow state could not be verified.'}
            {' '}No tax-year stage can be opened until it is verified.
          </p>

          <button
            type="button"
            onClick={refreshAuthority}
            className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
          >
            Retry Secure Sync
          </button>
        </div>

        <AuthenticatedClientDashboard
          clientId={clientId}
          selectedTaxYear={selectedTaxYear}
          onTaxYearChange={handleTaxYearChange}
          onEnterStageTwo={refreshAuthority}
          onReviewStageOne={refreshAuthority}
          initialNav="home"
          authority={authority}
          onServerWorkflowRefresh={refreshAuthority}
        />
      </>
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
      <DashboardApplicationShell workspace="client" title="Client Onboarding" navigation={<button className="m-3 p-3 text-sm" onClick={refreshAuthority}>Refresh workflow</button>}>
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
