import { StaffInvitationFlow } from './StaffInvitationFlow';
import { StaffMfaRecoveryEnrollmentFlow } from './StaffMfaRecoveryEnrollmentFlow';
import { isStaffIdentityDevelopmentConfigured } from '../../supabase/config';
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { isLocalServerLoginBuild } from '../../context/localServerLogin';
import { BrandLogo } from '../common/BrandLogo';
import { InternationalPhoneInput } from '../common/InternationalPhoneInput';
import { COMPANY_CONTACT } from '../../config/companyBranding';
import {
  requestPasswordReset as requestSupabasePasswordReset,
  ControlledAuthErrorCode,
  RegistrationResultState
} from '../../supabase/auth';
import { validateRegistrationInput } from '../../supabase/registrationValidation';
import { isSupabaseConfigured } from '../../supabase/config';
import { TotpEnrollmentPanel } from './TotpEnrollmentPanel';
import { logout as signOutProvider } from '../../supabase/auth';
import { AuthConfigurationNotice } from './AuthConfigurationNotice';
import {
  Lock,
  Mail,
  Key,
  Eye,
  EyeOff,
  Fingerprint,
  UserCheck,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  RefreshCw,
  Loader2
} from 'lucide-react';
import { ClientPortalLoginLayout } from './client-portal/ClientPortalLoginLayout';
import { ClientPortalTrustIndicators } from './client-portal/ClientPortalTrustIndicators';
import { StaffPortalLoginLayout } from './staff-portal/StaffPortalLoginLayout';

const REGISTRATION_STATE_LABELS: Record<RegistrationResultState, string> = {
  IDLE: 'Ready to Register',
  SUBMITTING: 'Creating Your TaxGuard Account...',
  ACCOUNT_CREATED: 'Account Created — Verifying Session Policy...',
  EMAIL_VERIFICATION_REQUIRED: 'Email Verification Required',
  ESTABLISHING_SESSION: 'Establishing Server-Authoritative Session...',
  INITIALIZING_CLIENT: 'Provisioning Client Profile & Tenant Membership...',
  INITIALIZING_CASE: 'Initializing Tax Year & Stage 01 Onboarding Case...',
  READY: 'Onboarding Workspace Ready — Redirecting...',
  FAILED: 'Registration Could Not Be Completed'
};

/** Failures (rate limit, unconfigured service) must never be presented as a sent recovery email. */
export function passwordResetOutcome(result: { success: boolean; error?: string }): { error?: string } {
  return result.success ? {} : { error: result.error || 'Password recovery could not be requested. Please try again later.' };
}

export const ClientLoginPage: React.FC = () => {
  const fieldPrefix = React.useId();
  const {
    login,
    setCurrentPage,
    currentUser,
    resendVerificationEmail,
    setRegistrationState,
    setPendingVerificationEmail
  } = useApp();

  useEffect(() => {
    // The route guard already moved this client to the portal; the address belongs to it (as on StaffLoginPage).
    if (currentUser?.role === 'client' && currentUser.status === 'active' && currentUser.clientId?.trim()) return;
    if (
      typeof window !== 'undefined' &&
      (window.location.pathname !== '/portal/login' || window.location.hash)
    ) {
      try {
        window.history.replaceState(null, '', '/portal/login');
      } catch {
        // fallback
      }
    }
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<ControlledAuthErrorCode | null>(null);
  const [loading, setLoading] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendingVerification, setResendingVerification] = useState(false);
  // Client sign-in challenge (C2): shown when the account has a verified authenticator.
  const [mfaStep, setMfaStep] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Forgot Password State
  const [isForgotPasswordMode, setIsForgotPasswordMode] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [resetLoading, setResetLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setErrorCode(null);
    setResendNotice(null);
    setLoading(true);
    const result = await login(email, password, mfaStep ? mfaCode : undefined);
    setLoading(false);

    if (result.success) {
      setMfaStep(false); setMfaCode('');
      setCurrentPage('portal');
      return;
    }

    if (result.mfaRequired) {
      setMfaCode('');
      setErrorCode(mfaStep ? 'INVALID_CREDENTIALS' : null);
      setError(mfaStep ? (result.error || 'That code was not accepted. Enter the current code from your authenticator app.') : null);
      setMfaStep(true);
      return;
    }

    if (result.emailVerificationRequired || result.code === 'EMAIL_VERIFICATION_REQUIRED') {
      setPendingVerificationEmail(email.trim().toLowerCase());
      setRegistrationState('EMAIL_VERIFICATION_REQUIRED');
      setErrorCode('EMAIL_VERIFICATION_REQUIRED');
      setError(
        result.error ||
          'Your TaxGuard account has been created. Please verify your email address to securely activate your Client Tax Center.'
      );
      return;
    }

    setErrorCode(result.code || 'INVALID_CREDENTIALS');
    setError(result.error || 'Invalid client credentials. Please check your email and password.');
  };

  const handleResendVerification = async () => {
    if (!email.trim()) return;
    setResendingVerification(true);
    setResendNotice(null);
    const res = await resendVerificationEmail(email.trim());
    setResendingVerification(false);
    if (res.success) {
      setResendNotice(res.message);
    } else {
      setError(res.error || 'Could not resend verification email. Please try again shortly.');
    }
  };

  const handlePasswordResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim() || !isSupabaseConfigured()) return;
    setResetLoading(true);
    setError(null);
    setResetSuccess(null);
    const result = await requestSupabasePasswordReset(resetEmail.trim());
    setResetLoading(false);
    const outcome = passwordResetOutcome(result);
    if (outcome.error) {
      setError(outcome.error);
      return;
    }
    setResetSuccess(
      result.message ||
        'If an account exists for this email address, password recovery instructions have been sent.'
    );
  };

  return (
    <ClientPortalLoginLayout>
      {/* Right Section: Enterprise Client Authentication Panel (static, zero form animations) */}
      <div className="relative overflow-hidden rounded-2xl border border-[rgba(212,168,67,0.28)] bg-gradient-to-b from-[#0D2745] to-[#081C33] p-6 sm:p-8 shadow-[0_24px_64px_rgba(2,10,20,0.68)] space-y-6">
        {/* Subtle Champagne-Gold Architectural Top Accent */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#D4A843] to-transparent opacity-85"
        />

        {/* Brand Identity & Portal Heading */}
        <div className="flex flex-col items-center text-center space-y-3">
          <BrandLogo variant="emblem" size="lg" />
          <div className="space-y-1.5">
            <h1 className="font-serif text-2xl sm:text-[1.75rem] font-extrabold tracking-tight text-white">
              {isForgotPasswordMode ? 'Reset Password' : 'Client Portal Login'}
            </h1>
            {!isForgotPasswordMode && (
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#D4A843]">
                Your Financial Information. Your Secure Digital Gateway.
              </p>
            )}
            <p className="text-xs leading-relaxed text-slate-300 max-w-sm mx-auto">
              {isForgotPasswordMode
                ? 'Enter your registered email address to receive an authorized password recovery link.'
                : 'Access your encrypted tax documents, live return status, and CPA messages.'}
            </p>
          </div>
        </div>

        <AuthConfigurationNotice />

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs space-y-2"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <span>{error}</span>
                {errorCode && (
                  <div className="text-[10px] font-mono text-rose-300/80">
                    Code: {errorCode}
                  </div>
                )}
              </div>
            </div>
            {errorCode === 'EMAIL_VERIFICATION_REQUIRED' && (
              <div className="pt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={resendingVerification}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#D4A843] text-[#071A2E] font-bold text-[11px] hover:bg-[#E1BB60] transition-colors disabled:opacity-50"
                >
                  {resendingVerification ? 'Sending...' : 'Resend Verification Email'}
                </button>
              </div>
            )}
          </div>
        )}

        {resendNotice && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            <span>{resendNotice}</span>
          </div>
        )}

        {resetSuccess && (
          <div
            role="status"
            className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
            <span>{resetSuccess}</span>
          </div>
        )}

        {isForgotPasswordMode ? (
          <form onSubmit={handlePasswordResetSubmit} className="space-y-4 text-xs">
            <div>
              <label
                className="block text-slate-200 font-semibold mb-1.5 tracking-wide"
                htmlFor={`${fieldPrefix}-auth-1`}
              >
                Registered Account Email
              </label>
              <div className="relative">
                <Mail
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id={`${fieldPrefix}-auth-1`}
                  type="email"
                  autoComplete="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[46px] bg-[#06182B] border border-[rgba(148,163,184,0.24)] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4A843] focus:ring-1 focus:ring-[#D4A843]/40"
                />
              </div>
            </div>

            <div className="pt-1 space-y-2.5">
              <button
                type="submit"
                disabled={resetLoading || !isSupabaseConfigured()}
                className="w-full min-h-[48px] py-3 px-4 rounded-xl font-bold text-sm text-[#06182B] bg-gradient-to-r from-[#D4A843] via-[#D4A843] to-[#E1BB60] hover:brightness-105 transition-colors flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(212,168,67,0.28)] disabled:opacity-50"
              >
                <Mail className="w-4 h-4" aria-hidden="true" />
                {resetLoading ? 'Dispatching Reset Link...' : 'Send Password Reset Email'}
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsForgotPasswordMode(false);
                  setError(null);
                  setErrorCode(null);
                  setResetSuccess(null);
                }}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-[#06182B] hover:bg-[#102D4F] border border-[rgba(148,163,184,0.22)] text-slate-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                Back to Sign In
              </button>
            </div>
          </form>
        ) : (
          <>
            <form onSubmit={handleSubmit} className="space-y-4 text-xs">
              <div>
                <label
                  className="block text-slate-200 font-semibold mb-1.5 tracking-wide"
                  htmlFor={`${fieldPrefix}-auth-2`}
                >
                  Email Address
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id={`${fieldPrefix}-auth-2`}
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full min-h-[46px] bg-[#06182B] border border-[rgba(148,163,184,0.24)] rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4A843] focus:ring-1 focus:ring-[#D4A843]/40"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    className="text-slate-200 font-semibold tracking-wide"
                    htmlFor={`${fieldPrefix}-auth-3`}
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setIsForgotPasswordMode(true);
                      setResetEmail(email);
                      setError(null);
                      setErrorCode(null);
                      setResetSuccess(null);
                    }}
                    className="text-[11px] font-medium text-[#E1BB60] hover:text-[#F3D283] hover:underline"
                  >
                    Forgot Password?
                  </button>
                </div>
                <div className="relative">
                  <Key
                    className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id={`${fieldPrefix}-auth-3`}
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full min-h-[46px] bg-[#06182B] border border-[rgba(148,163,184,0.24)] rounded-xl pl-10 pr-11 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#D4A843] focus:ring-1 focus:ring-[#D4A843]/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {mfaStep && (
                <div
                  className="space-y-2 rounded-xl border border-[rgba(212,168,67,0.34)] bg-[#06182B]/90 p-4"
                  role="group"
                  aria-labelledby={`${fieldPrefix}-mfa-legend`}
                >
                  <p id={`${fieldPrefix}-mfa-legend`} role="status" className="text-slate-200 leading-relaxed">
                    Your account is protected by an authenticator. Enter the 6-digit code from your app to finish signing in.
                  </p>
                  <label
                    className="block text-slate-200 font-semibold"
                    htmlFor={`${fieldPrefix}-auth-mfa`}
                  >
                    Authenticator code
                  </label>
                  <input
                    id={`${fieldPrefix}-auth-mfa`}
                    required
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="w-full min-h-[46px] bg-[#0A1F38] border border-[rgba(148,163,184,0.28)] rounded-xl px-3.5 py-2.5 text-base font-mono tracking-[0.28em] text-white focus:outline-none focus:border-[#D4A843] focus:ring-1 focus:ring-[#D4A843]/40"
                  />
                  <button
                    type="button"
                    className="text-[11px] font-medium text-[#E1BB60] hover:underline"
                    onClick={() => {
                      setMfaStep(false);
                      setMfaCode('');
                      setPassword('');
                      setError(null);
                      setErrorCode(null);
                      void signOutProvider().catch(() => undefined);
                    }}
                  >
                    Use a different account
                  </button>
                </div>
              )}

              <div className="pt-1.5">
                <button
                  type="submit"
                  disabled={loading || !isSupabaseConfigured()}
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl font-bold text-sm text-[#06182B] bg-gradient-to-r from-[#D4A843] via-[#D4A843] to-[#E1BB60] hover:brightness-105 transition-colors flex items-center justify-center gap-2 shadow-[0_8px_24px_rgba(212,168,67,0.28)] disabled:opacity-50"
                >
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  {loading ? 'Authenticating...' : mfaStep ? 'Verify code and sign in' : 'Sign In Securely'}
                </button>
              </div>
            </form>

            {/* Biometric / Passkey Hardware Authentication (Uncommissioned) */}
            <div className="pt-4 border-t border-[rgba(148,163,184,0.16)] space-y-2 text-center">
              <div
                aria-disabled="true"
                className="flex w-full min-h-[42px] items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#06182B]/80 border border-[rgba(148,163,184,0.18)] text-slate-400 text-xs select-none opacity-75 cursor-not-allowed"
              >
                <Fingerprint className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                <span>Touch ID / Face ID Biometric Login (Not Configured)</span>
              </div>
              <p className="text-[11px] leading-relaxed text-slate-400">
                Hardware WebAuthn is unavailable. Please authenticate securely with your password.
              </p>
            </div>

            <div className="border-t border-[rgba(148,163,184,0.14)] pt-4 text-center text-xs text-slate-300">
              Don&apos;t have an account yet?{' '}
              <button
                type="button"
                onClick={() => {
                  setRegistrationState('IDLE');
                  setCurrentPage('client_register');
                }}
                className="text-[#E1BB60] font-semibold hover:text-[#F3D283] hover:underline"
              >
                Register Client Account
              </button>
            </div>
          </>
        )}
      </div>

      {/* Truthful Conceptual Client Confidence Indicators */}
      <ClientPortalTrustIndicators />
    </ClientPortalLoginLayout>
  );
};

export const ClientRegisterPage: React.FC = () => {
  const fieldPrefix = React.useId();
  const {
    register,
    setCurrentPage,
    currentUser,
    registrationState,
    setRegistrationState,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    resendVerificationEmail
  } = useApp();

  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [category, setCategory] = useState('individual');
  const [contactMethod, setContactMethod] = useState('portal');
  const [timeZone, setTimeZone] = useState('America/New_York');
  const [referralSource, setReferralSource] = useState('Client Referral');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<ControlledAuthErrorCode | null>(null);
  const [errorCorrelationId, setErrorCorrelationId] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState<string | null>(null);
  const [phoneE164, setPhoneE164] = useState<string | null>(null);
  const [resendingEmail, setResendingEmail] = useState(false);
  const submittingRef = useRef(false);
  const resendingRef = useRef(false);

  const REGISTRATION_TAB_LOCK_KEY = 'tg_registration_inflight_v1';
  const REGISTRATION_TAB_LOCK_TTL_MS = 15_000;

  const acquireCrossTabRegistrationLock = (): string | null => {
    if (typeof window === 'undefined' || !window.localStorage) return 'single-tab';
    const token = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const now = Date.now();
    try {
      const existingRaw = window.localStorage.getItem(REGISTRATION_TAB_LOCK_KEY);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw) as { expiresAt?: number };
        if (typeof parsed?.expiresAt === 'number' && parsed.expiresAt > now) {
          return null;
        }
      }
      window.localStorage.setItem(
        REGISTRATION_TAB_LOCK_KEY,
        JSON.stringify({ token, expiresAt: now + REGISTRATION_TAB_LOCK_TTL_MS })
      );
      return token;
    } catch {
      return token;
    }
  };

  const releaseCrossTabRegistrationLock = (token: string | null) => {
    if (!token || token === 'single-tab' || typeof window === 'undefined' || !window.localStorage) return;
    try {
      const existingRaw = window.localStorage.getItem(REGISTRATION_TAB_LOCK_KEY);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw) as { token?: string };
        if (parsed?.token === token) {
          window.localStorage.removeItem(REGISTRATION_TAB_LOCK_KEY);
        }
      }
    } catch {
      // ignore storage cleanup errors
    }
  };

  useEffect(() => {
    // The route guard already moved this client to the portal; the address belongs to it (as on StaffLoginPage).
    if (currentUser?.role === 'client' && currentUser.status === 'active' && currentUser.clientId?.trim()) return;
    if (
      typeof window !== 'undefined' &&
      (window.location.pathname !== '/portal/register' || window.location.hash)
    ) {
      try {
        window.history.replaceState(null, '', '/portal/register');
      } catch {
        // fallback
      }
    }
  }, []);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured()) return;
    // Synchronous double-submission guard against double-clicks, Enter repeats, and React re-entry.
    if (submittingRef.current) return;
    submittingRef.current = true;

    setError(null);
    setErrorCode(null);
    setErrorCorrelationId(null);
    setResendMessage(null);

    const validation = validateRegistrationInput({
      firstName,
      middleName,
      lastName,
      email,
      phone: phoneE164 || phone,
      password,
      confirmPassword,
      requireConfirmPassword: true,
      acceptedTerms,
      requireTerms: true,
      category,
      company,
      preferredChannel: contactMethod,
      timeZone,
      referralSource
    });

    if (!validation.valid) {
      submittingRef.current = false;
      setRegistrationState('FAILED');
      setErrorCode(validation.code || 'VALIDATION_FAILED');
      setError(validation.message || 'Please review your registration details and try again.');
      return;
    }

    const crossTabToken = acquireCrossTabRegistrationLock();
    if (!crossTabToken) {
      submittingRef.current = false;
      setRegistrationState('FAILED');
      setErrorCode('REGISTRATION_FAILED');
      setError('A registration request is already in progress in another tab. Please wait a few seconds before trying again.');
      return;
    }

    setLoading(true);

    const fullName = [firstName.trim(), middleName.trim(), lastName.trim()].filter(Boolean).join(' ');
    const normalizedPhone = validation.normalizedPhoneE164 || phoneE164 || phone.trim();

    let result;
    try {
      result = await register({
        name: fullName,
        firstName: firstName.trim(),
        middleName: middleName.trim() || undefined,
        lastName: lastName.trim(),
        email: validation.normalizedEmail || email.trim().toLowerCase(),
        password,
        phone: normalizedPhone,
        company: category !== 'individual' ? company.trim() : '',
        role: 'client',
        clientType: category === 'individual' ? 'individual' : 'business',
        clientClassification: category,
        preferredChannel: contactMethod,
        timeZone,
        referralSource,
        termsAccepted: acceptedTerms,
        privacyAcknowledged: acceptedTerms,
        section7216Acknowledged: acceptedTerms,
        taxFilingType:
          category === 'scorp'
            ? 'Form 1120-S (S-Corporation)'
            : category === 'llc'
              ? 'LLC (Schedule C / Partnership)'
              : 'Form 1040 (Individual)'
      });
    } finally {
      releaseCrossTabRegistrationLock(crossTabToken);
      submittingRef.current = false;
      setLoading(false);
    }

    // CASE B — User created, but Supabase requires email verification before issuing an active session
    if (result.emailVerificationRequired || result.status === 'EMAIL_VERIFICATION_REQUIRED') {
      setPendingVerificationEmail(validation.normalizedEmail || email.trim().toLowerCase());
      setRegistrationState('EMAIL_VERIFICATION_REQUIRED');
      return;
    }

    // CASE A — Authenticated session established and Stage 01 initialized
    if (result.success && result.status === 'READY') {
      setCurrentPage('portal');
      return;
    }

    // CASE C — Registration or session/case initialization failed
    setRegistrationState('FAILED');
    setErrorCode(result.code || 'REGISTRATION_FAILED');
    setErrorCorrelationId(result.correlationId || null);
    setError(
      result.error ||
        'Registration could not be completed at this time. Please verify your information and try again.'
    );
  };

  const handleResendVerification = async () => {
    if (resendingRef.current) return;
    const targetEmail = (pendingVerificationEmail || email).trim().toLowerCase();
    if (!targetEmail) return;
    resendingRef.current = true;
    setResendingEmail(true);
    setError(null);
    setResendMessage(null);
    let res;
    try {
      res = await resendVerificationEmail(targetEmail);
    } finally {
      resendingRef.current = false;
      setResendingEmail(false);
    }
    if (res.success) {
      setResendMessage(res.message);
    } else {
      setError(res.error || 'Unable to resend verification email right now. Please try again shortly.');
    }
  };

  const handleReturnToRegistration = () => {
    setRegistrationState('IDLE');
    setPendingVerificationEmail(null);
    setError(null);
    setErrorCode(null);
    setResendMessage(null);
  };

  const handleReturnToSignIn = () => {
    setRegistrationState('IDLE');
    setPendingVerificationEmail(null);
    setError(null);
    setErrorCode(null);
    setResendMessage(null);
    setCurrentPage('client_login');
  };

  // Dedicated VERIFY YOUR EMAIL screen when email confirmation is required
  if (registrationState === 'EMAIL_VERIFICATION_REQUIRED') {
    const targetEmail = pendingVerificationEmail || email.trim().toLowerCase();
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-slate-100 space-y-8" data-testid="verify-email-screen">
        <div className="text-center space-y-3 flex flex-col items-center">
          <BrandLogo variant="emblem" size="lg" />
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#071A2E] border border-[#D4A843]/40 text-[#D4A843] text-xs font-semibold">
            <ShieldCheck className="w-3 h-3" />
            <span>ACCOUNT ACTIVATION REQUIRED</span>
          </div>
          <h1 className="font-serif text-3xl font-extrabold text-white">Verify Your Email</h1>
        </div>

        <div className="p-8 rounded-3xl bg-[#0D2745] border border-[rgba(148,163,184,0.18)] shadow-2xl space-y-6">
          <div className="p-4 rounded-2xl bg-[#071A2E] border border-[#D4A843]/30 space-y-2 text-center">
            <Mail className="w-8 h-8 text-[#D4A843] mx-auto" />
            <p className="text-sm text-white font-semibold">
              Your TaxGuard account has been created. Please verify your email address to securely activate your Client Tax Center.
            </p>
            {targetEmail && (
              <p className="text-xs text-slate-300">
                Verification link sent to <strong className="text-[#D4A843]">{targetEmail}</strong>
              </p>
            )}
          </div>

          {resendMessage && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
              <span>{resendMessage}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-3 pt-2">
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={resendingEmail}
              className="w-full py-3 rounded-xl font-bold text-xs text-[#071A2E] bg-[#D4A843] hover:bg-[#E1BB60] transition-[color,background-color,border-color,opacity,transform,box-shadow] flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${resendingEmail ? 'animate-spin' : ''}`} />
              <span>{resendingEmail ? 'Resending Verification Email...' : 'Resend Verification Email'}</span>
            </button>

            <button
              type="button"
              onClick={handleReturnToRegistration}
              className="w-full py-2.5 rounded-xl bg-[#071A2E] hover:bg-[#132E52] border border-[rgba(148,163,184,0.18)] text-slate-200 text-xs font-semibold transition-colors"
            >
              Change Email / Return to Registration
            </button>

            <button
              type="button"
              onClick={handleReturnToSignIn}
              className="w-full py-2.5 rounded-xl bg-transparent hover:bg-[#071A2E] border border-[rgba(148,163,184,0.18)]/60 text-slate-300 text-xs font-semibold transition-colors"
            >
              Return to Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  const isProcessingState =
    loading ||
    ['SUBMITTING', 'ACCOUNT_CREATED', 'ESTABLISHING_SESSION', 'INITIALIZING_CLIENT', 'INITIALIZING_CASE'].includes(
      registrationState
    );

  return (
    <div className="max-w-xl mx-auto px-4 py-12 text-slate-100 space-y-8">
      <div className="text-center space-y-3 flex flex-col items-center">
        <BrandLogo variant="emblem" size="lg" />
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#071A2E] border border-[#D4A843]/40 text-[#D4A843] text-xs font-semibold">
          <ShieldCheck className="w-3 h-3" />
          <span>STAGE 01: ONBOARD &bull; UNIFIED 18-STAGE WORKFLOW</span>
        </div>
        <h1 className="font-serif text-3xl font-extrabold text-white">Client Registration</h1>
        <p className="text-xs text-slate-300">
          Minimal intake creates your internal Client ID and automatically initiates the Identity Verification Wizard.
        </p>
      </div>

      <div className="p-8 rounded-3xl bg-[#0D2745] border border-[rgba(148,163,184,0.18)] shadow-2xl">
        {isProcessingState && (
          <div
            aria-live="polite"
            className="mb-4 p-3.5 rounded-xl bg-[#071A2E] border border-[#D4A843]/40 text-[#D4A843] text-xs flex items-center gap-2.5"
          >
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <div>
              <div className="font-bold">{REGISTRATION_STATE_LABELS[registrationState] || 'Processing...'}</div>
              <div className="text-[11px] text-slate-300">
                Please wait while TaxGuard provisions your encrypted Client Tax Center.
              </div>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-4 p-3.5 rounded-lg bg-red-900/40 border border-red-500/40 text-red-200 text-xs space-y-2"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span>{error}</span>
                {errorCode && (
                  <div className="text-[10px] font-mono text-red-300/80">
                    Status: {registrationState} &bull; Code: {errorCode}
                    {errorCorrelationId ? ` • Ref: ${errorCorrelationId}` : ''}
                  </div>
                )}
              </div>
            </div>

            {errorCode && errorCode !== 'VALIDATION_FAILED' && (
              <div className="pt-1 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleReturnToSignIn}
                  className="px-3 py-1.5 rounded-lg bg-[#D4A843] text-[#071A2E] font-bold text-[11px] hover:bg-[#E1BB60] transition-colors"
                >
                  Go to Sign In
                </button>
              </div>
            )}
          </div>
        )}

        <AuthConfigurationNotice />
        <form onSubmit={handleRegister} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-4`}>First Name *</label>
              <input id={`${fieldPrefix}-auth-4`}
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Eleanor"
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-5`}>Middle Name</label>
              <input id={`${fieldPrefix}-auth-5`}
                type="text"
                value={middleName}
                onChange={(e) => setMiddleName(e.target.value)}
                placeholder="Marie"
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-6`}>Last Name *</label>
              <input id={`${fieldPrefix}-auth-6`}
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Vance"
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-7`}>Email Address *</label>
              <input id={`${fieldPrefix}-auth-7`}
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="eleanor@example.com"
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-8`}>Mobile Telephone *</label>
              <InternationalPhoneInput
                id={`${fieldPrefix}-auth-8`}
                required
                value={phone}
                onChange={setPhone}
                onNormalizedChange={setPhoneE164}
                variant="dark"
                aria-label="Mobile Telephone"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-9`}>Client Classification</label>
              <select id={`${fieldPrefix}-auth-9`}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              >
                <option value="individual">Individual / Household (Form 1040)</option>
                <option value="sole_prop">Sole Proprietorship / 1099</option>
                <option value="llc">Limited Liability Company (LLC)</option>
                <option value="scorp">S-Corporation (1120-S)</option>
                <option value="ccorp">C-Corporation (1120)</option>
                <option value="partnership">Partnership (1065)</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-10`}>Preferred Channel</label>
              <select id={`${fieldPrefix}-auth-10`}
                value={contactMethod}
                onChange={(e) => setContactMethod(e.target.value)}
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              >
                <option value="portal">Secure Portal Message (Recommended)</option>
                <option value="email">Direct Email</option>
                <option value="phone">Direct Phone Call</option>
                <option value="sms">SMS Text Alert</option>
              </select>
            </div>
          </div>

          {category !== 'individual' && (
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-11`}>Entity / Business Legal Name *</label>
              <input id={`${fieldPrefix}-auth-11`}
                type="text"
                required
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="e.g. Vance Global Logistics LLC"
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-12`}>Time Zone</label>
              <select id={`${fieldPrefix}-auth-12`}
                value={timeZone}
                onChange={(e) => setTimeZone(e.target.value)}
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              >
                <option value="America/New_York">Eastern Time (US & Canada)</option>
                <option value="America/Chicago">Central Time (US & Canada)</option>
                <option value="America/Denver">Mountain Time (US & Canada)</option>
                <option value="America/Los_Angeles">Pacific Time (US & Canada)</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-13`}>Referral Source</label>
              <select id={`${fieldPrefix}-auth-13`}
                value={referralSource}
                onChange={(e) => setReferralSource(e.target.value)}
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              >
                <option value="Client Referral">Existing Client Referral</option>
                <option value="Google Search">Online / Search Engine</option>
                <option value="LinkedIn">Professional Colleague / LinkedIn</option>
                <option value="Community / In-Person">Columbia, SC Local Business</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-14`}>Secure Password *</label>
              <input id={`${fieldPrefix}-auth-14`}
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 8 chars, upper, lower & number"
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              />
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1" htmlFor={`${fieldPrefix}-auth-15`}>Confirm Password *</label>
              <input id={`${fieldPrefix}-auth-15`}
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                className="w-full bg-[#071A2E] border border-[rgba(148,163,184,0.18)] rounded-lg px-3 py-2 text-white focus:outline-none focus:border-[#D4A843]"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#071A2E] border border-[rgba(148,163,184,0.18)] cursor-pointer text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-0.5 rounded text-[#D4A843] focus:ring-[#D4A843]"
            />
            <span>
              I agree to the <strong>Terms of Service</strong>, <strong>Privacy Policy</strong>, and acknowledge disclosure under <strong>IRC § 7216</strong> regarding taxpayer data protection and electronic communications.
            </span>
          </label>

          <div className="pt-2">
            <button
              type="submit"
              disabled={isProcessingState || !isSupabaseConfigured()}
              className="w-full py-3 rounded-xl font-bold text-xs text-[#071A2E] bg-[#D4A843] hover:bg-[#E1BB60] transition-[color,background-color,border-color,opacity,transform,box-shadow] shadow-lg disabled:opacity-50"
            >
              {isProcessingState
                ? REGISTRATION_STATE_LABELS[registrationState] || 'Initializing Encrypted Account...'
                : 'Register & Begin Onboarding Dossier'}
            </button>
          </div>

          <div className="text-center text-xs text-slate-400 pt-2">
            Already registered?{' '}
            <button
              type="button"
              onClick={handleReturnToSignIn}
              className="text-[#D4A843] font-semibold hover:underline"
            >
              Sign In Here
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const StaffLoginPage: React.FC = () => {
  const fieldPrefix = React.useId();
  const { login, setCurrentPage, currentUser } = useApp();
  const [loginMode, setLoginMode] = useState<'signin' | 'accept_invitation' | 'mfa_recovery'>('signin');
  // Recovery re-enrolment is provider-only; the tab exists only where provider identity is configured.
  const recoveryAvailable = isStaffIdentityDevelopmentConfigured();

  // Sign in state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [targetRole, setTargetRole] = useState<'accountant' | 'admin'>('accountant');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Second factor: requested by the server after a correct password; verified server-side only.
  const [mfaCode, setMfaCode] = useState('');
  const [mfaStep, setMfaStep] = useState(false);
  const [mfaEnrollmentRequired, setMfaEnrollmentRequired] = useState(false);
  // Lets the user confirm exactly what will be submitted (autofill, keyboard layout, Caps Lock).
  const [showPassword, setShowPassword] = useState(false);
  // Real server-side local login (non-production builds without Supabase only).
  const localBuild = isLocalServerLoginBuild();
  const [localLoginAvailable, setLocalLoginAvailable] = useState(false);
  // Local diagnostics only: server request ID of the refused attempt, for log correlation.
  const [errorReference, setErrorReference] = useState<string | null>(null);
  const staffFormRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!localBuild) return;
    let active = true;
    const check = () => fetch('/api/auth/local-login-status', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(status => { if (active) setLocalLoginAvailable(status?.localLoginAvailable === true); })
      .catch(() => { if (active) setLocalLoginAvailable(false); });
    void check();
    // Re-check when the tab regains focus (for example after the local server restarted).
    window.addEventListener('focus', check);
    return () => { active = false; window.removeEventListener('focus', check); };
  }, [localBuild]);


  useEffect(() => {
    // This page loads on demand and can finish mounting just after the route guard moved a signed-in user to
    // their workspace. The address then belongs to the workspace: do not put /staff/login back.
    if (currentUser?.status === 'active') return;
    if (
      typeof window !== 'undefined' &&
      (window.location.pathname !== '/staff/login' || window.location.hash)
    ) {
      try {
        window.history.replaceState(null, '', '/staff/login');
      } catch {
        // fallback
      }
    }
  }, []);

  const handleStaffLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    // One request at a time: Enter key repeats and double clicks must not send duplicates.
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLoading(true);
    setError(null);
    setErrorReference(null);
    try {
      // A staff sign-in never self-registers a client account (the server enforces it).
      const result: any = await login(email, password, mfaStep ? mfaCode : undefined, { portal: 'staff' });
      if (result === true || (result && result.success)) {
        setMfaCode('');
        setMfaStep(false);
        setCurrentPage('staff');
      } else if (result?.mfaEnrollmentRequired) {
        setMfaEnrollmentRequired(true);
        setMfaStep(false);
        setMfaCode('');
      } else if (result?.mfaRequired) {
        setMfaStep(true);
        setMfaCode('');
        setError(mfaStep ? result.error : null);
        setErrorReference(mfaStep ? result.reference || null : null);
      } else {
        setMfaCode('');
        setError(result?.error || 'Invalid staff credentials. Please check your credentials or contact firm compliance.');
        setErrorReference(result?.reference || null);
      }
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  // A message belongs to the attempt that produced it: editing the form clears it, so an old
  // error is never mistaken for the result of an attempt that was not sent.
  const clearStaleError = () => { setError(null); setErrorReference(null); };

  // Enter on a helper button (workspace label, Show / Hide) submits the form, like Enter in a field.
  // Without this, Enter only re-activated the button and no sign-in request was sent.
  const submitOnEnter = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    staffFormRef.current?.requestSubmit();
  };


  return (
    <StaffPortalLoginLayout>
      <div className="group/card relative overflow-hidden rounded-2xl border border-[#D4A843]/28 bg-[#0B1F36]/82 p-5 sm:p-6 lg:p-7 shadow-[0_28px_72px_rgba(2,10,22,0.72)] backdrop-blur-xl transition-transform duration-200 ease-out hover:-translate-y-0.5 space-y-4">
        {/* Soft Animated Top Border Illumination (symmetric fade; pauses on hidden tab / reduced motion) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] overflow-hidden"
        >
          <div className="staff-card-border-sheen h-full w-full bg-gradient-to-r from-transparent via-[#D4A843] to-transparent" />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-8 bottom-0 h-px bg-gradient-to-r from-transparent via-[#00C2D1]/30 to-transparent"
        />

        {/* 1-3. Brand Emblem, Heading & Authorized Personnel Subheading (unboxed, zero pills) */}
        <div className="flex flex-col items-center text-center space-y-2">
          <BrandLogo variant="emblem" size="md" />
          <div className="space-y-1">
            <h1 className="font-serif text-2xl sm:text-[1.75rem] font-extrabold tracking-tight text-white">
              Staff Practice Portal
            </h1>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4A843]">
              Authorized Personnel Access
            </p>
            <p className="text-xs leading-relaxed text-[#A9B7C8] max-w-sm mx-auto">
              DESTRIA TAX SERVICES, LLC practitioner workspace and single-use staff onboarding invitations.
            </p>
          </div>
        </div>

        {/* 4. Mode Switcher — Staff Sign In / Accept Staff Invite (+ MFA Recovery when configured) */}
        <div
          role="tablist"
          aria-label="Staff authentication mode"
          className={`grid ${recoveryAvailable ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5 p-1 rounded-xl bg-[#06182B]/90 border border-white/10`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={loginMode === 'signin'}
            disabled={loginMode === 'accept_invitation'}
            onClick={() => {
              setLoginMode('signin');
              clearStaleError();
            }}
            className={`min-h-[40px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] disabled:opacity-55 ${
              loginMode === 'signin'
                ? 'bg-[#D4A843] text-[#06182B] font-bold shadow-sm'
                : 'text-[#A9B7C8] hover:text-white hover:bg-white/5'
            }`}
          >
            Staff Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={loginMode === 'accept_invitation'}
            disabled={loading || mfaEnrollmentRequired}
            onClick={() => {
              setLoginMode('accept_invitation');
              clearStaleError();
            }}
            className={`min-h-[40px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] disabled:opacity-55 ${
              loginMode === 'accept_invitation'
                ? 'bg-[#D4A843] text-[#06182B] font-bold shadow-sm'
                : 'text-[#A9B7C8] hover:text-white hover:bg-white/5'
            }`}
          >
            Accept Staff Invite
          </button>
          {recoveryAvailable && (
            <button
              type="button"
              role="tab"
              aria-selected={loginMode === 'mfa_recovery'}
              disabled={loading || mfaEnrollmentRequired}
              onClick={() => {
                setLoginMode('mfa_recovery');
                clearStaleError();
              }}
              className={`min-h-[40px] px-2 py-2 rounded-lg text-xs font-semibold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 whitespace-nowrap truncate focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] disabled:opacity-55 ${
                loginMode === 'mfa_recovery'
                  ? 'bg-[#D4A843] text-[#06182B] font-bold shadow-sm'
                  : 'text-[#A9B7C8] hover:text-white hover:bg-white/5'
              }`}
            >
              Complete MFA Recovery
            </button>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-950/55 border border-rose-400/35 text-rose-100 text-xs flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="leading-relaxed">
              {error}
              {errorReference && (
                <span
                  data-testid="login-error-reference"
                  className="block mt-1 text-[10px] text-rose-200/80 font-mono tabular-nums"
                >
                  Reference: {errorReference}
                </span>
              )}
            </span>
          </div>
        )}

        {loginMode === 'signin' ? (
          <>
            {localLoginAvailable ? (
              <div
                role="note"
                data-testid="local-server-login-notice"
                className="p-3 rounded-xl bg-[#06182B]/85 border border-[#D4A843]/35 text-[#E2EAF4] text-[11px] leading-relaxed"
              >
                Local development sign-in: credentials and authenticator codes are verified by this TaxGuard server. Not a production identity provider.
              </div>
            ) : localBuild ? (
              <div
                role="status"
                data-testid="local-server-unreachable-notice"
                className="p-3 rounded-xl bg-amber-950/60 border border-amber-400/35 text-amber-100 text-[11px] leading-relaxed"
              >
                The local TaxGuard sign-in server is not responding. Start or restart it; this page checks again when you sign in.
              </div>
            ) : (
              <AuthConfigurationNotice />
            )}

            {/* 5. Staff Accountant / Compliance Admin presentation selection */}
            <div className="space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#06182B]/90 border border-white/10">
                <button
                  type="button"
                  aria-pressed={targetRole === 'accountant'}
                  onKeyDown={submitOnEnter}
                  onClick={() => {
                    setTargetRole('accountant');
                    clearStaleError();
                  }}
                  className={`min-h-[38px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] ${
                    targetRole === 'accountant'
                      ? 'bg-[#123156] text-white border border-[#00C2D1]/45 shadow-sm'
                      : 'text-[#A9B7C8] border border-transparent hover:text-white hover:bg-white/5'
                  }`}
                >
                  Staff Accountant
                </button>
                <button
                  type="button"
                  aria-pressed={targetRole === 'admin'}
                  onKeyDown={submitOnEnter}
                  onClick={() => {
                    setTargetRole('admin');
                    clearStaleError();
                  }}
                  className={`min-h-[38px] px-2.5 py-2 rounded-lg text-xs font-semibold transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843] ${
                    targetRole === 'admin'
                      ? 'bg-[#123156] text-white border border-[#D4A843]/50 shadow-sm'
                      : 'text-[#A9B7C8] border border-transparent hover:text-white hover:bg-white/5'
                  }`}
                >
                  Compliance Admin
                </button>
              </div>
              <p className="text-[11px] text-[#A9B7C8]">
                This choice only changes the button label. Your access is set by your account on the server.
              </p>
            </div>

            {mfaEnrollmentRequired && (
              <TotpEnrollmentPanel
                onComplete={() => {
                  setMfaEnrollmentRequired(false);
                  setMfaStep(true);
                  setError('Authenticator verified. Sign in to enter your workspace.');
                }}
                onCancel={() => {
                  void signOutProvider();
                  setMfaEnrollmentRequired(false);
                  setPassword('');
                }}
              />
            )}

            <form ref={staffFormRef} onSubmit={handleStaffLogin} className="space-y-4 text-xs">
              <fieldset disabled={mfaEnrollmentRequired} className="space-y-4">
                {/* 6. Staff Work Email */}
                <div>
                  <label
                    className="block text-xs font-semibold text-white mb-1.5"
                    htmlFor={`${fieldPrefix}-auth-16`}
                  >
                    Staff Work Email
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A9B7C8]"
                      aria-hidden="true"
                    />
                    <input
                      id={`${fieldPrefix}-auth-16`}
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="practitioner@destriataxservices.com"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearStaleError();
                        setMfaStep(false);
                        setMfaCode('');
                      }}
                      className="w-full min-h-[44px] bg-[#06182B]/90 border border-white/15 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-[#7F94AD] transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 focus:outline-none focus:border-[#D4A843] focus:ring-2 focus:ring-[#D4A843]/25"
                    />
                  </div>
                </div>

                {/* 7-8. Staff Security Token / Password + Show / Hide control */}
                <div>
                  <label
                    className="block text-xs font-semibold text-white mb-1.5"
                    htmlFor={`${fieldPrefix}-auth-17`}
                  >
                    Staff Security Token / Password
                  </label>
                  <div className="flex items-stretch gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Key
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A9B7C8]"
                        aria-hidden="true"
                      />
                      <input
                        id={`${fieldPrefix}-auth-17`}
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        placeholder="••••••••••••"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          clearStaleError();
                        }}
                        className="w-full min-h-[44px] bg-[#06182B]/90 border border-white/15 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white placeholder:text-[#7F94AD] transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 focus:outline-none focus:border-[#D4A843] focus:ring-2 focus:ring-[#D4A843]/25"
                      />
                    </div>
                    <button
                      type="button"
                      onKeyDown={submitOnEnter}
                      onClick={() => setShowPassword(v => !v)}
                      aria-pressed={showPassword}
                      aria-controls={`${fieldPrefix}-auth-17`}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="min-h-[44px] min-w-[76px] px-3 rounded-xl bg-[#06182B]/90 border border-white/15 hover:border-[#00C2D1]/50 text-[#E2EAF4] hover:text-white text-xs font-semibold transition-colors duration-150 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D4A843]"
                    >
                      {showPassword ? (
                        <EyeOff className="w-3.5 h-3.5 text-[#00C2D1]" aria-hidden="true" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-[#A9B7C8]" aria-hidden="true" />
                      )}
                      <span>{showPassword ? 'Hide' : 'Show'}</span>
                    </button>
                  </div>
                </div>

                {mfaStep && (
                  <div>
                    <label
                      className="block text-xs font-semibold text-white mb-1.5"
                      htmlFor={`${fieldPrefix}-auth-mfa`}
                    >
                      Authenticator Code
                    </label>
                    <div className="relative">
                      <Fingerprint
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#00C2D1]"
                        aria-hidden="true"
                      />
                      <input
                        id={`${fieldPrefix}-auth-mfa`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        required
                        placeholder="6-digit code"
                        value={mfaCode}
                        onChange={(e) => {
                          setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                          clearStaleError();
                        }}
                        className="w-full min-h-[44px] bg-[#06182B]/90 border border-[#00C2D1]/40 rounded-xl pl-10 pr-3.5 py-2.5 text-sm text-white font-mono tabular-nums tracking-[0.22em] transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 focus:outline-none focus:border-[#D4A843] focus:ring-2 focus:ring-[#D4A843]/25"
                      />
                    </div>
                    <p className="mt-1.5 text-[11px] text-[#A9B7C8]">
                      Multi-factor authentication is required for this account.
                    </p>
                  </div>
                )}

                {/* 9. Enter Staff Workspace Primary Gold CTA */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={loading || mfaEnrollmentRequired || (!isSupabaseConfigured() && !localBuild)}
                    aria-busy={loading}
                    className="w-full min-h-[46px] py-3 px-5 rounded-xl font-bold text-xs sm:text-[13px] tracking-wide text-[#06182B] bg-gradient-to-r from-[#D4A843] via-[#E5C562] to-[#C89F2B] hover:brightness-105 active:scale-[0.99] transition-[color,background-color,border-color,opacity,transform,box-shadow] duration-150 shadow-[0_12px_28px_rgba(212,175,55,0.24)] flex items-center justify-center gap-2 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B1F36] focus-visible:ring-[#D4A843] disabled:opacity-55 disabled:cursor-not-allowed disabled:hover:brightness-100"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <UserCheck className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>
                      {loading
                        ? 'Validating Token...'
                        : `Enter ${targetRole === 'admin' ? 'Admin Control' : 'Staff Workspace'}`}
                    </span>
                  </button>
                </div>
              </fieldset>
            </form>

            {/* 10. Existing Security & Administrative Invitation Information */}
            <div className="pt-4 border-t border-white/10 text-center space-y-1.5">
              <p className="text-xs font-medium text-[#CBD6E4]">
                Authorized practitioners and compliance reviewers only.
              </p>
              <p className="text-[11px] leading-relaxed text-[#A9B7C8]">
                Lost your security token or password? Contact firm IT or request an administrator invite re-issue.
              </p>
            </div>
          </>
        ) : loginMode === 'mfa_recovery' ? (
          <StaffMfaRecoveryEnrollmentFlow
            onCancel={() => {
              setLoginMode('signin');
              clearStaleError();
            }}
          />
        ) : (
          <StaffInvitationFlow
            onCancel={() => {
              setLoginMode('signin');
              clearStaleError();
            }}
          />
        )}
      </div>
    </StaffPortalLoginLayout>
  );
};
