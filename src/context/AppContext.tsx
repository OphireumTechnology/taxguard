import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  applyCanonicalUrl,
  CANONICAL_ROUTES,
  resolvePageFromUrl,
  type CanonicalPageRoute,
} from '../config/canonicalRouting';
import type { JobPosting, ServicePlan, User, UserRole } from '../types';
import type { RegistrationResultState } from '../supabase/auth';

export type PageRoute = CanonicalPageRoute;

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  read: boolean;
  isRead: boolean;
  createdAt: string;
  timestamp: string;
  link?: string;
  targetNav?: string;
  [key: string]: any;
}

export interface LoginResult {
  success: boolean;
  error?: string;
  code?: string;
  reference?: string;
  mfaRequired?: boolean;
  mfaEnrollmentRequired?: boolean;
  emailVerificationRequired?: boolean;
  user?: User;
}

export interface RegisterInput {
  email: string;
  password: string;
  name?: string;
  legalFirstName?: string;
  legalLastName?: string;
  phone?: string;
  companyName?: string;
  taxpayerType?: string;
  entityClassification?: string;
  taxYear?: number;
  [key: string]: any;
}

export interface RegisterResult {
  success: boolean;
  status?: RegistrationResultState;
  duplicateRegistration?: boolean;
  error?: string;
  code?: string;
  emailVerificationRequired?: boolean;
  user?: User;
}

export interface AppContextValue {
  currentPage: PageRoute;
  setCurrentPage: (page: PageRoute, params?: Record<string, any>) => void;
  pageParams: Record<string, any>;
  currentUser: User | null;
  currentRole: UserRole;
  setCurrentRole: (role: UserRole) => void;
  authLifecycleState: 'INITIALIZING' | 'UNAUTHENTICATED' | 'AUTHENTICATED';
  isInitialized: boolean;
  isSyncingWithBackend: boolean;
  login: (
    email: string,
    password: string,
    mfaCode?: string,
    options?: { portal?: string; [key: string]: any },
  ) => Promise<LoginResult>;
  register: (input: RegisterInput) => Promise<RegisterResult>;
  logout: () => Promise<void>;
  resendVerificationEmail: (email: string) => Promise<{ success: boolean; error?: string; message?: string }>;
  registrationState: RegistrationResultState;
  setRegistrationState: (state: RegistrationResultState) => void;
  pendingVerificationEmail: string | null;
  setPendingVerificationEmail: (email: string | null) => void;
  provisionedOnboarding: { taxYear?: number; clientId?: string; [key: string]: any } | null;
  servicePlans: ServicePlan[];
  jobPostings: JobPosting[];
  selectedJob: JobPosting | null;
  setSelectedJob: (job: JobPosting | null) => void;
  applyForJob: (payload: Record<string, any>) => Promise<{ success: boolean; error?: string; applicationId?: string; applicantId?: string }>;
  isLoadingData: boolean;
  dataError: string | null;
  refreshBackendData: () => Promise<void>;
  notifications: NotificationItem[];
  markNotificationRead: (id: string) => void;
  clearAllNotifications: () => void;
  cookieModalOpen: boolean;
  setCookieModalOpen: (open: boolean) => void;
  setCookieConsentAccepted: (accepted: boolean) => void;
}

const DEFAULT_SERVICE_PLANS: ServicePlan[] = [
  {
    id: 'plan-individual-core',
    name: 'Individual Tax & Advisory',
    tagline: 'Comprehensive federal & multi-state personal return preparation',
    price: 495,
    billingPeriod: 'one-time',
    idealFor: 'W-2 Professionals, Equity Compensation & Investors',
    description:
      'CPA-reviewed Form 1040 preparation with investment Schedules B/D, state filings, and year-end withholding review.',
    features: [
      'Form 1040 + Federal & State Schedules',
      'Equity & Capital Gains Reconciliation (1099-B)',
      'Encrypted Stage 02 Document Vault',
      'Maker-Checker CPA Review Prior to Filing',
    ],
  },
  {
    id: 'plan-business-advisory',
    name: 'Business Growth & Tax Suite',
    tagline: 'Integrated S-Corp, Partnership & C-Corp compliance with advisory',
    price: 450,
    billingPeriod: 'monthly',
    idealFor: 'LLCs, S-Corporations & Operating Businesses ($250K–$5M)',
    description:
      'Year-round ledger oversight, S-Corp reasonable compensation planning, PTET modeling, and business tax return preparation.',
    features: [
      'Form 1120-S, 1065, or 1120 Return Preparation',
      'Quarterly Tax Projections & PTET Modeling',
      'Dedicated Bookkeeper & CPA Review Channel',
      'Book-to-Tax Reconciliation (Schedule M-1/M-3)',
    ],
    isPopular: true,
  },
  {
    id: 'plan-enterprise-cfo',
    name: 'Private Practice CFO & Multi-Entity',
    tagline: 'Full-cycle accounting, R&D credits & multi-state advisory',
    price: 1250,
    billingPeriod: 'monthly',
    idealFor: 'Multi-Entity Groups, Real Estate Portfolios & High-Growth Firms',
    description:
      'Complete double-entry monthly close, multi-entity consolidation, audit defense, and proactive wealth & tax structuring.',
    features: [
      'Full Monthly Double-Entry Ledger & Period Close',
      'Multi-Entity & Multi-State Nexus Compliance',
      'Dedicated Senior CPA Reviewer & Advisory Briefings',
      'Priority Virtual Consultation Room Access',
    ],
  },
];

const DEFAULT_JOB_POSTINGS: JobPosting[] = [
  {
    id: 'job-senior-cpa-reviewer',
    title: 'Senior Tax Reviewer (CPA / EA)',
    department: 'Tax Quality & Assurance',
    type: 'Full-time',
    workplace: 'Hybrid / Remote',
    location: 'Columbia, SC / Remote (US)',
    salaryRange: '$105,000 – $135,000',
    description:
      'Lead independent maker-checker quality control reviews across Form 1040, 1120-S, 1065, and multi-state returns inside TaxGuard.',
    responsibilities: [
      'Execute independent Stage 06 and Stage 10 tax return quality reviews',
      'Validate deterministic book-to-tax adjustments and workpaper provenance',
      'Mentor staff tax accountants on complex corporate and real estate positions',
    ],
    requirements: [
      'Active CPA or Enrolled Agent credential in good standing with current PTIN',
      '5+ years public accounting tax review experience (1040, 1120-S, 1065)',
      'Strong mastery of IRC § 7216, Circular 230, and multi-state apportionment',
    ],
    status: 'open',
    isActive: true,
  },
  {
    id: 'job-tax-accountant',
    title: 'Staff Tax Accountant',
    department: 'Tax Preparation',
    type: 'Full-time',
    workplace: 'Hybrid',
    location: 'Columbia, SC',
    salaryRange: '$72,000 – $92,000',
    description:
      'Prepare complex individual, S-Corp, and partnership engagements while partnering with clients through guided onboarding and collection.',
    responsibilities: [
      'Reconcile trial balances to tax return schedules and workpapers',
      'Manage Stage 02–09 client clarification requests and source verification',
      'Prepare federal and state draft returns for senior reviewer authorization',
    ],
    requirements: [
      'Bachelor’s or Master’s in Accounting; CPA track preferred',
      '2+ years federal & multi-state tax preparation experience',
    ],
    status: 'open',
    isActive: true,
  },
  {
    id: 'job-client-operations',
    title: 'Client Service & Onboarding Specialist',
    department: 'Practice Operations',
    type: 'Full-time',
    workplace: 'Remote',
    location: 'Remote (US)',
    salaryRange: '$56,000 – $68,000',
    description:
      'Guide clients smoothly through Stage 01 onboarding, document vault intake, consultation scheduling, and proactive follow-ups.',
    responsibilities: [
      'Monitor client request queues and unresolved onboarding steps',
      'Coordinate consultation bookings and pre-meeting readiness checks',
      'Maintain crisp, empathetic communication within the TaxGuard portal',
    ],
    requirements: [
      '3+ years in financial services, CPA firm operations, or client success',
      'Exceptional organizational rigor and confidentiality discipline',
    ],
    status: 'open',
    isActive: true,
  },
];

const AppContext = createContext<AppContextValue | null>(null);

const USER_STORAGE_KEY = 'taxguard_current_user';
const TOKEN_STORAGE_KEY = 'taxguard_session_token';

function readInitialUser(): User | null {
  if (typeof window === 'undefined') return null;
  try {
    const token = window.localStorage.getItem(TOKEN_STORAGE_KEY) || window.localStorage.getItem('token');
    const raw = window.localStorage.getItem(USER_STORAGE_KEY);
    if (!token || !raw) return null;
    const parsed = JSON.parse(raw) as User;
    return parsed?.id ? parsed : null;
  } catch {
    return null;
  }
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentPage, setCurrentPageState] = useState<PageRoute>(() => {
    if (typeof window === 'undefined') return 'home';
    return resolvePageFromUrl(window.location.pathname, window.location.hash) || 'home';
  });
  const [pageParams, setPageParams] = useState<Record<string, any>>({});
  const [currentUser, setCurrentUser] = useState<User | null>(() => readInitialUser());
  const [authLifecycleState, setAuthLifecycleState] = useState<'INITIALIZING' | 'UNAUTHENTICATED' | 'AUTHENTICATED'>(() =>
    readInitialUser() ? 'AUTHENTICATED' : 'UNAUTHENTICATED',
  );
  const [isInitialized, setIsInitialized] = useState<boolean>(true);
  const [isSyncingWithBackend] = useState<boolean>(false);
  const [registrationState, setRegistrationState] = useState<RegistrationResultState>('IDLE');
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState<string | null>(null);
  const [provisionedOnboarding, setProvisionedOnboarding] = useState<{ taxYear?: number; clientId?: string } | null>(null);
  const [servicePlans, setServicePlans] = useState<ServicePlan[]>(DEFAULT_SERVICE_PLANS);
  const [jobPostings, setJobPostings] = useState<JobPosting[]>(DEFAULT_JOB_POSTINGS);
  const [selectedJob, setSelectedJob] = useState<JobPosting | null>(null);
  const [isLoadingData, setIsLoadingData] = useState<boolean>(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [cookieModalOpen, setCookieModalOpen] = useState<boolean>(false);

  const setCurrentPage = useCallback((page: PageRoute, params: Record<string, any> = {}) => {
    setCurrentPageState(page);
    setPageParams(params);
    if (typeof window !== 'undefined') {
      const routeMeta = CANONICAL_ROUTES[page];
      if (routeMeta?.path) {
        applyCanonicalUrl(routeMeta.path, page);
      }
    }
  }, []);

  const refreshBackendData = useCallback(async () => {
    setIsLoadingData(true);
    setDataError(null);
    try {
      const [plansRes, jobsRes] = await Promise.allSettled([
        fetch('/api/public/service-plans'),
        fetch('/api/careers/jobs'),
      ]);
      if (plansRes.status === 'fulfilled' && plansRes.value.ok) {
        const data = await plansRes.value.json();
        if (Array.isArray(data?.plans) && data.plans.length > 0) setServicePlans(data.plans);
      }
      if (jobsRes.status === 'fulfilled' && jobsRes.value.ok) {
        const data = await jobsRes.value.json();
        if (Array.isArray(data?.jobs) && data.jobs.length > 0) setJobPostings(data.jobs);
      }
    } catch {
      // Keep built-in defaults cleanly when server is restarting
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void refreshBackendData();
  }, [refreshBackendData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPop = () => {
      const resolved = resolvePageFromUrl(window.location.pathname, window.location.hash);
      if (resolved) setCurrentPageState(resolved);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const persistSession = (token: string, user: User) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
      window.localStorage.setItem('token', token);
      window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    }
    setCurrentUser(user);
    setAuthLifecycleState('AUTHENTICATED');
    if (user.clientId) {
      setProvisionedOnboarding({ clientId: user.clientId, taxYear: 2025 });
    }
  };

  const login: AppContextValue['login'] = async (email, password, mfaCode, options) => {
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, mfaCode, ...options }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          error: data.error || 'Authentication could not be verified.',
          code: data.code || 'INVALID_CREDENTIALS',
          mfaRequired: Boolean(data.mfaRequired),
          mfaEnrollmentRequired: Boolean(data.mfaEnrollmentRequired),
          emailVerificationRequired: Boolean(data.emailVerificationRequired),
        };
      }
      if (data.token && data.user) {
        persistSession(data.token, data.user);
        return { success: true, user: data.user };
      }
      return { success: false, error: 'Server did not issue a session token.' };
    } catch {
      return { success: false, error: 'Unable to reach authentication server.', code: 'PROVIDER_UNAVAILABLE' };
    }
  };

  const register: AppContextValue['register'] = async (input) => {
    setRegistrationState('SUBMITTING');
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRegistrationState('FAILED');
        return {
          success: false,
          status: 'FAILED',
          duplicateRegistration: Boolean(data.duplicateRegistration || data.code === 'DUPLICATE_ACCOUNT'),
          error: data.error || 'Registration failed.',
          code: data.code || 'VALIDATION_ERROR',
        };
      }
      if (data.emailVerificationRequired) {
        setRegistrationState('EMAIL_VERIFICATION_REQUIRED');
        setPendingVerificationEmail(input.email);
        return {
          success: false,
          status: 'EMAIL_VERIFICATION_REQUIRED',
          emailVerificationRequired: true,
          code: 'EMAIL_VERIFICATION_REQUIRED',
        };
      }
      if (data.token && data.user) {
        persistSession(data.token, data.user);
        setRegistrationState('READY');
        return { success: true, status: 'READY', user: data.user };
      }
      setRegistrationState('READY');
      return { success: true, status: 'READY' };
    } catch {
      setRegistrationState('FAILED');
      return { success: false, status: 'FAILED', error: 'Unable to reach registration service.' };
    }
  };

  const logout = useCallback(async () => {
    try {
      const token =
        typeof window !== 'undefined' ? window.localStorage.getItem(TOKEN_STORAGE_KEY) : null;
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }).catch(() => undefined);
    } finally {
      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
        window.localStorage.removeItem('token');
        window.localStorage.removeItem(USER_STORAGE_KEY);
      }
      setCurrentUser(null);
      setAuthLifecycleState('UNAUTHENTICATED');
      setProvisionedOnboarding(null);
      setIsInitialized(true);
    }
  }, []);

  const resendVerificationEmail = async (email: string) => {
    try {
      const res = await fetch('/api/auth/resend-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      return res.ok
        ? { success: true, message: data.message }
        : { success: false, error: data.error || 'Failed to resend email.' };
    } catch {
      return { success: false, error: 'Verification service unavailable.' };
    }
  };

  const applyForJob = async (payload: Record<string, any>) => {
    try {
      const res = await fetch('/api/careers/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return { success: false, error: data.error || 'Application could not be submitted.' };
      const id = data.applicantId || data.applicationId;
      return { success: true, applicationId: id, applicantId: id };
    } catch {
      return { success: false, error: 'Careers application service unavailable.' };
    }
  };

  const setCurrentRole = (role: UserRole) => {
    setCurrentUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, role };
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const clearAllNotifications = () => setNotifications([]);

  const setCookieConsentAccepted = (accepted: boolean) => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('taxguard_cookie_consent', accepted ? 'accepted' : 'custom');
    }
    setCookieModalOpen(false);
  };

  const value: AppContextValue = {
    currentPage,
    setCurrentPage,
    pageParams,
    currentUser,
    currentRole: currentUser?.role || 'guest',
    setCurrentRole,
    authLifecycleState,
    isInitialized,
    isSyncingWithBackend,
    login,
    register,
    logout,
    resendVerificationEmail,
    registrationState,
    setRegistrationState,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    provisionedOnboarding,
    servicePlans,
    jobPostings,
    selectedJob,
    setSelectedJob,
    applyForJob,
    isLoadingData,
    dataError,
    refreshBackendData,
    notifications,
    markNotificationRead,
    clearAllNotifications,
    cookieModalOpen,
    setCookieModalOpen,
    setCookieConsentAccepted,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used within AppProvider');
  }
  return ctx;
}

export function useOptionalApp(): AppContextValue | null {
  return useContext(AppContext);
}
