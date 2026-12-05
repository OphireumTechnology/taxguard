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

import { createHmac, randomBytes } from 'node:crypto';
import { Router, type RequestHandler, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthenticatedRequest } from './auth';
import { requireOperationalAdministrator } from './operationalDiagnostics';
import { securityEventSink } from './taxguard/audit/securityEventSink';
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

const EPHEMERAL_DIAGNOSTICS_HMAC_KEY = randomBytes(32);

function resolveDiagnosticHmacKey(): Buffer | string {
  const configured =
    process.env.TAXGUARD_DIAGNOSTICS_HASH_KEY?.trim() ||
    process.env.TAXGUARD_SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  return EPHEMERAL_DIAGNOSTICS_HMAC_KEY;
}

export type DiagnosticIdentifierDomain = 'email' | 'uid' | 'idempotency' | 'generic';

/**
 * Domain-separated keyed HMAC-SHA256 hashing prevents offline rainbow-table /
 * dictionary enumeration of emails or UIDs while preserving intra-deployment correlation.
 */
export function hashSensitiveIdentifier(
  value?: string | null,
  domain: DiagnosticIdentifierDomain = 'generic'
): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return null;
  const digest = createHmac('sha256', resolveDiagnosticHmacKey())
    .update(`${domain}:${normalized}`)
    .digest('hex')
    .slice(0, 16);
  return `hmac-sha256:${digest}`;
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
    idempotencyKeyHash: hashSensitiveIdentifier(params.idempotencyKey, 'idempotency'),
    emailHash: hashSensitiveIdentifier(params.email, 'email'),
    uidHash: hashSensitiveIdentifier(params.uid, 'uid'),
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

export type RegistrationFailureCategory =
  | 'VALIDATION_FAILED'
  | 'AUTH_PROVIDER_UNAVAILABLE'
  | 'AUTH_CONFIGURATION_INVALID'
  | 'AUTH_RATE_LIMITED'
  | 'EMAIL_DELIVERY_UNAVAILABLE'
  | 'EMAIL_CONFIRMATION_PENDING'
  | 'IDENTITY_STORE_UNAVAILABLE'
  | 'IDENTITY_PROVISIONING_FAILED'
  | 'TENANT_CONFIGURATION_INVALID'
  | 'CLIENT_PROVISIONING_FAILED'
  | 'SESSION_ESTABLISHMENT_FAILED'
  | 'DATABASE_SCHEMA_INCOMPLETE'
  | 'REGISTRATION_TEMPORARILY_UNAVAILABLE'
  | 'UNEXPECTED_REGISTRATION_ERROR';

export interface ClassifiedRegistrationFailure {
  category: RegistrationFailureCategory;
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
 * Maps internal error signals (authority code, provider error code, SQLSTATE, stage)
 * into one of the 14 canonical internal RegistrationFailureCategory values.
 */
export function classifyRegistrationFailureCategory(input: {
  authorityCode?: string | null;
  providerErrorCode?: string | null;
  sqlState?: string | null;
  stage?: RegistrationDiagnosticStage;
  httpStatus?: number | null;
}): RegistrationFailureCategory {
  const code = String(input.authorityCode || input.providerErrorCode || '').toUpperCase();
  const sql = String(input.sqlState || '').toUpperCase();

  if (sql === '42883' || sql === '42P01' || code === 'DATABASE_SCHEMA_INCOMPLETE' || code === 'PGRST202' || code === 'PGRST205') {
    return 'DATABASE_SCHEMA_INCOMPLETE';
  }
  if (sql === '42501' || code === 'IDENTITY_STORE_UNAVAILABLE' || code === 'MEMBERSHIP_STORE_UNAVAILABLE' || code === 'CLIENT_IDENTITY_STORE_UNAVAILABLE') {
    return 'IDENTITY_STORE_UNAVAILABLE';
  }
  if (code.includes('PRODUCTION_TENANT_REQUIRED') || code.includes('TENANT_INVALID') || code === 'TENANT_CONFIGURATION_INVALID') {
    return 'TENANT_CONFIGURATION_INVALID';
  }
  if (code === 'VALIDATION_FAILED' || code === 'CLIENT_IDENTITY_INPUT_INVALID' || code === 'SESSION_INPUT_INVALID' || code === 'PORTAL_INVALID' || code === 'TOKEN_REQUIRED') {
    return 'VALIDATION_FAILED';
  }
  if (code === 'AUTH_NOT_CONFIGURED' || code === 'SUPABASE_NOT_CONFIGURED' || code === 'REGISTRATION_DISABLED' || code === 'SIGNUP_DISABLED' || code === 'EMAIL_PROVIDER_DISABLED') {
    return 'AUTH_CONFIGURATION_INVALID';
  }
  if (code === 'SESSION_VERIFICATION_RATE_LIMITED' || code === 'OVER_EMAIL_SEND_RATE_LIMIT' || code === 'OVER_REQUEST_RATE_LIMIT' || code === 'AUTH_RATE_LIMITED' || input.httpStatus === 429) {
    return 'AUTH_RATE_LIMITED';
  }
  if (code === 'EMAIL_DELIVERY_UNAVAILABLE' || code === 'EMAIL_ADDRESS_NOT_AUTHORIZED') {
    return 'EMAIL_DELIVERY_UNAVAILABLE';
  }
  if (code === 'EMAIL_VERIFICATION_REQUIRED' || code === 'EMAIL_NOT_CONFIRMED' || code === 'EMAIL_CONFIRMATION_PENDING') {
    return 'EMAIL_CONFIRMATION_PENDING';
  }
  if (code === 'AUTH_PROVIDER_UNAVAILABLE' || code === 'AUTH_SERVICE_UNAVAILABLE' || code === 'AUTH_UNAVAILABLE') {
    return 'AUTH_PROVIDER_UNAVAILABLE';
  }
  if (code === 'CLIENT_PROVISIONING_FAILED' || code === 'CLIENT_INITIALIZATION_FAILED' || code === 'CLIENT_STORE_UNAVAILABLE' || code === 'CLIENT_COUNTER_CORRUPT' || code === 'CLIENT_ID_NAMESPACE_EXHAUSTED' || code === 'CLIENT_ID_COLLISION') {
    return 'CLIENT_PROVISIONING_FAILED';
  }
  if (code === 'SESSION_ESTABLISHMENT_FAILED' || code === 'SESSION_STORE_UNAVAILABLE' || code === 'INVALID_TOKEN' || input.stage === 'SESSION_CREATION') {
    return 'SESSION_ESTABLISHMENT_FAILED';
  }
  if (code === 'CLIENT_IDENTITY_CONFLICT' || code === 'CLIENT_MAPPING_DENIED' || code === 'IDENTITY_DENIED' || code === 'CLIENT_IDENTITY_DENIED' || code === 'PROVISIONING_RETRY_REQUIRED' || sql === '23505') {
    return 'IDENTITY_PROVISIONING_FAILED';
  }
  if (input.httpStatus !== undefined && input.httpStatus !== null && input.httpStatus >= 500) {
    return 'REGISTRATION_TEMPORARILY_UNAVAILABLE';
  }
  if (input.stage === 'IDENTITY_PROVISIONING') {
    return 'IDENTITY_PROVISIONING_FAILED';
  }
  return 'UNEXPECTED_REGISTRATION_ERROR';
}

/**
 * Classifies an internal registration/provisioning failure into:
 * 1. Exact sanitized internal diagnostics (category, SQLSTATE, failed operation, retryability, state)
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
      category: classifyRegistrationFailureCategory({ authorityCode, providerErrorCode, sqlState, stage, httpStatus: 503 }),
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
      category: 'IDENTITY_PROVISIONING_FAILED',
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
      category: 'IDENTITY_PROVISIONING_FAILED',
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
      category: 'SESSION_ESTABLISHMENT_FAILED',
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
      category: 'VALIDATION_FAILED',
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
    category: classifyRegistrationFailureCategory({ authorityCode, providerErrorCode, sqlState, stage, httpStatus: authorityStatus ?? 503 }),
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
  tenantScope?: string;
  state?: RegistrationLifecycleState;
  correlationId?: string;
  limit?: number;
}): {
  totalTracked: number;
  summaryByState: Record<string, number>;
  summaryBySqlState: Record<string, number>;
  records: RegistrationDiagnosticRecord[];
} {
  const scoped = filter?.tenantScope
    ? recentDiagnostics.filter((r) => r.tenantScope === filter.tenantScope)
    : recentDiagnostics;

  const summaryByState: Record<string, number> = {};
  const summaryBySqlState: Record<string, number> = {};
  for (const item of scoped) {
    summaryByState[item.state] = (summaryByState[item.state] || 0) + 1;
    if (item.sqlState) {
      summaryBySqlState[item.sqlState] = (summaryBySqlState[item.sqlState] || 0) + 1;
    }
  }

  let filtered = scoped;
  if (filter?.correlationId) {
    filtered = filtered.filter((r) => r.correlationId === filter.correlationId);
  }
  if (filter?.state) {
    filtered = filtered.filter((r) => r.state === filter.state);
  }
  const limit = Math.max(1, Math.min(filter?.limit ?? 25, 50));
  return {
    totalTracked: scoped.length,
    summaryByState,
    summaryBySqlState,
    records: filtered.slice(0, limit),
  };
}

export interface RegistrationDiagnosticAccessAuditEvent {
  actorUid: string;
  actorRole: string;
  tenantScope: string;
  correlationIdFilter: string | null;
  stateFilter: string | null;
  returnedCount: number;
  outcome: 'ALLOWED' | 'RATE_LIMITED' | 'INVALID_FILTER';
  at: string;
}

const MAX_DIAGNOSTIC_AUDIT_EVENTS = 250;
const diagnosticAccessAudit: RegistrationDiagnosticAccessAuditEvent[] = [];

const DIAGNOSTICS_RATE_WINDOW_MS = 60_000;
const DIAGNOSTICS_RATE_MAX_REQUESTS = 30;
const diagnosticsRateBuckets = new Map<string, number[]>();

const FORBIDDEN_DIAGNOSTIC_QUERY_KEYS = new Set([
  'email',
  'emailhash',
  'email_hash',
  'phone',
  'telephone',
  'uid',
  'uidhash',
  'uid_hash',
  'name',
  'tin',
  'ssn',
]);

function checkDiagnosticsRateLimit(bucketKey: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
  const cutoff = now - DIAGNOSTICS_RATE_WINDOW_MS;
  const existing = (diagnosticsRateBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= DIAGNOSTICS_RATE_MAX_REQUESTS) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + DIAGNOSTICS_RATE_WINDOW_MS - now) / 1000));
    diagnosticsRateBuckets.set(bucketKey, existing);
    return { allowed: false, retryAfterSec };
  }
  existing.push(now);
  diagnosticsRateBuckets.set(bucketKey, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function recordDiagnosticAccessAudit(event: RegistrationDiagnosticAccessAuditEvent): void {
  diagnosticAccessAudit.unshift(event);
  if (diagnosticAccessAudit.length > MAX_DIAGNOSTIC_AUDIT_EVENTS) {
    diagnosticAccessAudit.length = MAX_DIAGNOSTIC_AUDIT_EVENTS;
  }
  try {
    const sink = securityEventSink();
    if (sink && typeof sink.record === 'function') {
      sink.record({
        tenantId: event.tenantScope,
        category: 'operational_diagnostics',
        eventType:
          event.outcome === 'ALLOWED'
            ? 'registration_diagnostics_accessed'
            : event.outcome === 'RATE_LIMITED'
              ? 'registration_diagnostics_rate_limited'
              : 'registration_diagnostics_invalid_filter',
        outcome: event.outcome === 'ALLOWED' ? 'ALLOWED' : 'DENIED',
        actorUid: event.actorUid,
        metadata: {
          actorRole: event.actorRole,
          hasCorrelationFilter: Boolean(event.correlationIdFilter),
          stateFilter: event.stateFilter ?? 'none',
          returnedCount: event.returnedCount,
        },
      } as any);
    }
  } catch {
    // Non-blocking audit forwarding; local audit ring preserves the record.
  }
}

export function listDiagnosticAccessAudit(tenantScope?: string): RegistrationDiagnosticAccessAuditEvent[] {
  if (!tenantScope) return [...diagnosticAccessAudit];
  return diagnosticAccessAudit.filter((e) => e.tenantScope === tenantScope);
}

/** Test hook: clears in-memory diagnostic ring buffer, rate buckets, and audit log between isolated unit tests. */
export function resetRegistrationDiagnosticsForTest(): void {
  recentDiagnostics.length = 0;
  diagnosticsByCorrelationId.clear();
  diagnosticsRateBuckets.clear();
  diagnosticAccessAudit.length = 0;
}

/**
 * Administrator-only registration diagnostics router (Phases 03 & 05 hardened).
 * Strictly guarded by authenticateToken + requireOperationalAdministrator (AAL2 MFA),
 * per-admin sliding-window rate limiting, strict tenant scoping, anti-enumeration
 * filter validation, and authorized diagnostic access auditing.
 * Never returns PII, emails, phone numbers, tokens, passwords, or raw SQL errors.
 */
export function createRegistrationDiagnosticsRouter(deps: {
  authenticate: RequestHandler;
  maxRequestsPerMinute?: number;
}): Router {
  const router = Router();
  const maxPerMin = deps.maxRequestsPerMinute ?? DIAGNOSTICS_RATE_MAX_REQUESTS;
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get(
    '/diagnostics',
    deps.authenticate,
    requireOperationalAdministrator,
    (req: AuthenticatedRequest, res: Response) => {
      const actorUid = String(req.user?.id || 'unknown');
      const actorRole = String(req.user?.role || 'unknown');
      const tenantScope =
        sanitizeCodeToken(req.user?.tenantId) ||
        sanitizeCodeToken(process.env.TAXGUARD_TENANT_ID) ||
        'default';

      // Per-administrator sliding-window rate limit
      const bucketKey = `${tenantScope}:${actorUid}:${req.ip || 'unknown'}`;
      const now = Date.now();
      const cutoff = now - DIAGNOSTICS_RATE_WINDOW_MS;
      const entries = (diagnosticsRateBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
      if (entries.length >= maxPerMin) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil(((entries[0] ?? now) + DIAGNOSTICS_RATE_WINDOW_MS - now) / 1000)
        );
        diagnosticsRateBuckets.set(bucketKey, entries);
        res.setHeader('Retry-After', String(retryAfterSec));
        recordDiagnosticAccessAudit({
          actorUid,
          actorRole,
          tenantScope,
          correlationIdFilter: null,
          stateFilter: null,
          returnedCount: 0,
          outcome: 'RATE_LIMITED',
          at: new Date().toISOString(),
        });
        return res.status(429).json({
          error: 'Too many diagnostic requests. Try again shortly.',
          code: 'DIAGNOSTICS_RATE_LIMITED',
        });
      }
      entries.push(now);
      diagnosticsRateBuckets.set(bucketKey, entries);

      // Anti-enumeration filter guard: reject any PII/account-probe query keys
      for (const rawKey of Object.keys(req.query || {})) {
        if (FORBIDDEN_DIAGNOSTIC_QUERY_KEYS.has(rawKey.toLowerCase())) {
          recordDiagnosticAccessAudit({
            actorUid,
            actorRole,
            tenantScope,
            correlationIdFilter: null,
            stateFilter: null,
            returnedCount: 0,
            outcome: 'INVALID_FILTER',
            at: new Date().toISOString(),
          });
          return res.status(400).json({
            error: 'Unsupported diagnostic query filter.',
            code: 'INVALID_DIAGNOSTIC_FILTER',
          });
        }
      }

      const correlationId =
        typeof req.query.correlationId === 'string' && CORRELATION_ID_RE.test(req.query.correlationId.trim())
          ? req.query.correlationId.trim()
          : undefined;
      const rawState = typeof req.query.state === 'string' ? req.query.state.trim().toUpperCase() : '';
      const state =
        rawState && rawState in ALLOWED_REGISTRATION_TRANSITIONS
          ? (rawState as RegistrationLifecycleState)
          : undefined;
      const limit = Number(req.query.limit || 25);

      const snapshot = listRegistrationDiagnostics({
        tenantScope,
        correlationId,
        state,
        limit: Number.isFinite(limit) ? limit : 25,
      });

      recordDiagnosticAccessAudit({
        actorUid,
        actorRole,
        tenantScope,
        correlationIdFilter: correlationId ?? null,
        stateFilter: state ?? null,
        returnedCount: snapshot.records.length,
        outcome: 'ALLOWED',
        at: new Date().toISOString(),
      });

      return res.status(200).json({
        ...snapshot,
        tenantScope,
        generatedAt: new Date().toISOString(),
      });
    }
  );

  return router;
}

// Keep unused helper reference clean
void checkDiagnosticsRateLimit;
