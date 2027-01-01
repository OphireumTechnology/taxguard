/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, Suspense, lazy } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { PublicLayout } from './components/layout/PublicLayout';
import { PortalLayout } from './components/layout/PortalLayout';
import { PageLoadingFallback } from './components/common/PageLoadingFallback';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { SessionInactivityGuard } from './components/common/SessionInactivityGuard';
import { HomePage } from './components/public/HomePage';
import { isAdminRecoveryCallback } from './config/authRecoveryPolicy';
// Authentication screens load on demand (audit finding 5): public pages do not ship them, their phone validation
// library or the administrator recovery flow in the initial bundle.
const AdminPasswordResetPage = lazy(() => import('./components/auth/admin-portal/AdminPasswordResetPage'));

const AboutPage = lazy(() => import('./components/public/AboutPage').then(m => ({ default: m.AboutPage })));
const FounderPage = lazy(() => import('./components/public/FounderPage').then(m => ({ default: m.FounderPage })));
const ServicesPage = lazy(() => import('./components/public/ServicesPage').then(m => ({ default: m.ServicesPage })));
const PricingPage = lazy(() => import('./components/public/PricingPage').then(m => ({ default: m.PricingPage })));
const BookConsultationPage = lazy(() => import('./components/public/BookConsultationPage').then(m => ({ default: m.BookConsultationPage })));
const ResourcesPage = lazy(() => import('./components/public/ResourcesPage').then(m => ({ default: m.ResourcesPage })));
const CareersPage = lazy(() => import('./components/public/CareersPage').then(m => ({ default: m.CareersPage })));
const JobDetailPage = lazy(() => import('./components/public/JobDetailPage').then(m => ({ default: m.JobDetailPage })));
const ContactPage = lazy(() => import('./components/public/ContactPage').then(m => ({ default: m.ContactPage })));
const PrivacyPolicyPage = lazy(() => import('./components/public/PrivacyPolicyPage').then(m => ({ default: m.PrivacyPolicyPage })));
const TermsOfServicePage = lazy(() => import('./components/public/TermsOfServicePage').then(m => ({ default: m.TermsOfServicePage })));
const AccessibilityStatementPage = lazy(() => import('./components/public/AccessibilityStatementPage').then(m => ({ default: m.AccessibilityStatementPage })));
const SecurityDataHandlingPage = lazy(() => import('./components/public/SecurityDataHandlingPage').then(m => ({ default: m.SecurityDataHandlingPage })));
const ProfessionalDisclaimersPage = lazy(() => import('./components/public/ProfessionalDisclaimersPage').then(m => ({ default: m.ProfessionalDisclaimersPage })));
const TaxStrategiesPage = lazy(() => import('./components/public/TaxStrategiesPage').then(m => ({ default: m.TaxStrategiesPage })));
const IndustriesPage = lazy(() => import('./components/public/IndustriesPage').then(m => ({ default: m.IndustriesPage })));
const NotFoundPage = lazy(() => import('./components/public/NotFoundPage').then(m => ({ default: m.NotFoundPage })));
const ClientLoginPage = lazy(() => import('./components/auth/AuthPages').then(m => ({ default: m.ClientLoginPage })));
const ClientRegisterPage = lazy(() => import('./components/auth/AuthPages').then(m => ({ default: m.ClientRegisterPage })));
const StaffLoginPage = lazy(() => import('./components/auth/AuthPages').then(m => ({ default: m.StaffLoginPage })));
const StaffOnboardingStatusPage = lazy(() => import('./components/workspace/StaffOnboardingStatusPage').then(m => ({ default: m.StaffOnboardingStatusPage })));
const ConsultationRoomPage = lazy(() => import('./components/appointments/ConsultationRoomPanel').then(m => ({ default: m.ConsultationRoomPage })));

// Resolve role authority before requesting the associated workspace module.
const PublicV2Router = lazy(() => import('./public-v2/PublicV2Router').then(m => ({ default: m.PublicV2Router })));
const PortalDirectoryPage = lazy(() => import('./components/portal/PortalDirectoryPage').then(m => ({ default: m.PortalDirectoryPage })));
const AccountantWorkspace = lazy(() => import('./components/workspace/AccountantWorkspace').then(m => ({ default: m.AccountantWorkspace })));
const ClientServiceDashboard = lazy(() => import('./components/workspace/ClientServiceDashboard').then(m => ({ default: m.ClientServiceDashboard })));
const PracticeManagerDashboard = lazy(() => import('./components/workspace/PracticeManagerDashboard').then(m => ({ default: m.PracticeManagerDashboard })));
const BookkeeperDashboard = lazy(() => import('./components/workspace/BookkeeperDashboard').then(m => ({ default: m.BookkeeperDashboard })));
const ReviewerWorkspace = lazy(() => import('./components/workspace/ReviewerWorkspace').then(m => ({ default: m.ReviewerWorkspace })));
const PracticeAdminWorkspace = lazy(() => import('./components/admin/PracticeAdminWorkspace').then(m => ({ default: m.PracticeAdminWorkspace })));
const TaxFormsLibrary = lazy(() => import('./components/taxForms/TaxFormsLibrary').then(m => ({ default: m.TaxFormsLibrary })));
const StaffAccountSecurityPage = lazy(() => import('./components/auth/StaffAccountSecurityPage').then(m => ({ default: m.StaffAccountSecurityPage })));
const SuperAdminConsole = lazy(() => import('./components/admin/SuperAdminConsole').then(m => ({ default: m.SuperAdminConsole })));
const SuperAdminCommandCenter = lazy(() => import('./components/admin/SuperAdminCommandCenter').then(m => ({ default: m.SuperAdminCommandCenter })));
const AdminAccessDeniedView = lazy(() => import('./components/admin/AdminAccessDeniedView').then(m => ({ default: m.AdminAccessDeniedView })));
const AdminLoginPage = lazy(() => import('./components/auth/admin-portal/AdminLoginPage').then(m => ({ default: m.AdminLoginPage })));
const AiCommandCenterPage = lazy(() => import('./components/admin/commandCenter/AiCommandCenterPage').then(m => ({ default: m.AiCommandCenterPage })));
const LiveClientWorkflowRouter = lazy(() => import('./components/workflow/LiveClientWorkflowRouter').then(m => ({ default: m.LiveClientWorkflowRouter })));
import {
  CANONICAL_ROUTES,
  normalizeLegacyUrl,
  canAccessStaffWorkspace,
  resolveAuthoritativeStaffWorkspace,
  applyCanonicalUrl,
  isProtectedAdminPageRoute
} from './config/canonicalRouting';
import { canInspectDashboards } from './components/layout/dashboardInspection';
import { filingYear } from './utils/taxYear';

function getUrlTarget(): string {
  if (typeof window === 'undefined') return '';
  const hash = (window.location.hash || '').replace(/^#\/?/, '').replace(/^\/+/, '').toLowerCase();
  const path = (window.location.pathname || '').replace(/^\/+/, '').toLowerCase();
  return hash || path;
}

function isTaxGuardRouteUrl(): boolean {
  return getUrlTarget().startsWith('taxguard');
}

function isPublicV2RouteUrl(): boolean {
  return getUrlTarget().startsWith('public-v2');
}

function isCanonicalLiveAuthRouteUrl(): boolean {
  const target = getUrlTarget().replace(/\/+$/, '');
  return (
    target === 'portal' ||
    target === 'portal/login' ||
    target === 'portal/register' ||
    target === 'portal/dashboard' ||
    target === 'portal/documents' ||
    target === 'portal/requests' ||
    target === 'portal/appointments' ||
    target === 'portal/profile' ||
    target.startsWith('portal/') ||
    target === 'staff' ||
    target === 'staff/login' ||
    target === 'staff/workspace' ||
    target.startsWith('staff/') ||
    target === 'admin' ||
    target === 'admin/login' ||
    target === 'admin/dashboard' ||
    target === 'admin/users' ||
    target === 'admin/security' ||
    target === 'admin/audit' ||
    target === 'admin/ai-control' ||
    target === 'admin/settings' ||
    target === 'admin/master/ai' ||
    target.startsWith('admin/') ||
    target === 'client/login' ||
    target === 'client/register'
  );
}

function isSuperAdministrator(role: string | undefined): boolean {
  return role === 'super_admin' || role === 'super_administrator';
}

function isClientScopedRouteUrl(): boolean {
  const target = getUrlTarget();
  return target === 'client' || target.startsWith('client/');
}

function hasLiveClientWorkspace(
  user: { role?: string; clientId?: string; status?: string } | null | undefined
): boolean {
  return Boolean(
    user?.role === 'client' &&
    user.status === 'active' &&
    user?.clientId &&
    user.clientId.trim().length > 0
  );
}


function isDemoRouteUrl(): boolean {
  const target = getUrlTarget();
  if (target.startsWith('taxguard') || target.startsWith('public-v2')) return false;
  if (isCanonicalLiveAuthRouteUrl()) return false;
  if (target === 'portal' || target === 'staff') return false;
  if (target.startsWith('error/')) return true;
  if (target === 'portals' || target.startsWith('portals/')) return true;
  if (target.endsWith('/login') || target.endsWith('/dashboard')) return true;
  if (target.includes('/login') || target.includes('/dashboard')) return true;
  return ['client-portal', 'client_portal', 'reviewer-portal', 'staff-portal', 'cpa-portal', 'admin-dashboard', 'admin-portal', 'reviewer-workspace', 'accountant-workspace', 'portals'].includes(target);
}

const AppContent: React.FC = () => {
  const {
    currentPage,
    currentUser,
    setCurrentPage,
    pageParams,
    authLifecycleState,
    isInitialized,
    isSyncingWithBackend,
    isLoadingData,
    provisionedOnboarding
  } = useApp();
  // The client's own choice comes first and ends with the session.
  const [chosenYear, setLiveTaxYear] = React.useState<number | null>(null);
  const liveTaxYear = chosenYear ?? provisionedOnboarding?.taxYear ?? filingYear();
  const [isPublicV2Route, setIsPublicV2Route] = React.useState(() => isPublicV2RouteUrl());
  const [isTaxGuardRoute, setIsTaxGuardRoute] = React.useState(() => isTaxGuardRouteUrl());

  // True while the administrator sign-in form is submitting. login() moves the lifecycle to INITIALIZING, and
  // swapping the form for the loading screen there would unmount it and discard its authenticator-code step
  // and its error message. Rendering only: it grants nothing, and the server still decides every request.
  const [adminSignInActive, setAdminSignInActive] = React.useState(false);

  const isInitializingAuth =
    !isInitialized ||
    authLifecycleState === 'INITIALIZING' ||
    (authLifecycleState === 'AUTHENTICATED' && !currentUser) ||
    isSyncingWithBackend ||
    isLoadingData;

  const hasLiveClientSession = Boolean(
    authLifecycleState === 'AUTHENTICATED' && hasLiveClientWorkspace(currentUser)
  );

  useEffect(() => setLiveTaxYear(null), [currentUser?.id]);

  useEffect(() => {
    const handleUrlChange = () => {
      setIsPublicV2Route(isPublicV2RouteUrl());
      setIsTaxGuardRoute(isTaxGuardRouteUrl());
    };
    handleUrlChange();
    window.addEventListener('hashchange', handleUrlChange);
    window.addEventListener('popstate', handleUrlChange);
    return () => {
      window.removeEventListener('hashchange', handleUrlChange);
      window.removeEventListener('popstate', handleUrlChange);
    };
  }, [currentPage]);

  useEffect(() => {
    if (import.meta.env.DEV) {
      console.log(
        `[DIAGNOSTIC] Router initialization: active page = "${currentPage}", authLifecycleState = "${authLifecycleState}", isTaxGuardRoute = ${isTaxGuardRoute}, isPublicV2Route = ${isPublicV2Route}, authenticatedRole = "${currentUser?.role || 'none'}"`
      );
    }
  }, [currentPage, authLifecycleState, isTaxGuardRoute, isPublicV2Route, currentUser?.role]);

  useEffect(() => {
    // Recovery callbacks must not be normalized into the public homepage or another portal.
    if (isAdminRecoveryCallback(window.location)) return;
    // Legacy normalization check on each render / URL change
    const legacy = normalizeLegacyUrl(window.location.hash, window.location.pathname);
    if (legacy) {
      applyCanonicalUrl(legacy.canonicalPath, legacy.page);
      if (currentPage !== legacy.page) {
        setCurrentPage(legacy.page);
        return;
      }
    }

    // Do not redirect while session initialization is still in progress
    if (isInitializingAuth) return;

    const isClientWorkspaceRoute = [
      'portal',
      'stage_one_onboard',
      'onboarding',
      'client_onboarding',
      'client_portal'
    ].includes(currentPage);

    const isPublicClientAuthRoute = [
      'client_login',
      'client_register',
      'login',
      'register'
    ].includes(currentPage);

    const isStaffWorkspaceRoute = [
      'staff',
      'staff_portal',
      'accountant_workspace',
      'reviewer_workspace',
      'senior_reviewer_workspace',
      'reviewer_portal',
      'admin_dashboard',
      'admin_portal',
      'super_admin_console',
      'ai_command_center',
      'tax_forms_library',
      'staff_account_security'
    ].includes(currentPage);

    // Client route guarding
    if (isClientWorkspaceRoute && !hasLiveClientSession) {
      setCurrentPage('client_login');
      return;
    }

    if (isPublicClientAuthRoute && hasLiveClientSession) {
      setCurrentPage('portal');
      return;
    }

    // Staff route guarding
    if (isStaffWorkspaceRoute) {
      if (!currentUser) {
        setCurrentPage('staff_login');
        return;
      }
      // SECURITY: Client is strictly prohibited from accessing staff workspaces
      if (currentUser.role === 'client' || currentUser.role === 'prospective_client') {
        setCurrentPage('portal');
        return;
      }
      // Super administrators land on their console (role verified by the server session).
      if (
        isSuperAdministrator(currentUser.role) &&
        currentPage !== 'super_admin_console' &&
        currentPage !== 'ai_command_center' &&
        currentPage !== 'tax_forms_library' &&
        currentPage !== 'staff_account_security' &&
        !isProtectedAdminPageRoute(currentPage)
      ) {
        setCurrentPage('super_admin_console');
        return;
      }
    }

    if (currentPage === 'staff_login' && currentUser) {
      if (currentUser.role === 'client' || currentUser.role === 'prospective_client') {
        setCurrentPage('portal');
        return;
      }
      setCurrentPage('staff');
      return;
    }

    if (currentPage === 'admin_login' && currentUser && authLifecycleState === 'AUTHENTICATED') {
      if (canInspectDashboards(currentUser, authLifecycleState)) {
        setCurrentPage('admin_command_center');
        return;
      }
    }

    if (isProtectedAdminPageRoute(currentPage)) {
      if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || currentUser.status !== 'active') {
        setCurrentPage('admin_login');
        return;
      }
    }
  }, [authLifecycleState, currentPage, currentUser, hasLiveClientSession, isInitializingAuth, setCurrentPage]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [currentPage]);

  if (typeof window !== 'undefined' && isAdminRecoveryCallback(window.location)) {
    return <Suspense fallback={<PageLoadingFallback />}><AdminPasswordResetPage /></Suspense>;
  }

  const isTaxGuard = isTaxGuardRoute || isTaxGuardRouteUrl() || (currentPage as string) === 'taxguard';
  if (isTaxGuard) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-xl shadow-lg border border-slate-200 p-6 space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-red-50 text-red-700 rounded-full text-xs font-semibold">
            <span>403 Forbidden</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900">Access Restricted</h1>
          <p className="text-sm text-slate-600">
            Access to standalone TaxGuard console has been removed. TaxGuard AI operates as an integrated service layer within authorized role dashboards. Please log in to your designated role dashboard.
          </p>
          <div className="pt-2 flex gap-3">
            <button type="button"
              onClick={() => setCurrentPage('home')}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-medium rounded-lg transition"
            >
              Return Home
            </button>
            <button type="button"
              onClick={() => setCurrentPage('portal')}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium rounded-lg transition"
            >
              Go to Portal
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isPublicV2 = isPublicV2Route || isPublicV2RouteUrl() || currentPage === 'public_v2';
  if (isPublicV2) return <Suspense fallback={<PageLoadingFallback />}><PublicV2Router /></Suspense>;

  const renderAuthInitializingState = () => (
    <div
      className="max-w-md mx-auto px-4 py-24 text-center space-y-4"
      aria-live="polite"
      data-testid="auth-initializing-screen"
    >
      <div className="w-10 h-10 border-2 border-[#D4A843] border-t-transparent rounded-full animate-spin mx-auto" />
      <h2 className="font-serif text-xl font-bold text-white">
        Verifying Secure TaxGuard Session
      </h2>
      <p className="text-xs text-slate-300">
        Restoring your encrypted Client Tax Center credentials and Stage 01 onboarding state...
      </p>
    </div>
  );

  const renderPage = () => {
    if (
      currentPage === 'portal' ||
      currentPage === 'stage_one_onboard' ||
      currentPage === 'onboarding' ||
      currentPage === 'client_onboarding' ||
      currentPage === 'client_portal'
    ) {
      if (isInitializingAuth) {
        return renderAuthInitializingState();
      }

      if (!hasLiveClientSession) {
        return <ClientLoginPage />;
      }

      const permanentClientId = currentUser?.clientId?.trim();

      if (!permanentClientId) {
        return <ClientLoginPage />;
      }

      return (
        <LiveClientWorkflowRouter
          clientId={permanentClientId}
          taxYear={liveTaxYear}
          onTaxYearChange={setLiveTaxYear}
        />
      );
    }

    if (currentPage === 'portals') {
      return <PortalDirectoryPage onNavigate={setCurrentPage} />;
    }

    if (
      currentPage === 'staff' ||
      currentPage === 'accountant_workspace' ||
      currentPage === 'staff_portal' ||
      currentPage === 'reviewer_workspace' ||
      currentPage === 'senior_reviewer_workspace' ||
      currentPage === 'reviewer_portal' ||
      currentPage === 'admin_dashboard' ||
      currentPage === 'admin_portal'
    ) {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || currentUser.status !== 'active') return <StaffLoginPage />;

      // SECURITY: Client is strictly denied from staff workspaces
      if (currentUser.role === 'client' || currentUser.role === 'prospective_client') {
        const permanentClientId = currentUser?.clientId?.trim();
        if (!permanentClientId) return <ClientLoginPage />;
        return (
          <LiveClientWorkflowRouter
            clientId={permanentClientId}
            taxYear={liveTaxYear}
            onTaxYearChange={setLiveTaxYear}
          />
        );
      }

      const workspace = resolveAuthoritativeStaffWorkspace(currentUser.role);
      if (!workspace) return <StaffLoginPage />;
      if (workspace === 'admin_dashboard') {
        return <PracticeAdminWorkspace />;
      }
      if (workspace === 'operations_workspace') return <ClientServiceDashboard />;
      if (workspace === 'practice_manager_workspace') return <PracticeManagerDashboard />;
      if (workspace === 'bookkeeper_workspace') return <BookkeeperDashboard />;
      if (workspace === 'reviewer_workspace') {
        return <ReviewerWorkspace />;
      }
      return <AccountantWorkspace />;
    }

    if (currentPage === 'staff_account_security') {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || currentUser.status !== 'active') return <StaffLoginPage />;
      return <StaffAccountSecurityPage />;
    }

    if (currentPage === 'tax_forms_library') {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || currentUser.status !== 'active') return <StaffLoginPage />;
      // The library and the server both refuse roles outside the practice-staff list.
      return <TaxFormsLibrary />;
    }

    if (currentPage === 'ai_command_center') {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || currentUser.status !== 'active') return <StaffLoginPage />;
      // The page shows only what the server returns, and the server re-verifies the governance role on every read.
      return <AiCommandCenterPage />;
    }

    if (currentPage === 'super_admin_console') {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || currentUser.status !== 'active') return <StaffLoginPage />;
      // The console itself refuses any role other than super administrator.
      return <SuperAdminConsole />;
    }

    if (adminSignInActive && (currentPage === 'admin_login' || isProtectedAdminPageRoute(currentPage))) {
      return <AdminLoginPage onSignInActiveChange={setAdminSignInActive} />;
    }

    if (isProtectedAdminPageRoute(currentPage)) {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (authLifecycleState !== 'AUTHENTICATED' || !currentUser || currentUser.status !== 'active') {
        return <AdminLoginPage onSignInActiveChange={setAdminSignInActive} />;
      }
      if (!canInspectDashboards(currentUser, authLifecycleState)) {
        return <AdminAccessDeniedView />;
      }
      return <SuperAdminCommandCenter />;
    }

    if (currentPage === 'admin_login') {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (authLifecycleState === 'AUTHENTICATED' && currentUser) {
        if (canInspectDashboards(currentUser, authLifecycleState)) {
          return <SuperAdminCommandCenter />;
        }
        return <AdminAccessDeniedView />;
      }
      return <AdminLoginPage onSignInActiveChange={setAdminSignInActive} />;
    }

    if (currentPage === 'staff_onboarding') {
      if (isInitializingAuth) return renderAuthInitializingState();
      if (!currentUser) return <StaffLoginPage />;
      // Durable onboarding status (contract C4), read with the verified provider session. A member
      // still pending approval is told so when accepting the invitation.
      return <StaffOnboardingStatusPage />;
    }

    switch (currentPage) {
      case 'home': return <HomePage />;
      case 'about': return <AboutPage />;
      case 'founder': return <FounderPage />;
      case 'services': return <ServicesPage />;
      case 'industries': return <IndustriesPage />;
      case 'tax_strategies': return <TaxStrategiesPage />;
      case 'pricing': return <PricingPage />;
      case 'book_consultation': return <BookConsultationPage />;
      case 'resources': return <ResourcesPage />;
      case 'careers': return <CareersPage />;
      case 'job_detail': return <JobDetailPage />;
      case 'contact': return <ContactPage />;
      case 'privacy': return <PrivacyPolicyPage />;
      case 'terms': return <TermsOfServicePage />;
      case 'accessibility': return <AccessibilityStatementPage />;
      case 'security': return <SecurityDataHandlingPage />;
      case 'disclaimers': return <ProfessionalDisclaimersPage />;
      // The former in-memory live calendar is replaced by durable consultation requests (proposal 043).
      case 'live_calendar': return <BookConsultationPage />;
      case 'virtual_consultation_room':
        return (
          // Durable room derived from the appointment (contract C5); the in-memory room is retired.
          <ConsultationRoomPage
            clientId={pageParams?.clientId}
            appointmentId={pageParams?.appointmentId}
            onExit={() => setCurrentPage('stage_one_onboard')}
          />
        );
      case 'login':
      case 'client_login':
        return <ClientLoginPage />;
      case 'register':
      case 'client_register':
        return <ClientRegisterPage />;
      case 'staff_login': return <StaffLoginPage />;
      case 'not_found':
      default:
        return <NotFoundPage />;
    }
  };

  const portalRoutes = new Set<string>([
    'portal',
    'staff',
    'stage_one_onboard',
    'client_portal',
    'client_onboarding',
    'onboarding',
    'staff_onboarding',
    'accountant_workspace',
    'staff_portal',
    'reviewer_workspace',
    'senior_reviewer_workspace',
    'reviewer_portal',
    'admin_dashboard',
    'admin_portal',
    'super_admin_console',
    'admin_command_center',
    'admin_users',
    'admin_security',
    'admin_audit',
    'admin_ai_control',
    'admin_settings',
    'ai_command_center',
    'tax_forms_library',
    'staff_account_security',
    'live_calendar',
    'virtual_consultation_room'
  ]);

  const isAuthenticatedPortalSession = Boolean(
    !adminSignInActive &&
    !isInitializingAuth &&
    authLifecycleState === 'AUTHENTICATED' &&
    currentUser &&
    (currentUser.role !== 'client' || hasLiveClientSession)
  );

  if (portalRoutes.has(currentPage) && isAuthenticatedPortalSession) {
    return (
      <>
        <PortalLayout>
          <Suspense fallback={<PageLoadingFallback />}>
            {renderPage()}
          </Suspense>
        </PortalLayout>
        <SessionInactivityGuard />
      </>
    );
  }

  return (
    <>
      <PublicLayout>
        <Suspense fallback={<PageLoadingFallback />}>
          {renderPage()}
        </Suspense>
      </PublicLayout>
      <SessionInactivityGuard />
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppContent />
      </AppProvider>
    </ErrorBoundary>
  );
}
