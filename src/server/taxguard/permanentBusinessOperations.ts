/**
 * TaxGuard Permanent Business Operations Authority (Master Development 18.0 — Phase 11)
 *
 * Reuses existing canonical permanent PostgreSQL repositories (`DurableEngagementRepository`,
 * `DurableClientIdentityRepository`) without creating duplicate database authorities.
 * Keeps regulated filing transmission, live payments, and AI-16 material write actions
 * strictly disabled until their explicit professional & regulatory gates are satisfied.
 */

import type { AuthorizedDatabaseScope } from './durableTransactionContext';
import type { DurableEngagementRepository } from './durableEngagementRepository';

export type FilingAuthorityStatus =
  | 'BLOCKED_REGULATORY_COMMISSIONING'
  | 'BLOCKED_MISSING_APPROVAL'
  | 'BLOCKED_MISSING_TAXPAYER_SIGNATURE'
  | 'BLOCKED_UNAUTHORIZED_PRACTITIONER'
  | 'READY_FOR_TRANSMISSION_REVIEW';

export interface FilingAuthorityEvaluationInput {
  actorRole: string;
  returnStatus: string;
  independentReviewerApproved: boolean;
  taxpayerSignaturePackageVerified: boolean;
  efilingCommissioned: boolean;
}

export interface FilingAuthorityEvaluation {
  permitted: false | true;
  transmissionPermitted: boolean;
  status: FilingAuthorityStatus;
  blockers: string[];
}

const AUTHORIZED_FILING_PRACTITIONER_ROLES = new Set([
  'accountant',
  'reviewer',
  'senior_reviewer',
  'practice_manager',
  'admin',
  'super_admin',
]);

/**
 * Deterministic filing authority gate (Stage 12).
 * Always fails closed when e-filing is not explicitly commissioned or when any
 * independent reviewer or signed taxpayer authorization prerequisite is absent.
 */
export function evaluateFilingAuthority(
  input: FilingAuthorityEvaluationInput
): FilingAuthorityEvaluation {
  const blockers: string[] = [];
  if (!AUTHORIZED_FILING_PRACTITIONER_ROLES.has(input.actorRole)) {
    blockers.push('UNAUTHORIZED_PRACTITIONER_ROLE');
  }
  if (input.returnStatus !== 'FINAL_AUTHORIZED' || !input.independentReviewerApproved) {
    blockers.push('INDEPENDENT_REVIEWER_APPROVAL_REQUIRED');
  }
  if (!input.taxpayerSignaturePackageVerified) {
    blockers.push('TAXPAYER_SIGNATURE_PACKAGE_REQUIRED');
  }
  if (!input.efilingCommissioned) {
    blockers.push('EFILING_TRANSMITTER_NOT_COMMISSIONED');
  }

  let status: FilingAuthorityStatus = 'READY_FOR_TRANSMISSION_REVIEW';
  if (!input.efilingCommissioned) status = 'BLOCKED_REGULATORY_COMMISSIONING';
  else if (!AUTHORIZED_FILING_PRACTITIONER_ROLES.has(input.actorRole))
    status = 'BLOCKED_UNAUTHORIZED_PRACTITIONER';
  else if (input.returnStatus !== 'FINAL_AUTHORIZED' || !input.independentReviewerApproved)
    status = 'BLOCKED_MISSING_APPROVAL';
  else if (!input.taxpayerSignaturePackageVerified)
    status = 'BLOCKED_MISSING_TAXPAYER_SIGNATURE';

  const permitted = blockers.length === 0;
  return {
    permitted,
    transmissionPermitted: permitted && input.efilingCommissioned,
    status,
    blockers,
  };
}

export type NoticeSlaStatus = 'ON_TRACK' | 'DUE_SOON' | 'OVERDUE' | 'ESCALATED';

export interface NoticeSlaAssessment {
  noticeId: string;
  status: NoticeSlaStatus;
  daysRemaining: number;
  requiresSupervisorEscalation: boolean;
}

/**
 * Deterministic IRS/state notice & SLA monitoring evaluator (Stages 14–15).
 */
export function evaluateNoticeSla(params: {
  noticeId: string;
  dueDateIso: string;
  nowIso?: string;
  resolved?: boolean;
}): NoticeSlaAssessment {
  const nowMs = params.nowIso ? Date.parse(params.nowIso) : Date.now();
  const dueMs = Date.parse(params.dueDateIso);
  if (!Number.isFinite(dueMs) || !Number.isFinite(nowMs)) {
    return {
      noticeId: params.noticeId,
      status: 'ESCALATED',
      daysRemaining: -1,
      requiresSupervisorEscalation: true,
    };
  }
  const daysRemaining = Math.floor((dueMs - nowMs) / 86_400_000);
  if (params.resolved) {
    return {
      noticeId: params.noticeId,
      status: 'ON_TRACK',
      daysRemaining,
      requiresSupervisorEscalation: false,
    };
  }
  if (daysRemaining < -3) {
    return {
      noticeId: params.noticeId,
      status: 'ESCALATED',
      daysRemaining,
      requiresSupervisorEscalation: true,
    };
  }
  if (daysRemaining < 0) {
    return {
      noticeId: params.noticeId,
      status: 'OVERDUE',
      daysRemaining,
      requiresSupervisorEscalation: true,
    };
  }
  if (daysRemaining <= 7) {
    return {
      noticeId: params.noticeId,
      status: 'DUE_SOON',
      daysRemaining,
      requiresSupervisorEscalation: false,
    };
  }
  return {
    noticeId: params.noticeId,
    status: 'ON_TRACK',
    daysRemaining,
    requiresSupervisorEscalation: false,
  };
}

export interface AnnualRolloverRequest {
  scope: AuthorizedDatabaseScope;
  clientId: string;
  engagementId: string;
  priorTaxYear: number;
  targetTaxYear: number;
  freshConsentConfirmed: boolean;
  priorFactsExplicitlyReviewed: boolean;
}

/**
 * Engagement Renewal & Annual Rollover Coordinator (Stages 17–18).
 * Delegates persistence exclusively to canonical DurableEngagementRepository.
 * Enforces that expired prior-year consents or unreviewed facts can NEVER be
 * silently promoted into the new tax year.
 */
export async function executeControlledAnnualRollover(
  repository: DurableEngagementRepository,
  request: AnnualRolloverRequest
) {
  if (!request.freshConsentConfirmed) {
    throw new Error('FRESH_ANNUAL_CONSENT_REQUIRED');
  }
  if (!request.priorFactsExplicitlyReviewed) {
    throw new Error('PRIOR_YEAR_FACTS_REVIEW_REQUIRED');
  }
  if (
    !Number.isInteger(request.priorTaxYear) ||
    !Number.isInteger(request.targetTaxYear) ||
    request.targetTaxYear !== request.priorTaxYear + 1
  ) {
    throw new Error('INVALID_ROLLOVER_TAX_YEAR_SEQUENCE');
  }

  const existingYears = await repository.listOwnTaxYears(
    request.scope,
    request.clientId,
    request.engagementId
  );
  if (!existingYears.some((y) => y.taxYear === request.priorTaxYear)) {
    throw new Error('PRIOR_TAX_YEAR_NOT_FOUND');
  }
  if (existingYears.some((y) => y.taxYear === request.targetTaxYear)) {
    throw new Error('TARGET_TAX_YEAR_ALREADY_EXISTS');
  }

  const created = await repository.createTaxYear(
    request.scope,
    request.clientId,
    request.engagementId,
    request.targetTaxYear
  );

  return {
    ...created,
    rolledOverFrom: request.priorTaxYear,
    priorConsentPromoted: false,
    freshConsentConfirmed: true,
  };
}

/**
 * Canonical AI Workforce Priority & Reserved Boundary Summary (Phase 11).
 * Confirms A00, A10, A34 priority governance, A39 permanently reserved,
 * and AI-16 material actions strictly disabled.
 */
export const AI_WORKFORCE_GOVERNANCE_POSTURE = Object.freeze({
  priorityOperationalAgents: Object.freeze(['A00', 'A10', 'A34'] as const),
  reservedAgents: Object.freeze(['A39'] as const),
  materialActionsPermitted: false as const,
  livePaymentsPermitted: false as const,
  liveEfilingTransmissionPermitted: false as const,
});
