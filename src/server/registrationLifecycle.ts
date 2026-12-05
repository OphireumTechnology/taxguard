/**
 * TaxGuard AI — Durable Registration Lifecycle State Machine & Structured Diagnostics
 * (Master Recovery 16.0 — Phases 02, 11, 13, 19)
 *
 * Security & Privacy Invariants:
 * - Zero plaintext PII (email, phone, name, SSN/TIN, address) in logs or diagnostics.
 * - Zero secrets, passwords, bearer tokens, JWTs, service-role keys, or raw SQL strings.
 * - Public error responses are strictly sanitized and anti-enumeration compliant.
 * - Admin diagnostics endpoint requires authenticated operational administrator session.
 */

import { createHash, randomBytes } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthenticatedRequest } from './auth';
import { requireOperationalAdministrator } from './operationalDiagnostics';
import { AuthorityError } from './taxguard/authority.repository';

export type RegistrationLifecycleState =
  | 'RECEIVED'
  | 'VALIDATED'
  | 'AUTH_PENDING'
  | 'EMAIL_VERIFICATION_PENDING'
  | 'IDENTITY_PROVISIONING_PENDING'
  | 'IDENTITY_PROVISIONED'
  | 'ONBOARDING_CREATED'
  | 'COMPLETED'
  | 'RECOVERY_REQUIRED'
  | 'FAILED_RETRYABLE'
  | 'FAILED_TERMINAL';

export type RegistrationDiagnosticStage =
  | 'VALIDATION'
  | 'SUPABASE_AUTH'
  | 'EMAIL_VERIFICATION'
  | 'SESSION_BRIDGE'
  | 'IDENTITY_PROVISIONING'
  | 'ONBOARDING_CREATION'
  | 'SESSION_CREATION'
  | 'RECOVERY';

export type RegistrationTransactionOutcome =
  | 'NOT_STARTED'
  | 'COMMITTED'
  | 'ROLLED_BACK'
  | 'FAILED';

export type RegistrationProvisioningOutcome =
  | 'PENDING'
  | 'PROVISIONED'
  | 'RESUMED'
  | 'CONFLICT'
  | 'FAILED'
  | 'NOT_APPLICABLE';

export type RegistrationEmailOutcome =
  | 'PENDING'
  | 'SENT'
  | 'VERIFICATION_REQUIRED'
  | 'DISPATCH_UNAVAILABLE'
  | 'NOT_APPLICABLE';

export interface RegistrationStateTransition {
  from: RegistrationLifecycleState | null;
  to: RegistrationLifecycleState;
  stage: RegistrationDiagnosticStage;
  at: string;
}

export interface RegistrationDiagnosticRecord {
  correlationId: string;
  tenantScope: string;
  idempotencyKeyHash: string | null;
  emailHash: string | null;
  uidHash: string | null;
  state: RegistrationLifecycleState;
  stage: RegistrationDiagnosticStage;
  providerErrorCode: string | null;
  sqlState: string | null;
  failedDbOperation: string | null;
  transactionOutcome: RegistrationTransactionOutcome;
  retryEligible: boolean;
  provisioningOutcome: RegistrationProvisioningOutcome;
  emailDispatchOutcome: RegistrationEmailOutcome;
  httpStatus: number | null;
  publicErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
  history: RegistrationStateTransition[];
}

export interface InternalFailureContext {
  sqlState?: string | null;
  failedDbOperation?: string | null;
  providerErrorCode?: string | null;
  transactionOutcome?: RegistrationTransactionOutcome;
}

export const INTERNAL_FAILURE_CONTEXT = Symbol('taxguard.internalFailureContext');

export function attachInternalFailureContext<T extends Error>(
  error: T,
  context: InternalFailureContext
): T {
  Object.defineProperty(error, INTERNAL_FAILURE_CONTEXT, {
    value: Object.freeze({
      sqlState: sanitizeSqlState(context.sqlState),
      failedDbOperation: sanitizeOperationLabel(context.failedDbOperation),
      providerErrorCode: sanitizeCodeToken(context.providerErrorCode),
      transactionOutcome: context.transactionOutcome ?? 'FAILED',
    }),
    enumerable: false,
    configurable: true,
  });
  return error;
}

export function extractInternalFailureContext(error: unknown): InternalFailureContext {
  if (!error || typeof error !== 'object') {
    return {};
  }
  const attached = (error as Record<PropertyKey, unknown>)[INTERNAL_FAILURE_CONTEXT] as
    | InternalFailureContext
    | undefined;
  if (attached) {
    return attached;
  }
  const pgCode = typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : null;
  return {
    sqlState: sanitizeSqlState(pgCode),
    providerErrorCode: sanitizeCodeToken(pgCode),
    failedDbOperation: null,
    transactionOutcome: 'FAILED',
  };
}

export const ALLOWED_REGISTRATION_TRANSITIONS: Readonly<
  Record<RegistrationLifecycleState, ReadonlyArray<RegistrationLifecycleState>>
> = Object.freeze({
  RECEIVED: ['VALIDATED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL'],
  VALIDATED: ['AUTH_PENDING', 'IDENTITY_PROVISIONING_PENDING', 'FAILED_RETRYABLE', 'FAILED_TERMINAL'],
  AUTH_PENDING: [
    'EMAIL_VERIFICATION_PENDING',
    'IDENTITY_PROVISIONING_PENDING',
    'RECOVERY_REQUIRED',
    'FAILED_RETRYABLE',
    'FAILED_TERMINAL',
  ],
  EMAIL_VERIFICATION_PENDING: [
    'IDENTITY_PROVISIONING_PENDING',
    'RECOVERY_REQUIRED',
    'FAILED_RETRYABLE',
    'FAILED_TERMINAL',
  ],
  IDENTITY_PROVISIONING_PENDING: [
    'IDENTITY_PROVISIONED',
    'ONBOARDING_CREATED',
    'COMPLETED',
    'RECOVERY_REQUIRED',
    'FAILED_RETRYABLE',
    'FAILED_TERMINAL',
  ],
  IDENTITY_PROVISIONED: [
    'ONBOARDING_CREATED',
    'COMPLETED',
    'RECOVERY_REQUIRED',
    'FAILED_RETRYABLE',
    'FAILED_TERMINAL',
  ],
  ONBOARDING_CREATED: ['COMPLETED', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL'],
  COMPLETED: [],
  RECOVERY_REQUIRED: [
    'IDENTITY_PROVISIONING_PENDING',
    'IDENTITY_PROVISIONED',
    'ONBOARDING_CREATED',
    'COMPLETED',
    'FAILED_RETRYABLE',
    'FAILED_TERMINAL',
  ],
  FAILED_RETRYABLE: [
    'VALIDATED',
    'AUTH_PENDING',
    'EMAIL_VERIFICATION_PENDING',
    'IDENTITY_PROVISIONING_PENDING',
    'RECOVERY_REQUIRED',
    'FAILED_TERMINAL',
  ],
  FAILED_TERMINAL: [],
});

export function canTransitionRegistrationState(
  from: RegistrationLifecycleState,
  to: RegistrationLifecycleState
): boolean {
  if (from === to) return true;
  return ALLOWED_REGISTRATION_TRANSITIONS[from].includes(to);
}

const CORRELATION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const SQLSTATE_RE = /^[0-9A-Z]{5}$/;
const SAFE_CODE_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const SAFE_OP_RE = /^[a-z0-9_:. -]{1,80}$/i;

export function normalizeCorrelationId(raw?: unknown): string {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (CORRELATION_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return `reg_${randomBytes(12).toString('hex')}`;
}

export function hashSensitiveIdentifier(value?: string | null): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  return `sha256:${createHash('sha256').update(normalized).digest('hex').slice(0, 16)}`;
}

export function sanitizeSqlState(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  return SQLSTATE_RE.test(upper) ? upper : null;
}

export function sanitizeCodeToken(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return SAFE_CODE_RE.test(trimmed) ? trimmed : null;
}

export function sanitizeOperationLabel(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return SAFE_OP_RE.test(trimmed) ? trimmed : null;
}

export function createRegistrationAttempt(params: {
  correlationId?: string;
  tenantScope?: string;
  idempotencyKey?: string | null;
  email?: string | null;
  uid?: string | null;
  stage?: RegistrationDiagnosticStage;
}): RegistrationDiagnosticRecord {
  const now = new Date().toISOString();
  const stage = params.stage ?? 'VALIDATION';
  return {
    correlationId: normalizeCorrelationId(params.correlationId),
    tenantScope: sanitizeCodeToken(params.tenantScope) ?? 'default',
    idempotencyKeyHash: hashSensitiveIdentifier(params.idempotencyKey),
    emailHash: hashSensitiveIdentifier(params.email),
    uidHash: hashSensitiveIdentifier(params.uid),
    state: 'RECEIVED',
    stage,
    providerErrorCode: null,
    sqlState: null,
    failedDbOperation: null,
    transactionOutcome: 'NOT_STARTED',
    retryEligible: false,
    provisioningOutcome: 'PENDING',
    emailDispatchOutcome: 'NOT_APPLICABLE',
    httpStatus: null,
    publicErrorCode: null,
    createdAt: now,
    updatedAt: now,
    history: [{ from: null, to: 'RECEIVED', stage, at: now }],
  };
}

export function transitionRegistrationState(
  record: RegistrationDiagnosticRecord,
  nextState: RegistrationLifecycleState,
  patch: Partial<
    Pick<
      RegistrationDiagnosticRecord,
      | 'stage'
      | 'providerErrorCode'
      | 'sqlState'
      | 'failedDbOperation'
      | 'transactionOutcome'
      | 'retryEligible'
      | 'provisioningOutcome'
      | 'emailDispatchOutcome'
      | 'httpStatus'
      | 'publicErrorCode'
      | 'emailHash'
      | 'uidHash'
    >
  > = {}
): RegistrationDiagnosticRecord {
  if (!canTransitionRegistrationState(record.state, nextState)) {
    throw new Error(`INVALID_REGISTRATION_STATE_TRANSITION:${record.state}->${nextState}`);
  }
  const now = new Date().toISOString();
  const nextStage = patch.stage ?? record.stage;
  const shouldAppendHistory = record.state !== nextState || record.stage !== nextStage;
  const updated: RegistrationDiagnosticRecord = {
    ...record,
    state: nextState,
    stage: nextStage,
    providerErrorCode:
      patch.providerErrorCode !== undefined
        ? sanitizeCodeToken(patch.providerErrorCode)
        : record.providerErrorCode,
    sqlState: patch.sqlState !== undefined ? sanitizeSqlState(patch.sqlState) : record.sqlState,
    failedDbOperation:
      patch.failedDbOperation !== undefined
        ? sanitizeOperationLabel(patch.failedDbOperation)
        : record.failedDbOperation,
    transactionOutcome: patch.transactionOutcome ?? record.transactionOutcome,
    retryEligible: patch.retryEligible ?? record.retryEligible,
    provisioningOutcome: patch.provisioningOutcome ?? record.provisioningOutcome,
    emailDispatchOutcome: patch.emailDispatchOutcome ?? record.emailDispatchOutcome,
    httpStatus: patch.httpStatus !== undefined ? patch.httpStatus : record.httpStatus,
    publicErrorCode:
      patch.publicErrorCode !== undefined
        ? sanitizeCodeToken(patch.publicErrorCode)
        : record.publicErrorCode,
    emailHash: patch.emailHash !== undefined ? patch.emailHash : record.emailHash,
    uidHash: patch.uidHash !== undefined ? patch.uidHash : record.uidHash,
    updatedAt: now,
    history: shouldAppendHistory
      ? [...record.history.slice(-19), { from: record.state, to: nextState, stage: nextStage, at: now }]
      : record.history,
  };
  return updated;
}

export interface ClassifiedRegistrationFailure {
  httpStatus: number;
  publicCode: string;
  publicMessage: string;
  nextState: 'RECOVERY_REQUIRED' | 'FAILED_RETRYABLE' | 'FAILED_TERMINAL';
  retryEligible: boolean;
  provisioningOutcome: RegistrationProvisioningOutcome;
  sqlState: string | null;
  providerErrorCode: string | null;
  failedDbOperation: string | null;
  transactionOutcome: RegistrationTransactionOutcome;
}

/**
 * Classifies an internal registration/provisioning failure into:
 * 1. Exact sanitized internal diagnostics (SQLSTATE, failed operation, retryability, state)
 * 2. Safe, anti-enumeration public HTTP response (never discloses account existence, SQL, or secrets).
 */
export function classifyRegistrationFailure(
  error: unknown,
  stage: RegistrationDiagnosticStage
): ClassifiedRegistrationFailure {
  const internal = extractInternalFailureContext(error);
  const authorityCode = error instanceof AuthorityError ? error.code : null;
  const authorityStatus = error instanceof AuthorityError ? error.status : null;
  const sqlState = internal.sqlState ?? null;
  const providerErrorCode = internal.providerErrorCode ?? authorityCode ?? 'REGISTRATION_UNAVAILABLE';
  const failedDbOperation = internal.failedDbOperation ?? null;
  const transactionOutcome = internal.transactionOutcome ?? 'ROLLED_BACK';

  // Schema / permission defects (SQLSTATE 42501 permission denied, 42P01 missing table, 42883 missing RPC)
  if (sqlState === '42501' || sqlState === '42P01' || sqlState === '42883') {
    return {
      httpStatus: 503,
      publicCode: authorityCode || 'IDENTITY_STORE_UNAVAILABLE',
      publicMessage:
        'Registration services are temporarily unavailable while account provisioning is being verified. Please try again shortly or contact Destria Tax Services support.',
      nextState: 'FAILED_RETRYABLE',
      retryEligible: true,
      provisioningOutcome: 'FAILED',
      sqlState,
      providerErrorCode,
      failedDbOperation,
      transactionOutcome: 'ROLLED_BACK',
    };
  }

  // Unique constraint race (23505) — safe idempotent retry
  if (sqlState === '23505') {
    return {
      httpStatus: 503,
      publicCode: 'PROVISIONING_RETRY_REQUIRED',
      publicMessage:
        'Your account registration is being finalized. Please retry in a moment or sign in if you have already verified your email.',
      nextState: 'FAILED_RETRYABLE',
      retryEligible: true,
      provisioningOutcome: 'CONFLICT',
      sqlState,
      providerErrorCode,
      failedDbOperation,
      transactionOutcome: 'ROLLED_BACK',
    };
  }

  // Partial/conflicting identity records requiring safe recovery or admin reconciliation
  if (
    authorityCode === 'CLIENT_IDENTITY_CONFLICT' ||
    authorityCode === 'CLIENT_MAPPING_DENIED' ||
    authorityCode === 'IDENTITY_DENIED'
  ) {
    return {
      httpStatus: authorityStatus ?? 403,
      publicCode: authorityCode,
      publicMessage:
        'Unable to complete account setup automatically. Please sign in, reset your password, or contact Destria Tax Services support with your reference ID.',
      nextState: 'RECOVERY_REQUIRED',
      retryEligible: false,
      provisioningOutcome: 'CONFLICT',
      sqlState,
      providerErrorCode,
      failedDbOperation,
      transactionOutcome: 'ROLLED_BACK',
    };
  }

  // Existing staff invitation / staff portal restriction — do not enumerate account details
  if (
    authorityCode === 'CLIENT_INVITATION_EXISTS' ||
    authorityCode === 'STAFF_MEMBERSHIP_REQUIRED' ||
    authorityCode === 'STAFF_MFA_REQUIRED' ||
    authorityCode === 'STAFF_MFA_ENROLLMENT_REQUIRED' ||
    authorityCode === 'STAFF_MFA_REENROLLMENT_REQUIRED' ||
    authorityCode === 'STAFF_FRESH_SIGN_IN_REQUIRED' ||
    authorityCode === 'CLIENT_MFA_REQUIRED'
  ) {
    return {
      httpStatus: authorityStatus ?? 403,
      publicCode: authorityCode,
      publicMessage: 'Unable to establish this portal session. Please verify your portal selection and authentication requirements.',
      nextState: 'FAILED_TERMINAL',
      retryEligible: false,
      provisioningOutcome: 'NOT_APPLICABLE',
      sqlState,
      providerErrorCode,
      failedDbOperation,
      transactionOutcome: 'ROLLED_BACK',
    };
  }

  // Invalid input
  if (authorityCode === 'CLIENT_IDENTITY_INPUT_INVALID' || authorityCode === 'SESSION_INPUT_INVALID') {
    return {
      httpStatus: 400,
      publicCode: authorityCode,
      publicMessage: 'Please verify your registration information and try again.',
      nextState: 'FAILED_TERMINAL',
      retryEligible: false,
      provisioningOutcome: 'FAILED',
      sqlState,
      providerErrorCode,
      failedDbOperation,
      transactionOutcome: 'ROLLED_BACK',
    };
  }

  // Retryable backend / store / provider outages
  const retryableCodes = new Set([
    'IDENTITY_STORE_UNAVAILABLE',
    'MEMBERSHIP_STORE_UNAVAILABLE',
    'CLIENT_STORE_UNAVAILABLE',
    'SESSION_STORE_UNAVAILABLE',
    'STAFF_ASSIGNMENT_STORE_UNAVAILABLE',
    'AUTH_UNAVAILABLE',
  ]);
  const isRetryable =
    (authorityCode !== null && retryableCodes.has(authorityCode)) ||
    (authorityStatus !== null && authorityStatus >= 500) ||
    stage === 'SESSION_BRIDGE' ||
    stage === 'IDENTITY_PROVISIONING' ||
    stage === 'SESSION_CREATION';

  return {
    httpStatus: authorityStatus ?? 503,
    publicCode: authorityCode || 'AUTH_UNAVAILABLE',
    publicMessage:
      'Live identity could not be established. Please try again in a moment or contact support with your reference ID.',
    nextState: isRetryable ? 'FAILED_RETRYABLE' : 'FAILED_TERMINAL',
    retryEligible: isRetryable,
    provisioningOutcome: 'FAILED',
    sqlState,
    providerErrorCode,
    failedDbOperation,
    transactionOutcome,
  };
}

const MAX_RECENT_DIAGNOSTICS = 250;
const recentDiagnostics: RegistrationDiagnosticRecord[] = [];
const diagnosticsByCorrelationId = new Map<string, RegistrationDiagnosticRecord>();

/**
 * Records a sanitized registration diagnostic event into the bounded in-memory observability buffer
 * and optionally persists it durably into public.taxguard_registration_attempts when configured.
 */
export function recordRegistrationDiagnostic(
  record: RegistrationDiagnosticRecord,
  options?: { client?: SupabaseClient | null; emitStructuredLog?: boolean }
): RegistrationDiagnosticRecord {
  const existingIdx = recentDiagnostics.findIndex(
    (entry) => entry.correlationId === record.correlationId
  );
  if (existingIdx >= 0) {
    recentDiagnostics.splice(existingIdx, 1);
  }
  recentDiagnostics.unshift(record);
  diagnosticsByCorrelationId.set(record.correlationId, record);

  while (recentDiagnostics.length > MAX_RECENT_DIAGNOSTICS) {
    const evicted = recentDiagnostics.pop();
    if (evicted) diagnosticsByCorrelationId.delete(evicted.correlationId);
  }

  if (options?.emitStructuredLog !== false && process.env.NODE_ENV !== 'test') {
    console.info('[TaxGuard Registration Lifecycle]', {
      correlationId: record.correlationId,
      state: record.state,
      stage: record.stage,
      providerErrorCode: record.providerErrorCode,
      sqlState: record.sqlState,
      failedDbOperation: record.failedDbOperation,
      transactionOutcome: record.transactionOutcome,
      retryEligible: record.retryEligible,
      provisioningOutcome: record.provisioningOutcome,
      emailDispatchOutcome: record.emailDispatchOutcome,
      httpStatus: record.httpStatus,
      publicErrorCode: record.publicErrorCode,
      updatedAt: record.updatedAt,
    });
  }

  if (options?.client) {
    void persistRegistrationDiagnostic(options.client, record).catch(() => undefined);
  }

  return record;
}

export async function persistRegistrationDiagnostic(
  client: SupabaseClient,
  record: RegistrationDiagnosticRecord
): Promise<boolean> {
  try {
    const { error } = await client.from('taxguard_registration_attempts').upsert(
      {
        correlation_id: record.correlationId,
        tenant_id: record.tenantScope,
        idempotency_key_hash: record.idempotencyKeyHash,
        email_hash: record.emailHash,
        uid_hash: record.uidHash,
        state: record.state,
        stage: record.stage,
        provider_error_code: record.providerErrorCode,
        sql_state: record.sqlState,
        failed_db_operation: record.failedDbOperation,
        transaction_outcome: record.transactionOutcome,
        retry_eligible: record.retryEligible,
        provisioning_outcome: record.provisioningOutcome,
        email_dispatch_outcome: record.emailDispatchOutcome,
        http_status: record.httpStatus,
        public_error_code: record.publicErrorCode,
        transition_history: record.history,
        updated_at: record.updatedAt,
      },
      { onConflict: 'correlation_id' }
    );
    return !error;
  } catch {
    return false;
  }
}

export function getRegistrationDiagnostic(
  correlationId: string
): RegistrationDiagnosticRecord | null {
  return diagnosticsByCorrelationId.get(correlationId) ?? null;
}

export function listRegistrationDiagnostics(filter?: {
  state?: RegistrationLifecycleState;
  correlationId?: string;
  limit?: number;
}): {
  totalTracked: number;
  summaryByState: Record<string, number>;
  summaryBySqlState: Record<string, number>;
  records: RegistrationDiagnosticRecord[];
} {
  const summaryByState: Record<string, number> = {};
  const summaryBySqlState: Record<string, number> = {};
  for (const item of recentDiagnostics) {
    summaryByState[item.state] = (summaryByState[item.state] || 0) + 1;
    if (item.sqlState) {
      summaryBySqlState[item.sqlState] = (summaryBySqlState[item.sqlState] || 0) + 1;
    }
  }

  let filtered = recentDiagnostics;
  if (filter?.correlationId) {
    filtered = filtered.filter((r) => r.correlationId === filter.correlationId);
  }
  if (filter?.state) {
    filtered = filtered.filter((r) => r.state === filter.state);
  }
  const limit = Math.max(1, Math.min(filter?.limit ?? 50, 100));
  return {
    totalTracked: recentDiagnostics.length,
    summaryByState,
    summaryBySqlState,
    records: filtered.slice(0, limit),
  };
}

/** Test hook: clears in-memory diagnostic ring buffer between isolated unit tests. */
export function resetRegistrationDiagnosticsForTest(): void {
  recentDiagnostics.length = 0;
  diagnosticsByCorrelationId.clear();
}

/**
 * Administrator-only registration diagnostics router.
 * Strictly guarded by authenticateToken + requireOperationalAdministrator.
 * Never returns PII, emails, phone numbers, tokens, passwords, or raw SQL errors.
 */
export function createRegistrationDiagnosticsRouter(deps: {
  authenticate: RequestHandler;
}): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get(
    '/diagnostics',
    deps.authenticate,
    requireOperationalAdministrator,
    (req: AuthenticatedRequest, res: Response) => {
      const correlationId =
        typeof req.query.correlationId === 'string' && CORRELATION_ID_RE.test(req.query.correlationId.trim())
          ? req.query.correlationId.trim()
          : undefined;
      const rawState = typeof req.query.state === 'string' ? req.query.state.trim().toUpperCase() : '';
      const state =
        rawState && rawState in ALLOWED_REGISTRATION_TRANSITIONS
          ? (rawState as RegistrationLifecycleState)
          : undefined;
      const limit = Number(req.query.limit || 50);

      const snapshot = listRegistrationDiagnostics({
        correlationId,
        state,
        limit: Number.isFinite(limit) ? limit : 50,
      });

      return res.status(200).json({
        ...snapshot,
        generatedAt: new Date().toISOString(),
      });
    }
  );

  return router;
}
