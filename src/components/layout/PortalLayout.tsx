import React from 'react';
import { useApp } from '../../context/AppContext';
import { BrandLogo } from '../common/BrandLogo';
import { NotificationBell } from '../common/NotificationBell';
import { COMPANY_CONTACT } from '../../config/companyBranding';
import { 
  Lock, 
  ShieldCheck, 
  LogOut, 
  Globe, 
  User, 
  ExternalLink,
  ChevronRight,
  Phone,
  HelpCircle,
  ShieldAlert
} from 'lucide-react';

interface PortalLayoutProps {
  children: React.ReactNode;
}

export const PortalLayout: React.FC<PortalLayoutProps> = ({ children }) => {
  const { currentUser, currentRole, logout, setCurrentPage, currentPage, authLifecycleState } = useApp();
  const isAuthenticatedUser = Boolean(currentUser && authLifecycleState === 'AUTHENTICATED');
  const isClient = !isAuthenticatedUser || currentRole === 'client' || currentRole === 'prospective_client';

  const getWorkspaceTitle = () => {
    switch (currentPage) {
      case 'admin_dashboard':
      case 'admin_portal':
        return 'Firm Administration & Governance';
      case 'reviewer_workspace':
      case 'senior_reviewer_workspace':
      case 'reviewer_portal':
        return 'Senior Reviewer & CPA Workspace';
      case 'accountant_workspace':
      case 'staff_portal':
        return 'Staff Accountant Practice Workspace';
      case 'live_calendar':
        return 'Client Consultation Calendar';
      case 'virtual_consultation_room':
        return 'Confidential Video Room';
      case 'stage_one_onboard':
      case 'client_onboarding':
      case 'onboarding':
        return 'Stage 01: Client Onboarding Workspace';
      case 'staff_onboarding':
        return 'Staff Onboarding';
      case 'tax_forms_library':
        return 'Tax Forms Library';
      case 'client_portal':
        return 'Client Tax Center';
      default:
        return isClient ? 'Client Tax Center' : 'Staff Workspace';
    }
  };

  const getRoleBadge = () => {
    if (!isAuthenticatedUser) {
      return null;
    }
    switch (currentRole) {
      case 'super_admin':
      case 'admin':
        return <span className="bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">Admin</span>;
      case 'senior_reviewer':
        return <span className="bg-purple-500/20 text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">Senior CPA</span>;
      case 'client':
      case 'prospective_client':
        return <span className="bg-[#D4A843]/20 text-[#E2BD67] border border-[#D4A843]/30 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">Client</span>;
      default:
        return <span className="bg-blue-500/20 text-blue-300 border border-blue-500/30 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">Staff</span>;
    }
  };

  // These live workspaces own their module slots in the shared dashboard shell.
  // Retain legacy portal chrome for standalone calendar and onboarding tools.
  const sharedShellPages = new Set([
    'portal', 'client_portal', 'stage_one_onboard', 'client_onboarding', 'onboarding',
    'staff', 'staff_portal', 'accountant_workspace', 'reviewer_workspace',
    'senior_reviewer_workspace', 'reviewer_portal', 'admin_dashboard', 'admin_portal',
    'super_admin_console', 'admin_command_center', 'admin_users', 'admin_security',
    'admin_audit', 'admin_ai_control', 'admin_settings',
  ]);
  if (isAuthenticatedUser && sharedShellPages.has(currentPage)) return <>{children}</>;

  return (
    <div className="min-h-screen flex flex-col bg-[#06182B] text-[#F8F6F1] font-sans selection:bg-[#D4A843] selection:text-[#06182B]">
      {/* High-Security Portal Dedicated Header */}
      <header 
        className="sticky top-0 z-40 w-full bg-[#050E1A] border-b border-[#0B2748] shadow-lg select-none"
        role="banner"
        aria-label="Secure Portal Navigation"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 gap-4">
            
            {/* Left Zone: Firm Portal Identity */}
            <div className="flex items-center gap-3 sm:gap-4 min-w-0">
              <button
                type="button"
                onClick={() => setCurrentPage('home')}
                className="flex items-center gap-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] rounded-lg p-1"
                aria-label="DESTRIA TAX SERVICES, LLC Portal Home"
              >
                <BrandLogo size="sm" variant="compact" />
              </button>

              <div className="h-6 w-px bg-[#1E3A5F] hidden sm:block" aria-hidden="true" />

              {/* Workspace Badge & Security Tag */}
              <div className="hidden sm:flex flex-col min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-semibold text-slate-100 truncate">
                    {getWorkspaceTitle()}
                  </span>
                  {getRoleBadge()}
                </div>
                <div className="flex items-center gap-1 text-[10px] text-emerald-400">
                  <ShieldCheck className="w-3 h-3 text-emerald-400 flex-shrink-0" />
                  <span>256-Bit TLS &bull; Role-Scoped Access Controls</span>
                </div>
              </div>
            </div>

            {/* Right Zone: Controls & Account */}
            <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
              
              {/* Return to Public Site Button */}
              <button
                type="button"
                onClick={() => setCurrentPage('home')}
                className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white hover:bg-[#0B2748] border border-transparent hover:border-[#1E3A5F] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843]"
                aria-label="View Public Website"
              >
                <Globe className="w-3.5 h-3.5 text-slate-400" />
                <span>Public Website</span>
              </button>

              {isAuthenticatedUser && currentUser ? (
                <>
                  {/* Dedicated 44x44 Notification Bell */}
                  <NotificationBell />

                  {/* User Identity Pill */}
                  <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#0B2748]/60 border border-[#1E3A5F] text-xs">
                    <div className="w-7 h-7 rounded-lg bg-[#D4A843]/20 text-[#E2BD67] border border-[#D4A843]/40 font-bold flex items-center justify-center text-xs">
                      {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                    </div>
                    <div className="flex flex-col text-left">
                      <span className="font-semibold text-slate-200 text-xs truncate max-w-[140px]">
                        {currentUser.name || currentUser.email}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {/* Only clients have a client ID; never derive one from a staff user ID. */}
                        {['client', 'prospective_client'].includes(currentUser.role)
                          ? `Client ID: #${currentUser.clientId || currentUser.id?.slice(-5) || 'USER'}`
                          : `Staff · ${String(currentUser.role || '').replace(/_/g, ' ')}`}
                      </span>
                    </div>
                  </div>

                  {/* Sign Out Button */}
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setCurrentPage('home');
                    }}
                    className="min-h-[44px] px-3 sm:px-3.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-rose-200 bg-[#0B2748]/80 hover:bg-rose-950/40 border border-[#1E3A5F] hover:border-rose-800/60 transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
                    aria-label="Sign out of confidential session"
                    title="End secure session"
                  >
                    <LogOut className="w-4 h-4 text-slate-400 hover:text-rose-400" />
                    <span className="hidden sm:inline">Sign Out</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => setCurrentPage('client_login')}
                    className="min-h-[40px] px-3.5 rounded-xl text-xs font-semibold text-slate-200 hover:text-white bg-[#0B2748]/80 border border-[#1E3A5F] transition-colors"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setCurrentPage('client_register')}
                    className="min-h-[40px] px-3.5 rounded-xl text-xs font-bold text-[#071A2E] bg-[#D4A843] hover:bg-[#E2BD67] transition-colors"
                  >
                    Register
                  </button>
                </>
              )}

            </div>

          </div>
        </div>
      </header>

      {/* Main Workspace Canvas */}
      <main className="flex-1 min-w-0 bg-[#06182B]">
        {children}
      </main>

      {/* Restrained, Dedicated Portal Footer */}
      <footer 
        className="bg-[#050E1A] border-t border-[#0B2748] py-4 text-xs text-slate-400 select-none"
        role="contentinfo"
        aria-label="Secure Portal Footer"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-left">
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-[#D4A843]" />
            <span>
              &copy; {new Date().getFullYear()} DESTRIA TAX SERVICES, LLC &bull; Confidential Client & Practice Portal
            </span>
          </div>

          <div className="flex items-center gap-3 sm:gap-4 text-[11px] text-slate-400">
            <span className="text-slate-500 hidden sm:inline">&bull;</span>
            <a 
              href={COMPANY_CONTACT.phoneHref}
              className="text-slate-300 hover:text-[#E2BD67] transition-colors flex items-center gap-1 whitespace-nowrap"
            >
              <Phone className="w-3 h-3 text-[#D4A843] flex-shrink-0" />
              <span>Support: {COMPANY_CONTACT.phoneDisplay}</span>
            </a>
            <span className="text-slate-600">&bull;</span>
            <button type="button"
              onClick={() => setCurrentPage('security')}
              className="hover:text-slate-200 transition-colors underline"
            >
              Security Policy
            </button>
            <span className="text-slate-600">&bull;</span>
            <button type="button"
              onClick={() => setCurrentPage('privacy')}
              className="hover:text-slate-200 transition-colors underline"
            >
              Privacy Notice
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
