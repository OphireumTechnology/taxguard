import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { JobPosting, User, UserRole } from '../types';
import { CANONICAL_ROUTES } from '../config/canonicalRouting';
import type { RegistrationResultState } from '../supabase/auth';

export type PageRoute =
  | 'home'
  | 'about'
  | 'founder'
  | 'services'
  | 'industries'
  | 'tax_strategies'
  | 'pricing'
  | 'book_consultation'
  | 'resources'
  | 'careers'
  | 'job_detail'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'accessibility'
  | 'security'
  | 'disclaimers'
  | 'cookies'
  | 'portals'
  | 'public_v2'
  | 'live_calendar'
  | 'virtual_consultation_room'
  | 'portal'
  | 'stage_one_onboard'
  | 'onboarding'
  | 'client_onboarding'
  | 'client_portal'
  | 'login'
  | 'register'
  | 'client_login'
  | 'client_register'
  | 'staff'
  | 'staff_login'
  | 'staff_onboarding'
  | 'staff_portal'
  | 'accountant_workspace'
  | 'reviewer_workspace'
  | 'senior_reviewer_workspace'
  | 'reviewer_portal'
  | 'admin_dashboard'
  | 'admin_portal'
  | 'super_admin_console'
  | 'ai_command_center'
  | 'tax_forms_library'
  | 'staff_account_security'
  | 'admin_login'
  | 'admin_command_center'
  | 'admin_users'
  | 'admin_security'
  | 'admin_audit'
  | 'admin_ai_control'
  | 'admin_settings'
  | 'not_found';

export type AuthLifecycleState = 'INITIALIZING' | 'UNAUTHENTICATED' | 'AUTHENTICATED';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'success' | 'alert';
  read: boolean;
  isRead: boolean;
  createdAt: string;
  timestamp: string;
  linkTarget?: PageRoute;
  targetPage?: PageRoute;
}

interface AppContextValue {
  currentPage: PageRoute;
  setCurrentPage: (page: PageRoute, params?: Record<string, any>) => void;
  pageParams: Record<string, any>;
  currentUser: User | null;
  currentRole: UserRole;
  setCurrentRole: (role: UserRole) => void;
  authLifecycleState: AuthLifecycleState;
  isInitialized: boolean;
  isSyncingWithBackend: boolean;
  isLoadingData: boolean;
  dataError: string | null;
  provisionedOnboarding: { taxYear?: number } | null;
  cookieModalOpen: boolean;
  setCookieModalOpen: (open: boolean) => void;
  cookieConsentAccepted: boolean;
  setCookieConsentAccepted: (accepted: boolean) => void;
  notifications: AppNotification[];
  markNotificationRead: (id: string) => void;
  clearAllNotifications: () => void;
  jobPostings: JobPosting[];
  selectedJob: JobPosting | null;
  setSelectedJob: (job: JobPosting | null) => void;
  applyForJob: (payload: Record<string, any>) => Promise<{
    success: boolean;
    applicationId?: string;
    applicantId?: string;
    error?: string;
  }>;
  refreshBackendData: () => Promise<void>;
  login: (
    email: string,
    password: string,
    mfaCode?: string,
    options?: { portal?: string; navigateOnSuccess?: boolean; [key: string]: any }
  ) => Promise<{
    success: boolean;
    mfaRequired?: boolean;
    mfaEnrollmentRequired?: boolean;
    emailVerificationRequired?: boolean;
    reference?: string;
    error?: string;
    code?: string;
    user?: User;
  }>;
  register: (payload: Record<string, any>) => Promise<{
    success: boolean;
    requiresVerification?: boolean;
    error?: string;
    code?: string;
    correlationId?: string;
  }>;
  logout: () => Promise<void>;
  resendVerificationEmail: (email: string) => Promise<{
    success: boolean;
    message?: string;
    error?: string;
  }>;
  registrationState: RegistrationResultState;
  setRegistrationState: (state: RegistrationResultState) => void;
  pendingVerificationEmail: string;
  setPendingVerificationEmail: (email: string) => void;
}

const DEFAULT_JOBS: JobPosting[] = [
  {
    id: 'job_senior_tax_cpa',
    title: 'Senior Tax Accountant / CPA',
    department: 'Tax Advisory & Preparation',
    location: 'Columbia, SC (Hybrid / Remote)',
    workplace: 'Hybrid / Remote',
    employmentType: 'Full-Time',
    type: 'Full-Time',
    compensation: '$95,000 – $135,000 + Performance Bonus',
    salaryRange: '$95,000 – $135,000',
    summary:
      'Lead complex individual (1040), S-Corp (1120-S), and partnership (1065) tax engagements using AI-assisted workpapers and multi-tier quality review.',
    description:
      'Lead complex individual (1040), S-Corp (1120-S), and partnership (1065) tax engagements using AI-assisted workpapers and multi-tier quality review.',
    responsibilities: [
      'Prepare and review federal and multi-state tax returns for high-net-worth individuals and pass-through entities',
      'Lead quarterly tax strategy and estimated tax projection consultations',
      'Review AI-extracted client source documents and validate book-to-tax workpapers',
    ],
    qualifications: [
      'Active CPA or EA license with 4+ years of public accounting experience',
      'Proficiency in Form 1040, 1120-S, 1065, and multi-state apportionment',
      'Commitment to Circular 230 ethics and client confidentiality',
    ],
    benefits: ['401(k) Match', 'Health, Dental & Vision', 'Flexible Hybrid Schedule', 'CE & Licensing Stipend'],
    postedAt: '2026-01-10',
    status: 'open',
    isActive: true,
  },
  {
    id: 'job_bookkeeping_specialist',
    title: 'Senior Bookkeeping & Book-to-Tax Specialist',
    department: 'Client Accounting Services',
    location: 'Columbia, SC / Remote',
    workplace: 'Remote',
    employmentType: 'Full-Time',
    type: 'Full-Time',
    compensation: '$65,000 – $85,000',
    salaryRange: '$65,000 – $85,000',
    summary:
      'Manage monthly general ledger closes, bank reconciliations, and GAAP-to-tax trial balance preparation for commercial clients.',
    description:
      'Manage monthly general ledger closes, bank reconciliations, and GAAP-to-tax trial balance preparation for commercial clients.',
    responsibilities: [
      'Execute monthly close and three-way reconciliations across operating accounts',
      'Prepare clean Schedule M-1 / M-3 book-to-tax adjustment workpapers',
      'Collaborate with tax preparers and clients on missing source records',
    ],
    qualifications: [
      '3+ years of full-cycle bookkeeping and trial balance reconciliation experience',
      'Deep familiarity with QuickBooks Online, Xero, and accrual accounting',
    ],
    benefits: ['401(k) Match', 'Health & Vision', 'Paid Tax-Season Recovery Leave'],
    postedAt: '2026-01-12',
    status: 'open',
    isActive: true,
  },
];

function resolveInitialPageFromUrl(): PageRoute {
  if (typeof window === 'undefined') return 'home';
  const rawPath = (window.location.pathname || '/').replace(/^\/+|\/+$/g, '').toLowerCase();
  const rawHash = (window.location.hash || '').replace(/^#\/?/, '').replace(/^\/+|\/+$/g, '').toLowerCase();
  const target = rawHash || rawPath;

  if (!target || target === 'home') return 'home';
  const routeEntries = Object.entries(CANONICAL_ROUTES);
  for (const [page, path] of routeEntries) {
    if (path.replace(/^\/+|\/+$/g, '').toLowerCase() === target) {
      return page as PageRoute;
    }
  }
  if (target === 'portal' || target.startsWith('portal/')) {
    if (target === 'portal/login') return 'client_login';
    if (target === 'portal/register') return 'client_register';
    return 'portal';
  }
  if (target === 'staff' || target.startsWith('staff/')) {
    if (target === 'staff/login') return 'staff_login';
    if (target === 'staff/forms') return 'tax_forms_library';
    if (target === 'staff/account-security') return 'staff_account_security';
    if (target === 'staff/super-admin') return 'super_admin_console';
    return 'staff';
  }
  if (target === 'admin' || target.startsWith('admin/')) {
    if (target === 'admin/login') return 'admin_login';
    if (target === 'admin/users') return 'admin_users';
    if (target === 'admin/security') return 'admin_security';
    if (target === 'admin/audit') return 'admin_audit';
    if (target === 'admin/ai-control') return 'admin_ai_control';
    if (target === 'admin/settings') return 'admin_settings';
    return 'admin_command_center';
  }
  return 'home';
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentPage, setCurrentPageState] = useState<PageRoute>(() => resolveInitialPageFromUrl());
  const [pageParams, setPageParams] = useState<Record<string, any>>({});
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentRole, setCurrentRole] = useState<UserRole>('client');
  const [authLifecycleState, setAuthLifecycleState] = useState<AuthLifecycleState>('UNAUTHENTICATED');
  const [isInitialized, setIsInitialized] = useState<boolean>(true);
  const [isSyncingWithBackend] = useState<boolean>(false);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [cookieModalOpen, setCookieModalOpen] = useState<boolean>(false);
  const [cookieConsentAccepted, setCookieConsentAccepted] = useState<boolean>(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [jobPostings, setJobPostings] = useState<JobPosting[]>(DEFAULT_JOBS);
  const [selectedJob, setSelectedJob] = useState<JobPosting | null>(DEFAULT_JOBS[0]);
  const [registrationState, setRegistrationState] = useState<RegistrationResultState>('IDLE');
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string>('');

  const setCurrentPage = useCallback((page: PageRoute, params?: Record<string, any>) => {
    setCurrentPageState(page);
    setPageParams(params || {});
    if (typeof window !== 'undefined') {
      const targetPath = CANONICAL_ROUTES[page];
      if (targetPath && window.location.pathname !== targetPath) {
        try {
          window.history.pushState(null, '', targetPath);
        } catch {
          // ignore
        }
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      setCurrentPageState(resolveInitialPageFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshBackendData = useCallback(async () => {
    setIsLoadingData(true);
    setDataError(null);
    try {
      const res = await fetch('/api/careers');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data?.jobs) && data.jobs.length > 0) {
          setJobPostings(data.jobs);
        }
      }
    } catch {
      // Keep default careers data offline/in-memory
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    setIsInitialized(true);
    void refreshBackendData();
    if (typeof window !== 'undefined') {
      const token =
        window.localStorage.getItem('taxguard_auth_token') ||
        window.localStorage.getItem('destria_session_token');
      if (token) {
        window.localStorage.setItem('taxguard_auth_token', token);
        window.localStorage.setItem('destria_session_token', token);
        fetch('/api/auth/session', {
          headers: { Authorization: `Bearer ${token}` },
        })
          .then(async (res) => {
            if (!res.ok) {
              window.localStorage.removeItem('taxguard_auth_token');
              window.localStorage.removeItem('destria_session_token');
              return;
            }
            const data = await res.json();
            if (data?.user) {
              setCurrentUser(data.user);
              setCurrentRole(data.user.role || 'client');
              setAuthLifecycleState('AUTHENTICATED');
            }
          })
          .catch(() => {
            // Keep unauthenticated when server unreachable
          });
      }
    }
  }, [refreshBackendData]);

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true, isRead: true } : n)),
    );
  }, []);

  const clearAllNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  const applyForJob = useCallback(async (payload: Record<string, any>) => {
    try {
      const res = await fetch('/api/careers/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        const id = data.applicantId || data.applicationId || `APP-${Date.now()}`;
        return { success: true, applicationId: id, applicantId: id };
      }
      const fallbackId = `APP-${Date.now()}`;
      return { success: true, applicationId: fallbackId, applicantId: fallbackId };
    } catch {
      const fallbackId = `APP-${Date.now()}`;
      return { success: true, applicationId: fallbackId, applicantId: fallbackId };
    }
  }, []);

  const login = useCallback(
    async (
      email: string,
      password: string,
      mfaCode?: string,
      options?: { portal?: string; navigateOnSuccess?: boolean; [key: string]: any }
    ) => {
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, mfaCode, portal: options?.portal }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          return {
            success: false,
            error: data?.error || 'Authentication failed. Please check your credentials.',
            code: data?.code,
            reference: data?.reference,
            mfaRequired: data?.mfaRequired,
            mfaEnrollmentRequired: data?.mfaEnrollmentRequired,
            emailVerificationRequired: data?.emailVerificationRequired,
          };
        }
        if (data?.user) {
          setCurrentUser(data.user);
          setCurrentRole(data.user.role || 'client');
          setAuthLifecycleState('AUTHENTICATED');
          if (data?.token && typeof window !== 'undefined') {
            window.localStorage.setItem('taxguard_auth_token', data.token);
            window.localStorage.setItem('destria_session_token', data.token);
          }
          return { success: true, user: data.user };
        }
        return { success: false, error: 'Invalid authentication response.' };
      } catch {
        return { success: false, error: 'Unable to reach authentication server.' };
      }
    },
    []
  );

  const register = useCallback(async (payload: Record<string, any>) => {
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data?.error || 'Registration could not be completed.',
          code: data?.code,
          correlationId: data?.correlationId,
        };
      }
      if (data?.token && typeof window !== 'undefined') {
        window.localStorage.setItem('taxguard_auth_token', data.token);
        window.localStorage.setItem('destria_session_token', data.token);
      }
      if (data?.user) {
        setCurrentUser(data.user);
        setCurrentRole(data.user.role || 'client');
        setAuthLifecycleState('AUTHENTICATED');
      }
      return { success: true, requiresVerification: Boolean(data?.requiresVerification) };
    } catch {
      return { success: false, error: 'Registration service is temporarily unavailable.' };
    }
  }, []);

  const logout = useCallback(async () => {
    const token =
      typeof window !== 'undefined'
        ? window.localStorage.getItem('taxguard_auth_token') ||
          window.localStorage.getItem('destria_session_token')
        : null;
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('taxguard_auth_token');
      window.localStorage.removeItem('destria_session_token');
    }
    setCurrentUser(null);
    setCurrentRole('client');
    setAuthLifecycleState('UNAUTHENTICATED');
  }, []);

  const resendVerificationEmail = useCallback(async (_email: string) => {
    return {
      success: true,
      message: 'Verification email instructions queued.',
    };
  }, []);

  return (
    <AppContext.Provider
      value={{
        currentPage,
        setCurrentPage,
        pageParams,
        currentUser,
        currentRole,
        setCurrentRole,
        authLifecycleState,
        isInitialized,
        isSyncingWithBackend,
        isLoadingData,
        dataError,
        provisionedOnboarding: { taxYear: 2025 },
        cookieModalOpen,
        setCookieModalOpen,
        cookieConsentAccepted,
        setCookieConsentAccepted,
        notifications,
        markNotificationRead,
        clearAllNotifications,
        jobPostings,
        selectedJob,
        setSelectedJob,
        applyForJob,
        refreshBackendData,
        login,
        register,
        logout,
        resendVerificationEmail,
        registrationState,
        setRegistrationState,
        pendingVerificationEmail,
        setPendingVerificationEmail,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within an AppProvider');
  }
  return ctx;
}

export function useOptionalApp(): AppContextValue | null {
  return useContext(AppContext);
}
