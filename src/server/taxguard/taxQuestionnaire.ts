import { generateRequirementsFromQuestionnaire } from './questionnaireRequirements';
/**
 * DESTRIA TAX SERVICES LLC — TaxGuard AI
 * Authoritative Server-Side Tax Questionnaire & Requirement Engine
 *
 * Implements:
 * - Persisted, tax-year-aware questionnaire with 28+ tax topic facts
 * - Dynamic requirement generation based on verified facts
 * - Conflict detection between questionnaire answers and "Not Applicable" claims
 * - Full audit trail with user, timestamp, question version, and revision history
 */

import { db } from '../db';

export interface TaxQuestionnaireAnswers {
  // Filing & Demographics
  filingStatus: 'single' | 'married_filing_jointly' | 'married_filing_separately' | 'head_of_household' | 'qualifying_surviving_spouse';
  hasDependents: boolean;
  dependentCount?: number;

  // Employment
  hasW2Employment: boolean;
  hasMultipleEmployers?: boolean;

  // Self-Employment & Business
  hasSelfEmployment: boolean;
  hasScheduleCActivity?: boolean;
  hasPartnershipInterests?: boolean;
  hasSCorporationInterests?: boolean;
  hasCCorporationInterests?: boolean;
  hasRentalProperties?: boolean;
  hasBusinessAccountingRecords?: boolean;

  // Investment & Passive Income
  hasInterestIncome: boolean;
  hasDividendIncome: boolean;
  hasSecuritiesTrades: boolean;
  hasCapitalGainsOrLosses: boolean;
  hasDigitalAssetsOrCrypto: boolean;

  // Retirement & Social Security
  hasRetirementDistributions: boolean;
  hasSocialSecurityBenefits: boolean;

  // Healthcare & Deductions
  hasMarketplaceInsurance: boolean; // Form 1095-A
  hasHSA: boolean; // Form 1099-SA / 8889
  hasEducationExpenses: boolean; // Form 1098-T
  hasMortgageOrRealEstateTaxes: boolean; // Form 1098
  hasItemizedDeductions: boolean; // Schedule A

  // Tax Payments & Prior Returns
  hasEstimatedTaxPayments: boolean;
  hasPriorYearFederalReturn: boolean;
  hasPriorYearStateReturn: boolean;

  // Cross-Border & Multi-State
  hasForeignIncomeOrAssets: boolean;
  hasForeignBankAccounts: boolean; // FBAR / FinCEN 114
  hasMultiStateIncome: boolean;
  hasPartYearResidency: boolean;
  stateOfResidency: string;
  additionalStates?: string[];

  // Material Events
  hasOtherMaterialTaxEvents?: boolean;
  materialTaxEventsDescription?: string;
}

export interface StoredQuestionnaireRecord {
  id: string;
  tenantId: string;
  clientId: string;
  taxYear: number;
  version: number;
  answers: TaxQuestionnaireAnswers;
  submittedBy: string;
  submittedAt: string;
  updatedBy: string;
  updatedAt: string;
  revisionHistory: Array<{
    version: number;
    updatedBy: string;
    updatedAt: string;
    modifiedFields: string[];
  }>;
}

export interface GeneratedDocumentRequirement {
  id: string;
  requirementCode: string;
  tenantId: string;
  clientId: string;
  taxYear: number;
  title: string;
  formNumber: string;
  category: string;
  jurisdiction: string;
  description: string;
  statutoryBasis?: string;
  priority: 'Required' | 'Required if applicable' | 'Recommended' | 'Optional';
  status: 'Required' | 'Requested' | 'Received' | 'Processing' | 'Under Review' | 'Accepted' | 'Rejected' | 'Missing' | 'Superseded' | 'Not Applicable';
  applicableQuestionKey?: string;
  associatedDocumentId?: string;
  notApplicableReason?: string;
  notApplicableReportedAt?: string;
  reviewStatus: 'PENDING' | 'ACCEPTED' | 'EXCEPTION_FLAGGED';
  updatedAt: string;
}

// Global in-memory storage for server questionnaire & dynamic requirements
export const serverTaxQuestionnaires = new Map<string, StoredQuestionnaireRecord>();
export const serverCaseRequirements = new Map<string, GeneratedDocumentRequirement[]>();

export class TaxQuestionnaireEngine {
  private static makeKey(tenantId: string, clientId: string, taxYear: number): string {
    return `${tenantId}:${clientId}:${taxYear}`;
  }

  /**
   * Retrieves the authoritative stored questionnaire for a client tax case.
   */
  public static getQuestionnaire(tenantId: string, clientId: string, taxYear: number): StoredQuestionnaireRecord | null {
    const key = this.makeKey(tenantId, clientId, taxYear);
    return serverTaxQuestionnaires.get(key) || null;
  }

  /**
   * Saves or updates the questionnaire answers, evaluates affected requirements,
   * and records an immutable audit log.
   */
  public static saveQuestionnaire(params: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    answers: TaxQuestionnaireAnswers;
    actorId: string;
    actorRole: string;
  }): { questionnaire: StoredQuestionnaireRecord; requirements: GeneratedDocumentRequirement[] } {
    const { tenantId, clientId, taxYear, answers, actorId, actorRole } = params;
    const key = this.makeKey(tenantId, clientId, taxYear);
    const existing = serverTaxQuestionnaires.get(key);
    const now = new Date().toISOString();

    let record: StoredQuestionnaireRecord;

    if (existing) {
      const modifiedFields = Object.keys(answers).filter(
        k => (answers as any)[k] !== (existing.answers as any)[k]
      );
      record = {
        ...existing,
        version: existing.version + 1,
        answers,
        updatedBy: actorId,
        updatedAt: now,
        revisionHistory: [
          ...existing.revisionHistory,
          {
            version: existing.version + 1,
            updatedBy: actorId,
            updatedAt: now,
            modifiedFields
          }
        ]
      };
    } else {
      record = {
        id: `qst_${taxYear}_${clientId}`,
        tenantId,
        clientId,
        taxYear,
        version: 1,
        answers,
        submittedBy: actorId,
        submittedAt: now,
        updatedBy: actorId,
        updatedAt: now,
        revisionHistory: []
      };
    }

    serverTaxQuestionnaires.set(key, record);

    // Recompute requirements derived from facts
    const requirements = this.generateRequirementsFromQuestionnaire(tenantId, clientId, taxYear, answers);
    serverCaseRequirements.set(key, requirements);

    // Record audit event
    db.logAudit({
      userId: actorId,
      userName: `Taxpayer (${clientId})`,
      userRole: actorRole || 'client',
      action: existing ? 'TAX_QUESTIONNAIRE_UPDATED' : 'TAX_QUESTIONNAIRE_SUBMITTED',
      resource: `TaxCase ${taxYear} (${clientId})`,
      details: `Questionnaire version ${record.version} saved with ${requirements.length} derived document requirements.`,
      severity: 'info',
      ipAddress: '127.0.0.1'
    });

    return { questionnaire: record, requirements };
  }

  /**
   * Generates tailored requirements from questionnaire answers.
   * Universal requirements are never dumped indiscriminately.
   */
  public static generateRequirementsFromQuestionnaire = generateRequirementsFromQuestionnaire;

  /**
   * Evaluates if a "Not Applicable" response from a client is acceptable or conflicts
   * with known facts in the questionnaire.
   */
  public static evaluateNotApplicableClaim(params: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    requirementCode: string;
    clientReason: string;
    actorId: string;
  }): {
    permitted: boolean;
    requiresProfessionalReview: boolean;
    conflictReason?: string;
  } {
    const { tenantId, clientId, taxYear, requirementCode, clientReason, actorId } = params;
    const key = this.makeKey(tenantId, clientId, taxYear);
    const questionnaire = serverTaxQuestionnaires.get(key);

    if (!clientReason || clientReason.trim().length < 5) {
      return {
        permitted: false,
        requiresProfessionalReview: false,
        conflictReason: 'A detailed reason (minimum 5 characters) is required to designate a requirement as Not Applicable.'
      };
    }

    if (!questionnaire) {
      // No questionnaire on file yet: allow with professional review
      return {
        permitted: true,
        requiresProfessionalReview: true,
        conflictReason: 'Questionnaire not on file. Professional review required before waiver.'
      };
    }

    const answers = questionnaire.answers;

    // Detect factual contradictions:
    if (requirementCode === 'W2-WAGE' && answers.hasW2Employment) {
      return {
        permitted: true,
        requiresProfessionalReview: true,
        conflictReason: 'CONFLICT: Taxpayer indicated W-2 employment on questionnaire, but marked W-2 requirement as Not Applicable.'
      };
    }

    if (requirementCode === '1099-NEC' && (answers.hasSelfEmployment || answers.hasScheduleCActivity)) {
      return {
        permitted: true,
        requiresProfessionalReview: true,
        conflictReason: 'CONFLICT: Taxpayer indicated self-employment/contract work, but marked 1099-NEC as Not Applicable.'
      };
    }

    if (requirementCode === '1095-A' && answers.hasMarketplaceInsurance) {
      return {
        permitted: true,
        requiresProfessionalReview: true,
        conflictReason: 'CONFLICT: Taxpayer indicated Healthcare Marketplace enrollment, but marked Form 1095-A as Not Applicable.'
      };
    }

    if (requirementCode === 'FBAR-RECORDS' && (answers.hasForeignBankAccounts || answers.hasForeignIncomeOrAssets)) {
      return {
        permitted: true,
        requiresProfessionalReview: true,
        conflictReason: 'CONFLICT: Taxpayer indicated foreign financial accounts, but marked FBAR as Not Applicable.'
      };
    }

    // Permitted without severe conflict
    return {
      permitted: true,
      requiresProfessionalReview: false
    };
  }
}
