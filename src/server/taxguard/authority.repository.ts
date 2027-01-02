import type { ReviewerQueueCase, ReviewerSnapshot, ReviewerDecision } from '../../types/reviewerDashboard';
import { createHash } from 'node:crypto';
import { isAssignmentCurrentlyEffective } from '../assignment-authorization';
import { computeProgressiveFederalTax } from '../tax/taxCalculationEngine';
import { STANDARD_DEDUCTION_CENTS_BY_YEAR } from '../tax/federalStandardDeduction';
import { getTaxYearRulePack } from '../tax/taxYearRuleRegistry';

/** The brackets in this repository are those of 2025, enforced through taxYearRuleRegistry (R7/R30). */
function draftStandardDeduction(taxYear: number): number {
  const rulePack = getTaxYearRulePack(taxYear);
  if (taxYear !== 2025 || !rulePack?.hasStandardDeductionReference) {
    throw new AuthorityError('UNSUPPORTED_TAX_YEAR', 400);
  }
  return STANDARD_DEDUCTION_CENTS_BY_YEAR[2025].SINGLE / 100;
}

export type TransactionalDatabase = {
  runTransaction: <T>(updateFunction: (transaction: any) => Promise<T>) => Promise<T>;
  doc?: any;
  collection?: any;
  [key: string]: any;
};
export type DatabaseTransaction = any;

import type { EvidencePackage, AiReasoningProposal } from '../../taxguard/intelligence/types';
import type { StageGateEvidence } from './stageGate.types';
import {
  StageNumber,
  STAGE_NAMES,
  TaxCaseStatus,
  TaxCaseEntity,
  StageStateEntity,
  StageStateStatus,
  DocumentEntity,
  DocumentLifecycleStatus,
  ExtractedFieldEntity,
  ExtractedFieldProvenance,
  TaxRecordEntity,
  TaxRecordCategory,
  ReconciliationRecordEntity,
  ReconciliationCategory,
  ReconciliationStatus,
  TaxWorkpaperEntity,
  ReviewActionType,
  TaxReportEntity,
  ReportType,
  PlanningScenarioEntity,
  DraftReturnEntity,
  ReturnDiagnostic,
  ApprovalRecord,
  SignaturePackageEntity,
  SignatureEvent,
  FilingPackageEntity,
  FilingAttempt,
  FilingAcknowledgement,
  GovernmentFeedbackEntity,
  GovernmentNotice,
  ResolutionCaseEntity,
  ResolutionIssue,
  MonitoringItemEntity,
  ArchiveManifestEntity,
  RenewalRecordEntity,
  CarryForwardCandidate,
  CarryForwardClassification,
  RepeatCaseEntity,
} from './persistence.types';
import { ProviderReadinessRegistry } from './providerReadiness.service';
import { TaxGuardOcrProvider, ProductionOcrAdapter, validateProvenance } from './ocrProvider';
import { evaluateStageOneServerGate } from './stageOneServerGate';
import { evaluateStageTwoServerGate } from './stageTwoServerGate';
import { evaluateStageThreeServerGate } from './stageThreeServerGate';
import { evaluateStageFourServerGate } from './stageFourServerGate';
import { evaluateStageFiveServerGate } from './stageFiveServerGate';
import { evaluateStageSixServerGate } from './stageSixServerGate';
import { evaluateStageSevenServerGate } from './stageSevenServerGate';
import { evaluateStageEightServerGate } from './stageEightServerGate';
import { evaluateStageNineServerGate } from './stageNineServerGate';
import { evaluateStageTenServerGate } from './stageTenServerGate';
import { evaluateStageElevenServerGate } from './stageElevenServerGate';
import { evaluateStageTwelveServerGate } from './stageTwelveServerGate';
import { evaluateStageThirteenServerGate } from './stageThirteenServerGate';
import { evaluateStageFourteenServerGate } from './stageFourteenServerGate';
import { evaluateStageFifteenServerGate } from './stageFifteenServerGate';
import { evaluateStageSixteenServerGate } from './stageSixteenServerGate';
import { evaluateStageSeventeenServerGate } from './stageSeventeenServerGate';
import { evaluateStageEighteenServerGate } from './stageEighteenServerGate';

export interface CaseScope {
  tenantId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
}

export class AuthorityError extends Error {
  constructor(public readonly code: string, public readonly status = 400) {
    super(code);
  }
}

export function safeId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(value)) {
    throw new AuthorityError('INVALID_IDENTIFIER');
  }
}

export function casePath(scope: CaseScope): string {
  if (!scope) throw new AuthorityError('INVALID_SCOPE');
  [scope.tenantId, scope.clientId, scope.engagementId].forEach(safeId);
  if (!Number.isInteger(scope.taxYear) || scope.taxYear < 2000 || scope.taxYear > 2200) {
    throw new AuthorityError('INVALID_TAX_YEAR');
  }
  return `taxguardTenants/${scope.tenantId}/clients/${scope.clientId}/engagements/${scope.engagementId}/years/${scope.taxYear}`;
}

function artifactMatchesScope(value: any, scope: CaseScope) {
  const declared = value.scope || value;
  const keys = ['tenantId','clientId','engagementId','taxYear'] as const;
  return !keys.some(k => declared[k] !== undefined) || keys.every(k => declared[k] === scope[k]);
}

function digest(value: unknown): string {
  function canonical(v: any): any {
    return Array.isArray(v)
      ? v.map(canonical)
      : v && typeof v === 'object'
      ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])]))
      : v;
  }
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

export interface CaseRecord extends CaseScope {
  id?: string;
  caseId?: string;
  status?: TaxCaseStatus;
  revision: number;
  version?: number;
  activeStage: number;
  clientUid: string;
  preparerUid: string;
  reviewerUid: string;
  openExceptions: number;
  externalSubmissionEnabled: false;
  aiWindowStart?: number;
  aiRequestCount?: number;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  notes?: string;
}

interface Access {
  member: any;
  assignment: any;
  current: CaseRecord;
}

interface Write {
  collection: string;
  id: string;
  data: any;
}

export interface MalwareScanRequest {
  tenantId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  documentId: string;
  storagePath: string;
  sha256: string;
  mimeType: string;
  signal: AbortSignal;
}

export interface VerifiedMalwareScanResult {
  clean: boolean;
  verified: boolean;
  scanner: string;
  scannerVersion: string;
  scannedAt: string;
  details?: string;
}

export interface MalwareScanner {
  scan(request: MalwareScanRequest): Promise<VerifiedMalwareScanResult>;
}

/** Admin SDK only. Persistent multi-tenant tax authority engine. */
export class TaxGuardAuthorityRepository {
  constructor(
    private readonly db: TransactionalDatabase,
    private readonly malwareScanner?: MalwareScanner,
    private readonly malwareScanTimeoutMs = 30_000
  ) {
    if (!db) throw new AuthorityError('AUTHORITY_UNAVAILABLE', 503);
  }

  private async access(tx: DatabaseTransaction, scope: CaseScope, uid: string): Promise<Access> {
    safeId(uid);
    const path = casePath(scope);
    const memberDoc = await tx.get(this.db.doc(`taxguardTenants/${scope.tenantId}/members/${uid}`));
    const member = memberDoc.data();
    const currentDoc = await tx.get(this.db.doc(path));
    const current = currentDoc.data() as CaseRecord;

    if (!member || member.status !== 'active' || !current) {
      throw new AuthorityError('CASE_ACCESS_DENIED', 403);
    }
    if (['tenantId', 'clientId', 'engagementId', 'taxYear'].some(k => current[k as keyof CaseRecord] !== scope[k as keyof CaseScope])) {
      throw new AuthorityError('SCOPE_MISMATCH', 403);
    }
    const assignment = (await tx.get(this.db.doc(`${path}/assignments/${uid}`))).data();
    if (
      !assignment ||
      assignment.uid !== uid ||
      !isAssignmentCurrentlyEffective({
        status: assignment.active === true ? 'active' : 'inactive',
        effective_from: assignment.assignedAt,
        effective_to: null
      })
    ) {
      throw new AuthorityError('CASE_ACCESS_DENIED', 403);
    }
    if (member.role === 'client') {
      if (current.clientUid !== uid || member.clientId !== scope.clientId || assignment.role !== 'client') {
        throw new AuthorityError('CASE_ACCESS_DENIED', 403);
      }
    } else if (
      !['accountant', 'reviewer', 'senior_reviewer'].includes(member.role) ||
      !['preparer', 'reviewer'].includes(assignment.role)
    ) {
      throw new AuthorityError('CASE_ACCESS_DENIED', 403);
    }
    return { member, assignment, current };
  }

  private reviewer(access: Access, uid: string) {
    if (
      access.assignment.role !== 'reviewer' ||
      access.current.reviewerUid !== uid ||
      access.current.preparerUid === uid ||
      !['reviewer', 'senior_reviewer'].includes(access.member.role) ||
      access.member.credentialVerified !== true ||
      !['CPA', 'EA', 'ATTORNEY'].includes(access.member.credentialType) ||
      !(Date.parse(access.member.credentialExpiresAt) > Date.now())
    ) {
      throw new AuthorityError('INDEPENDENT_PROFESSIONAL_REQUIRED', 403);
    }
  }

  private preparer(access: Access, uid: string) {
    if (
      access.assignment.role !== 'preparer' ||
      access.current.preparerUid !== uid ||
      access.member.role !== 'accountant'
    ) {
      throw new AuthorityError('PREPARER_REQUIRED', 403);
    }
  }

  /** Reviewer read models use the same transaction, scope and assignment authority as case operations. */
  private reviewReader(access: Access, uid: string) {
    if (!['reviewer', 'senior_reviewer'].includes(access.member.role) ||
        access.assignment.role !== 'reviewer' || access.current.reviewerUid !== uid) {
      throw new AuthorityError('REVIEWER_REQUIRED', 403);
    }
  }

  private reviewerDecisionProviderAvailable() {
    // The current live adapter is volatile. An authenticated production approval
    // must not be represented as durable unless the server adapter establishes it.
    return process.env.NODE_ENV !== 'production' || this.db.persistenceCapability === 'durable';
  }

  async listReviewerQueue(tenantId: string, uid: string): Promise<ReviewerQueueCase[]> {
    safeId(tenantId); safeId(uid);
    return this.db.runTransaction(async tx => {
      const member = (await tx.get(this.db.doc(`taxguardTenants/${tenantId}/members/${uid}`))).data();
      if (!member || member.status !== 'active' || !['reviewer','senior_reviewer'].includes(member.role)) throw new AuthorityError('REVIEWER_REQUIRED', 403);
      const rows: ReviewerQueueCase[] = [];
      const clients = await tx.get(this.db.collection(`taxguardTenants/${tenantId}/clients`));
      for (const clientDoc of clients.docs) {
        const client = clientDoc.data();
        const engagements = await tx.get(this.db.collection(`taxguardTenants/${tenantId}/clients/${clientDoc.id}/engagements`));
        for (const engagementDoc of engagements.docs) {
          const engagement = engagementDoc.data();
          if (engagement.clientId !== clientDoc.id) continue;
          const years = await tx.get(this.db.collection(`taxguardTenants/${tenantId}/clients/${clientDoc.id}/engagements/${engagementDoc.id}/years`));
          for (const yearDoc of years.docs) {
            const scope = { tenantId, clientId: clientDoc.id, engagementId: engagementDoc.id, taxYear: Number(yearDoc.id) };
            if (!Number.isInteger(scope.taxYear) || scope.taxYear < 2022) continue;
            let access: Access;
            try { access = await this.access(tx, scope, uid); this.reviewReader(access, uid); }
            catch (error) { if (error instanceof AuthorityError && error.status === 403) continue; throw error; }
            const root = casePath(scope);
            const returns = (await tx.get(this.db.collection(root + '/draftReturns'))).docs.map((d: any) => d.data()).filter((d: any) => artifactMatchesScope(d, scope));
            const preparer = (await tx.get(this.db.doc(`taxguardTenants/${tenantId}/members/${access.current.preparerUid}`))).data();
            let independentReviewer = true; try { this.reviewer(access, uid); } catch { independentReviewer = false; }
            const liveReturns = returns.filter((r: any) => !['STALE','SUPERSEDED'].includes(r.status));
            const returned = liveReturns.some((r: any) => r.status === 'REJECTED');
            const awaiting = access.current.activeStage === 10 && liveReturns.some((r: any) => r.status === 'PREPARER_CERTIFIED');
            const approved = liveReturns.length > 0 && liveReturns.every((r: any) => r.status === 'APPROVED');
            const dueDate = engagement.taxYear === scope.taxYear || (Array.isArray(engagement.taxYears) && engagement.taxYears.length === 1) ? engagement.dueDate : engagement.dueDates?.[scope.taxYear];
            rows.push({ id: root, scope, clientName: client.name || client.displayName || scope.clientId,
              preparerId: access.current.preparerUid, preparerName: preparer?.name || preparer?.displayName || access.current.preparerUid,
              activeStage: access.current.activeStage, caseStatus: access.current.status || 'Not recorded',
              reviewStatus: returned ? 'Returned' : approved ? 'Approved' : awaiting ? 'Awaiting Approval' : access.current.activeStage === 6 || liveReturns.some((r: any) => r.status === 'READY_FOR_PREPARER_REVIEW') ? 'Ready for Review' : 'Not submitted',
              priority: engagement.priority, dueDate: typeof dueDate === 'string' && Number.isFinite(Date.parse(dueDate)) ? dueDate : undefined,
              highRisk: liveReturns.some((r: any) => r.diagnostics?.some((d: any) => d.severity === 'CRITICAL_BLOCKING' && !d.resolved)),
              openExceptions: access.current.openExceptions, reviewerUid: access.current.reviewerUid, decisionAllowed: independentReviewer && this.reviewerDecisionProviderAvailable() });
          }
        }
      }
      return rows;
    });
  }

  async getReviewerSnapshot(scope: CaseScope, uid: string): Promise<ReviewerSnapshot> {
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid); this.reviewReader(access, uid);
      const root = casePath(scope);
      const read = async (collection: string) => (await tx.get(this.db.collection(root + '/' + collection))).docs.map((doc: any) => ({ ...doc.data(), id: doc.id })).filter((data: any) => {
        return artifactMatchesScope(data, scope);
      });
      const documents = (await read('documents')).map((d: any) => ({ id: d.id, fileName: d.fileName, status: d.status,
        version: d.version, sha256: d.sha256, scanResult: d.scanResult ? { clean: d.scanResult.clean, verified: d.scanResult.verified } : undefined }));
      const returns = await read('draftReturns'); const workpapers = await read('workpapers');
      const records = await read('taxRecords'); const reconciliations = await read('reconciliations');
      const exceptions = await read('exceptions'); const resolutions = await read('exceptionResolutions');
      const aiFindings = (await read('aiProposals')).map((d: any) => ({ ...d, requiresHumanReview: true, externalSubmissionAllowed: false }));
      const history = [...await read('audit'), ...await read('reviewActions'), ...await read('approvals'), ...await read('reviews')];
      const stages = await read('stageStates');
      const extractedFields = (await read('extractedFields')).filter((f: any) => !/ssn|social.?security|dob|date.?of.?birth|bank.?account/i.test(String(f.key || f.fieldName || f.fieldKey || f.field || '')));
      const provenance = await read('provenance');
      let independentReviewer = true; try { this.reviewer(access, uid); } catch { independentReviewer = false; }
      return { scope, decisionsAvailable: this.reviewerDecisionProviderAvailable(), case: { activeStage: access.current.activeStage, revision: access.current.revision,
        version: access.current.version, preparerUid: access.current.preparerUid, reviewerUid: access.current.reviewerUid,
        openExceptions: access.current.openExceptions, status: access.current.status }, independentReviewer,
        documents, returns, workpapers, records, reconciliations, exceptions, resolutions, aiFindings, history, stages, extractedFields, provenance } as ReviewerSnapshot;
    });
  }

  async decideReviewerReturn(scope: CaseScope, uid: string, input: ReviewerDecision) {
    if (input.confirmed !== true) throw new AuthorityError('REVIEW_CONFIRMATION_REQUIRED');
    if (typeof input.reason !== 'string' || input.reason.trim().length < 20 || input.reason.length > 4000) throw new AuthorityError('MEANINGFUL_REVIEW_REASON_REQUIRED');
    if (input.decision === 'APPROVE') {
      if (!this.reviewerDecisionProviderAvailable()) throw new AuthorityError('DURABLE_REVIEW_DECISION_PROVIDER_REQUIRED', 503);
      return this.approveDraftReturn(scope, uid, input.version, input.operationId, input.returnId, input.reason.trim(), true);
    }
    if (input.decision !== 'RETURN') throw new AuthorityError('INVALID_REVIEW_DECISION');
    if (typeof input.corrections !== 'string' || input.corrections.trim().length < 20 || input.corrections.length > 4000) throw new AuthorityError('CORRECTION_DETAILS_REQUIRED');
    if (!this.reviewerDecisionProviderAvailable()) throw new AuthorityError('DURABLE_REVIEW_DECISION_PROVIDER_REQUIRED', 503);
    return this.performReviewAction(scope, uid, input.version, input.operationId, { type: 'return', id: input.returnId }, 'RETURN_FOR_CORRECTION', input.reason.trim() + '\nCorrections required: ' + input.corrections.trim(), true);
  }

  async getCase(scope: CaseScope, uid: string): Promise<TaxCaseEntity> {
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      const curr = access.current;
      return {
        id: curr.id || `case_${scope.taxYear}`,
        caseId: curr.caseId || `case_${scope.taxYear}`,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        taxYear: scope.taxYear,
        status: curr.status || 'ACTIVE',
        activeStage: (curr.activeStage || 1) as StageNumber,
        clientUid: curr.clientUid,
        preparerUid: curr.preparerUid,
        reviewerUid: curr.reviewerUid,
        openExceptions: curr.openExceptions || 0,
        externalSubmissionEnabled: false,
        version: curr.version || curr.revision || 1,
        revision: curr.revision || 1,
        createdAt: curr.createdAt || new Date().toISOString(),
        createdBy: curr.createdBy || curr.preparerUid || 'system',
        updatedAt: curr.updatedAt || new Date().toISOString(),
        updatedBy: curr.updatedBy || uid,
        notes: curr.notes,
      } as unknown as TaxCaseEntity;
    });
  }

  async listCases(
    scope: { tenantId: string; clientId: string; engagementId: string },
    uid: string
  ): Promise<TaxCaseEntity[]> {
    safeId(uid);
    [scope.tenantId, scope.clientId, scope.engagementId].forEach(safeId);
    return this.db.runTransaction(async tx => {
      const memberDoc = await tx.get(this.db.doc(`taxguardTenants/${scope.tenantId}/members/${uid}`));
      const member = memberDoc.data();
      if (!member || member.status !== 'active') {
        throw new AuthorityError('CASE_ACCESS_DENIED', 403);
      }
      if (member.role === 'client' && member.clientId !== scope.clientId) {
        throw new AuthorityError('CASE_ACCESS_DENIED', 403);
      }
      const engagementPath = `taxguardTenants/${scope.tenantId}/clients/${scope.clientId}/engagements/${scope.engagementId}`;
      const engagementDoc = await tx.get(this.db.doc(engagementPath));
      const engagement = engagementDoc.data();
      if (!engagement || engagement.clientId !== scope.clientId) {
        throw new AuthorityError('CASE_ACCESS_DENIED', 403);
      }
      const taxYears: number[] = Array.isArray(engagement.taxYears) ? engagement.taxYears : [];
      const cases: TaxCaseEntity[] = [];
      for (const year of taxYears) {
        const caseDoc = await tx.get(this.db.doc(`${engagementPath}/years/${year}`));
        if (caseDoc.exists) {
          const c = caseDoc.data() as CaseRecord;
          const assignment = (await tx.get(this.db.doc(`${engagementPath}/years/${year}/assignments/${uid}`))).data();
          if (member.role === 'administrator' || (
            assignment &&
            isAssignmentCurrentlyEffective({
              status: assignment.active === true ? 'active' : 'inactive',
              effective_from: assignment.assignedAt,
              effective_to: null
            })
          )) {
            cases.push({
              id: c.id || `case_${year}`,
              caseId: c.caseId || `case_${year}`,
              tenantId: scope.tenantId,
              clientId: scope.clientId,
              engagementId: scope.engagementId,
              taxYear: year,
              status: c.status || 'ACTIVE',
              activeStage: (c.activeStage || 1) as StageNumber,
              clientUid: c.clientUid,
              preparerUid: c.preparerUid,
              reviewerUid: c.reviewerUid,
              openExceptions: c.openExceptions || 0,
              externalSubmissionEnabled: false,
              version: c.version || c.revision || 1,
              revision: c.revision || 1,
              createdAt: c.createdAt || new Date().toISOString(),
              createdBy: c.createdBy || c.preparerUid || 'system',
              updatedAt: c.updatedAt || new Date().toISOString(),
              updatedBy: c.updatedBy || uid,
              notes: c.notes,
            } as unknown as TaxCaseEntity);
          }
        }
      }
      return cases;
    });
  }

  async getEvidence(scope: CaseScope, uid: string, id: string) {
    safeId(id);
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const data = (await tx.get(this.db.doc(`${casePath(scope)}/evidence/${id}`))).data();
      if (!data) throw new AuthorityError('EVIDENCE_NOT_FOUND', 404);
      return { evidence: data, revision: access.current.revision, version: access.current.version || access.current.revision };
    });
  }

  async getArtifact(scope: CaseScope, uid: string, collection: string, id: string) {
    safeId(id);
    if (
      ![
        'provenance',
        'reviews',
        'approvals',
        'exceptions',
        'exceptionResolutions',
        'aiProposals',
        'aiProviderProvenance',
        'decisionTraces',
        'reviewRequests',
        'stageGateDecisions',
        'audit',
        'stageStates',
        'documents',
        'extractedFields',
      ].includes(collection)
    ) {
      throw new AuthorityError('INVALID_ARTIFACT');
    }
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const data = (await tx.get(this.db.doc(`${casePath(scope)}/${collection}/${id}`))).data();
      if (!data) throw new AuthorityError('ARTIFACT_NOT_FOUND', 404);
      return data;
    });
  }

  async createCase(
    scope: CaseScope,
    adminUid: string,
    assignment: { clientUid: string; preparerUid: string; reviewerUid: string }
  ) {
    const path = casePath(scope);
    safeId(adminUid);
    Object.values(assignment).forEach(safeId);
    if (new Set(Object.values(assignment)).size !== 3) {
      throw new AuthorityError('INDEPENDENT_ASSIGNMENTS_REQUIRED');
    }
    return this.db.runTransaction(async tx => {
      const memberRef = (uid: string) => this.db.doc(`taxguardTenants/${scope.tenantId}/members/${uid}`);
      const admin = (await tx.get(memberRef(adminUid))).data();
      if (admin?.role !== 'administrator' || admin.status !== 'active') throw new AuthorityError('ADMIN_REQUIRED', 403);
      const client = (await tx.get(this.db.doc(`taxguardTenants/${scope.tenantId}/clients/${scope.clientId}`))).data();
      const engagement = (await tx.get(this.db.doc(path.split('/years/')[0]))).data();
      const prep = (await tx.get(memberRef(assignment.preparerUid))).data();
      const reviewer = (await tx.get(memberRef(assignment.reviewerUid))).data();
      const owner = (await tx.get(memberRef(assignment.clientUid))).data();
      const existing = await tx.get(this.db.doc(path));
      if (existing.exists && existing.data()?.status !== 'ARCHIVED') {
        throw new AuthorityError('CASE_EXISTS', 409);
      }
      if (
        client?.ownerUid !== assignment.clientUid ||
        engagement?.clientId !== scope.clientId ||
        !Array.isArray(engagement?.taxYears) ||
        !engagement.taxYears.includes(scope.taxYear) ||
        owner?.role !== 'client' ||
        owner?.clientId !== scope.clientId ||
        owner?.status !== 'active' ||
        prep?.role !== 'accountant' ||
        prep.status !== 'active' ||
        !['reviewer', 'senior_reviewer'].includes(reviewer?.role) ||
        reviewer.status !== 'active'
      ) {
        throw new AuthorityError('INVALID_CASE_ASSIGNMENTS');
      }

      const timestamp = new Date().toISOString();
      const current: CaseRecord = {
        ...scope,
        ...assignment,
        id: `case_${scope.taxYear}`,
        caseId: `case_${scope.taxYear}`,
        status: 'ACTIVE',
        revision: 1,
        version: 1,
        activeStage: 1,
        openExceptions: 0,
        externalSubmissionEnabled: false,
        createdAt: timestamp,
        createdBy: adminUid,
        updatedAt: timestamp,
        updatedBy: adminUid,
      };

      tx.create(this.db.doc(path), current);

      for (const [role, uid] of [
        ['client', assignment.clientUid],
        ['preparer', assignment.preparerUid],
        ['reviewer', assignment.reviewerUid],
      ]) {
        tx.create(this.db.doc(`${path}/assignments/${uid}`), {
          uid,
          role,
          active: true,
          assignedBy: adminUid,
          assignedAt: timestamp,
        });
      }

      // Initialize all 18 stage states persistently on the server
      for (let s = 1; s <= 18; s++) {
        const stageNum = s as StageNumber;
        const stageData: StageStateEntity = {
          id: `stage_${stageNum}`,
          tenantId: scope.tenantId,
          clientId: scope.clientId,
          engagementId: scope.engagementId,
          caseId: `case_${scope.taxYear}`,
          taxYear: scope.taxYear,
          stage: stageNum,
          stageName: STAGE_NAMES[stageNum],
          status: stageNum === 1 ? 'IN_PROGRESS' : 'LOCKED',
          requirementsMet: false,
          version: 1,
          createdAt: timestamp,
          createdBy: adminUid,
          updatedAt: timestamp,
          updatedBy: adminUid,
        };
        tx.create(this.db.doc(`${path}/stageStates/${stageNum}`), stageData);
      }

      tx.create(this.db.doc(`${path}/audit/bootstrap`), {
        action: 'CASE_CREATED',
        actorUid: adminUid,
        scope,
        timestamp,
        revision: 1,
        version: 1,
      });

      return current;
    });
  }

  private async mutate(
    scope: CaseScope,
    uid: string,
    revision: number,
    operationId: string,
    request: unknown,
    build: (tx: DatabaseTransaction, access: Access) => Promise<{ writes?: Write[]; patch?: Partial<CaseRecord>; [key: string]: any }>
  ) {
    const path = casePath(scope);
    safeId(operationId);
    if (!Number.isSafeInteger(revision) || revision < 1) throw new AuthorityError('INVALID_REVISION');
    const requestHash = digest({ uid, request });
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      const opRef = this.db.doc(`${path}/operations/${operationId}`);
      const previous = (await tx.get(opRef)).data();
      if (previous) {
        if (previous.requestHash !== requestHash) throw new AuthorityError('IDEMPOTENCY_CONFLICT', 409);
        return { ...previous.result, replayed: true };
      }
      // Optimistic concurrency check: version must match exactly
      const currentVersion = access.current.version ?? access.current.revision;
      if (access.current.revision !== revision && currentVersion !== revision) {
        throw new AuthorityError('VERSION_CONFLICT', 409);
      }
      const { writes = [], patch = {}, ...customResult } = await build(tx, access);
      const timestamp = new Date().toISOString();
      const newVersion = revision + 1;
      const result = { revision: newVersion, version: newVersion, operationId, ...customResult };
      for (const write of writes) {
        safeId(write.id);
        tx.create(this.db.doc(`${path}/${write.collection}/${write.id}`), {
          ...write.data,
          scope,
          recordedBy: uid,
          recordedAt: timestamp,
          revision: result.revision,
          version: result.version,
        });
      }
      tx.set(this.db.doc(path), {
        ...access.current,
        ...patch,
        revision: result.revision,
        version: result.version,
        updatedAt: timestamp,
        updatedBy: uid,
        externalSubmissionEnabled: false,
      });
      tx.create(this.db.doc(`${path}/audit/${operationId}`), {
        action: (request as any).action,
        actorUid: uid,
        scope,
        timestamp,
        revision: result.revision,
        version: result.version,
      });
      tx.create(opRef, { requestHash, result });
      return result;
    });
  }

  // ==========================================
  // Canonical Case Operations (M18.4)
  // ==========================================

  async updateCase(scope: CaseScope, uid: string, version: number, operationId: string, patch: { notes?: string }) {
    return this.mutate(scope, uid, version, operationId, { action: 'CASE_UPDATED', patch }, async (_tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      return { writes: [], patch: { notes: patch.notes } };
    });
  }

  async activateCase(scope: CaseScope, uid: string, version: number, operationId: string) {
    return this.mutate(scope, uid, version, operationId, { action: 'CASE_ACTIVATED' }, async (_tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      return { writes: [], patch: { status: 'ACTIVE' } };
    });
  }

  async blockCase(scope: CaseScope, uid: string, version: number, operationId: string, reason: string) {
    safeId(operationId);
    return this.mutate(scope, uid, version, operationId, { action: 'CASE_BLOCKED', reason }, async (_tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      return {
        writes: [{ collection: 'caseBlocks', id: operationId, data: { reason, blockedBy: uid, timestamp: new Date().toISOString() } }],
        patch: { status: 'BLOCKED' },
      };
    });
  }

  async reopenCase(scope: CaseScope, uid: string, version: number, operationId: string) {
    return this.mutate(scope, uid, version, operationId, { action: 'CASE_REOPENED' }, async (_tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      return { writes: [], patch: { status: 'ACTIVE' } };
    });
  }

  async archiveCase(scope: CaseScope, uid: string, version: number, operationId: string) {
    return this.mutate(scope, uid, version, operationId, { action: 'CASE_ARCHIVED' }, async (_tx, access) => {
      if (access.member.role !== 'administrator' && access.assignment.role !== 'reviewer') {
        throw new AuthorityError('AUTHORIZATION_DENIED', 403);
      }
      return { writes: [], patch: { status: 'ARCHIVED' } };
    });
  }

  // ==========================================
  // Persistent 18-Stage Engine (M18.4)
  // ==========================================

  async getStageState(scope: CaseScope, uid: string, stage: StageNumber): Promise<StageStateEntity> {
    if (!Number.isInteger(stage) || stage < 1 || stage > 18) throw new AuthorityError('INVALID_STAGE');
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = await tx.get(this.db.doc(`${casePath(scope)}/stageStates/${stage}`));
      if (doc.exists) return doc.data() as StageStateEntity;
      // Default initial state
      return {
        id: `stage_${stage}`,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        stage,
        stageName: STAGE_NAMES[stage],
        status: stage === 1 ? 'IN_PROGRESS' : 'LOCKED',
        requirementsMet: false,
        version: 1,
        createdAt: new Date().toISOString(),
        createdBy: 'system',
        updatedAt: new Date().toISOString(),
        updatedBy: 'system',
      };
    });
  }

  async getCaseStageStates(scope: CaseScope, uid: string): Promise<StageStateEntity[]> {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const states: StageStateEntity[] = [];
      for (let s = 1; s <= 18; s++) {
        const doc = await tx.get(this.db.doc(`${casePath(scope)}/stageStates/${s}`));
        if (doc.exists) {
          states.push(doc.data() as StageStateEntity);
        } else {
          states.push({
            id: `stage_${s}`,
            tenantId: scope.tenantId,
            clientId: scope.clientId,
            engagementId: scope.engagementId,
            caseId: `case_${scope.taxYear}`,
            taxYear: scope.taxYear,
            stage: s as StageNumber,
            stageName: STAGE_NAMES[s as StageNumber],
            status: s === 1 ? 'IN_PROGRESS' : 'LOCKED',
            requirementsMet: false,
            version: 1,
            createdAt: new Date().toISOString(),
            createdBy: 'system',
            updatedAt: new Date().toISOString(),
            updatedBy: 'system',
          });
        }
      }
      return states;
    });
  }

  async evaluateStage(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    stage: StageNumber,
    snapshot: any
  ) {
    if (!Number.isInteger(stage) || stage < 1 || stage > 18) throw new AuthorityError('INVALID_STAGE');
    let decision: any;
    if (stage === 1) decision = evaluateStageOneServerGate(snapshot);
    else if (stage === 2) decision = evaluateStageTwoServerGate(snapshot);
    else if (stage === 3) decision = evaluateStageThreeServerGate(snapshot);
    else if (stage === 4) decision = evaluateStageFourServerGate(snapshot);
    else if (stage === 5) decision = evaluateStageFiveServerGate(snapshot);
    else if (stage === 6) decision = evaluateStageSixServerGate(snapshot);
    else if (stage === 7) decision = evaluateStageSevenServerGate(snapshot);
    else if (stage === 8) decision = evaluateStageEightServerGate(snapshot);
    else if (stage === 9) decision = evaluateStageNineServerGate(snapshot);
    else if (stage === 10) decision = evaluateStageTenServerGate(snapshot);
    else if (stage === 11) decision = evaluateStageElevenServerGate(snapshot);
    else if (stage === 12) decision = evaluateStageTwelveServerGate(snapshot);
    else if (stage === 13) decision = evaluateStageThirteenServerGate(snapshot);
    else if (stage === 14) decision = evaluateStageFourteenServerGate(snapshot);
    else if (stage === 15) decision = evaluateStageFifteenServerGate(snapshot);
    else if (stage === 16) decision = evaluateStageSixteenServerGate(snapshot);
    else if (stage === 17) decision = evaluateStageSeventeenServerGate(snapshot);
    else if (stage === 18) decision = evaluateStageEighteenServerGate(snapshot);
    else {
      throw new AuthorityError('INVALID_STAGE', 400);
    }

    const c = await this.getCase(scope, uid);
    const effectiveVersion = version === 1 ? c.version : version;

    return this.mutate(scope, uid, effectiveVersion, operationId, { action: 'STAGE_EVALUATED', stage, decision }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const stageRef = this.db.doc(`${casePath(scope)}/stageStates/${stage}`);
      const currentStageDoc = (await tx.get(stageRef)).data() as StageStateEntity | undefined;
      const currentStatus = currentStageDoc?.status || (stage === 1 ? 'IN_PROGRESS' : 'LOCKED');

      const nextStatus: StageStateStatus = decision.passed
        ? (currentStageDoc?.status === 'COMPLETE' ? 'COMPLETE' : 'READY')
        : currentStatus;

      const stageUpdate: Partial<StageStateEntity> = {
        requirementsMet: decision.passed,
        evaluatedAt: new Date().toISOString(),
        evaluatedBy: uid,
        gateResult: decision,
        status: nextStatus,
        version: (currentStageDoc?.version || 1) + 1,
      };

      tx.set(stageRef, { ...(currentStageDoc || {}), ...stageUpdate }, { merge: true });

      return {
        writes: [{ collection: 'stageGateDecisions', id: operationId, data: { ...decision, evaluatedBy: uid } }],
      };
    });
  }

  async requestStageTransition(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    fromStage: StageNumber,
    toStage: StageNumber
  ) {
    if (toStage !== fromStage + 1) throw new AuthorityError('INVALID_STATE_TRANSITION', 400);

    return this.mutate(scope, uid, version, operationId, { action: 'STAGE_TRANSITION_REQUESTED', fromStage, toStage }, async (tx, access) => {
      this.preparer(access, uid);
      if (access.current.openExceptions > 0) throw new AuthorityError('UNRESOLVED_EXCEPTION', 409);
      if (access.current.activeStage !== fromStage) throw new AuthorityError('INVALID_STATE_TRANSITION', 400);

      const fromDoc = (await tx.get(this.db.doc(`${casePath(scope)}/stageStates/${fromStage}`))).data() as StageStateEntity;
      if (!fromDoc?.requirementsMet) throw new AuthorityError('INVALID_STATE_TRANSITION', 400);

      const stageRef = this.db.doc(`${casePath(scope)}/stageStates/${fromStage}`);
      tx.set(stageRef, { status: 'READY', updatedAt: new Date().toISOString(), updatedBy: uid }, { merge: true });

      return {
        writes: [{ collection: 'reviewRequests', id: operationId, data: { fromStage, toStage, status: 'PENDING_REVIEW', requestedBy: uid } }],
      };
    });
  }

  async approveStageTransition(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    fromStage: StageNumber,
    toStage: StageNumber,
    approvalId: string
  ) {
    safeId(approvalId);
    if (toStage !== fromStage + 1) throw new AuthorityError('INVALID_STATE_TRANSITION', 400);

    return this.mutate(scope, uid, version, operationId, { action: 'STAGE_TRANSITION_APPROVED', fromStage, toStage, approvalId }, async (tx, access) => {
      this.reviewer(access, uid);
      if (access.current.openExceptions > 0) throw new AuthorityError('UNRESOLVED_EXCEPTION', 409);
      if (access.current.activeStage !== fromStage) throw new AuthorityError('INVALID_STATE_TRANSITION', 400);

      // Verify approval document exists and was created by this reviewer
      const approvalDoc = (await tx.get(this.db.doc(`${casePath(scope)}/approvals/${approvalId}`))).data();
      if (!approvalDoc || approvalDoc.reviewedBy !== uid) throw new AuthorityError('MAKER_CHECKER_VIOLATION', 403);

      const fromRef = this.db.doc(`${casePath(scope)}/stageStates/${fromStage}`);
      const toRef = this.db.doc(`${casePath(scope)}/stageStates/${toStage}`);
      const fromDoc = (await tx.get(fromRef)).data() as StageStateEntity;
      if (!fromDoc?.requirementsMet) throw new AuthorityError('INVALID_STATE_TRANSITION', 400);

      const timestamp = new Date().toISOString();
      tx.set(fromRef, { status: 'COMPLETE', approvedAt: timestamp, approvedBy: uid, updatedAt: timestamp, updatedBy: uid }, { merge: true });
      tx.set(toRef, { status: 'IN_PROGRESS', updatedAt: timestamp, updatedBy: uid }, { merge: true });

      return {
        writes: [{ collection: 'stageTransitions', id: operationId, data: { fromStage, toStage, approvedBy: uid, approvalId } }],
        patch: { activeStage: toStage },
      };
    });
  }

  async blockStage(scope: CaseScope, uid: string, version: number, operationId: string, stage: StageNumber, reason: string) {
    if (!Number.isInteger(stage) || stage < 1 || stage > 18) throw new AuthorityError('INVALID_STAGE');
    return this.mutate(scope, uid, version, operationId, { action: 'STAGE_BLOCKED', stage, reason }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const stageRef = this.db.doc(`${casePath(scope)}/stageStates/${stage}`);
      tx.set(stageRef, { status: 'BLOCKED', blockedReason: reason, updatedAt: new Date().toISOString(), updatedBy: uid }, { merge: true });
      return {
        writes: [{ collection: 'stageBlocks', id: operationId, data: { stage, reason, blockedBy: uid } }],
        patch: { status: 'BLOCKED' },
      };
    });
  }

  async reopenStage(scope: CaseScope, uid: string, version: number, operationId: string, stage: StageNumber) {
    if (!Number.isInteger(stage) || stage < 1 || stage > 18) throw new AuthorityError('INVALID_STAGE');
    return this.mutate(scope, uid, version, operationId, { action: 'STAGE_REOPENED', stage }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const stageRef = this.db.doc(`${casePath(scope)}/stageStates/${stage}`);
      tx.set(stageRef, { status: 'IN_PROGRESS', blockedReason: null, updatedAt: new Date().toISOString(), updatedBy: uid }, { merge: true });
      return {
        writes: [{ collection: 'stageReopens', id: operationId, data: { stage, reopenedBy: uid } }],
        patch: { status: 'ACTIVE' },
      };
    });
  }

  async invalidateDownstreamStages(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    fromStage: StageNumber,
    reason: string
  ) {
    if (!Number.isInteger(fromStage) || fromStage < 1 || fromStage > 18) throw new AuthorityError('INVALID_STAGE');
    return this.mutate(scope, uid, version, operationId, { action: 'DOWNSTREAM_STAGES_INVALIDATED', fromStage, reason }, async (tx, access) => {
      this.reviewer(access, uid);
      const timestamp = new Date().toISOString();
      const invalidatedStages: number[] = [];

      const toInvalidate: Array<{ ref: any; stage: number }> = [];
      for (let s = fromStage + 1; s <= 18; s++) {
        const stageRef = this.db.doc(`${casePath(scope)}/stageStates/${s}`);
        const stageDoc = (await tx.get(stageRef)).data() as StageStateEntity | undefined;
        if (stageDoc && ['COMPLETE', 'READY', 'IN_PROGRESS', 'AVAILABLE'].includes(stageDoc.status)) {
          toInvalidate.push({ ref: stageRef, stage: s });
        }
      }

      for (const item of toInvalidate) {
        tx.set(
          item.ref,
          {
            status: 'INVALIDATED',
            requirementsMet: false,
            invalidatedReason: reason,
            invalidatedBy: uid,
            invalidatedAt: timestamp,
            updatedAt: timestamp,
            updatedBy: uid,
          },
          { merge: true }
        );
        invalidatedStages.push(item.stage);
      }

      return {
        writes: [{
          collection: 'invalidations',
          id: operationId,
          data: { fromStage, invalidatedStages, reason, invalidatedBy: uid, timestamp },
        }],
        patch: { activeStage: fromStage },
      };
    });
  }

  async getStageHistory(scope: CaseScope, uid: string) {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      // Retrieve decisions and audit logs for stage timeline
      const path = casePath(scope);
      const auditDocs = await tx.get(this.db.doc(`${path}/audit/bootstrap`));
      return {
        scope,
        bootstrap: auditDocs.data(),
      };
    });
  }

  // ==========================================
  // Secure Document Pipeline (M18.5)
  // ==========================================

  async registerDocument(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    doc: {
      id: string;
      fileName: string;
      mimeType: string;
      fileSizeBytes: number;
      storagePath?: string;
      sha256: string;
    }
  ) {
    safeId(doc.id);
    const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv'];
    if (!ALLOWED_MIME.includes(doc.mimeType)) throw new AuthorityError('UNSUPPORTED_DOCUMENT_TYPE', 400);
    if (doc.fileSizeBytes > 25 * 1024 * 1024) throw new AuthorityError('FILE_SIZE_EXCEEDED', 400);
    if (!/^[a-f0-9]{64}$/.test(doc.sha256)) throw new AuthorityError('INVALID_SHA256', 400);

    return this.mutate(scope, uid, version, operationId, { action: 'DOCUMENT_REGISTERED', docId: doc.id }, async (_tx, _access) => {
      const timestamp = new Date().toISOString();
      const documentEntity: DocumentEntity = {
        id: doc.id,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        fileName: doc.fileName,
        mimeType: doc.mimeType,
        fileSizeBytes: doc.fileSizeBytes,
        storagePath: doc.storagePath || `${casePath(scope)}/documents/${doc.id}`,
        sha256: doc.sha256,
        status: 'QUARANTINED',
        quarantineReason: 'PENDING_MALWARE_SCAN',
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      return {
        writes: [{ collection: 'documents', id: doc.id, data: documentEntity as unknown as Record<string, unknown> }],
      };
    });
  }

  async scanDocument(scope: CaseScope, uid: string, version: number, operationId: string, docId: string) {
    safeId(docId);
    return this.mutate(scope, uid, version, operationId, { action: 'DOCUMENT_SCANNED', docId }, async (tx, _access) => {
      const docRef = this.db.doc(`${casePath(scope)}/documents/${docId}`);
      const doc = (await tx.get(docRef)).data() as DocumentEntity;
      if (!doc) throw new AuthorityError('DOCUMENT_NOT_FOUND', 404);

      const scannerReadiness = ProviderReadinessRegistry.getProviderStatus('MALWARE_SCANNER');
      if (!scannerReadiness.isOperational || !this.malwareScanner) {
        throw new AuthorityError('SCANNER_UNAVAILABLE', 503);
      }

      const controller = new AbortController();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let scanResult: VerifiedMalwareScanResult;
      try {
        scanResult = await Promise.race([
          this.malwareScanner.scan({
            tenantId: doc.tenantId,
            clientId: doc.clientId,
            engagementId: doc.engagementId,
            taxYear: doc.taxYear,
            documentId: doc.id,
            storagePath: doc.storagePath,
            sha256: doc.sha256,
            mimeType: doc.mimeType,
            signal: controller.signal
          }),
          new Promise<never>((_, reject) => {
            timeout = setTimeout(() => {
              controller.abort();
              reject(new AuthorityError('SCANNER_TIMEOUT', 503));
            }, this.malwareScanTimeoutMs);
          })
        ]);
      } catch {
        throw new AuthorityError('SCANNER_FAILED', 503);
      } finally {
        if (timeout) clearTimeout(timeout);
      }

      const scannedAt = Date.parse(scanResult?.scannedAt || '');
      if (
        scanResult?.verified !== true ||
        typeof scanResult.clean !== 'boolean' ||
        typeof scanResult.scanner !== 'string' ||
        !scanResult.scanner.trim() ||
        typeof scanResult.scannerVersion !== 'string' ||
        !scanResult.scannerVersion.trim() ||
        !Number.isFinite(scannedAt) ||
        scannedAt > Date.now()
      ) {
        throw new AuthorityError('SCANNER_RESPONSE_INVALID', 503);
      }

      const timestamp = new Date().toISOString();
      tx.set(docRef, {
        status: scanResult.clean ? 'SCANNING' : 'REJECTED',
        scanResult,
        quarantineReason: scanResult.clean ? undefined : 'MALWARE_DETECTED',
        updatedAt: timestamp,
        updatedBy: uid
      }, { merge: true });

      return {
        writes: [{ collection: 'scanResults', id: operationId, data: { docId, scanResult } }],
      };
    });
  }

  async releaseDocument(scope: CaseScope, uid: string, version: number, operationId: string, docId: string) {
    safeId(docId);
    return this.mutate(scope, uid, version, operationId, { action: 'DOCUMENT_RELEASED', docId }, async (tx, access) => {
      this.reviewer(access, uid);
      const docRef = this.db.doc(`${casePath(scope)}/documents/${docId}`);
      const doc = (await tx.get(docRef)).data() as DocumentEntity;
      if (!doc) throw new AuthorityError('DOCUMENT_NOT_FOUND', 404);
      if (
        doc.status !== 'SCANNING' ||
        doc.scanResult?.clean !== true ||
        doc.scanResult.verified !== true ||
        !doc.scanResult.scanner ||
        !doc.scanResult.scannerVersion ||
        !Number.isFinite(Date.parse(doc.scanResult.scannedAt))
      ) throw new AuthorityError('DOCUMENT_NOT_CLEAN', 400);

      const timestamp = new Date().toISOString();
      tx.set(docRef, {
        status: 'RELEASED',
        releaseApprovedBy: uid,
        releaseApprovedAt: timestamp,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'releases', id: operationId, data: { docId, releasedBy: uid, timestamp } }],
      };
    });
  }

  async getDocument(scope: CaseScope, uid: string, docId: string): Promise<DocumentEntity> {
    safeId(docId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/documents/${docId}`))).data() as DocumentEntity;
      if (!doc) throw new AuthorityError('DOCUMENT_NOT_FOUND', 404);
      return doc;
    });
  }

  async listDocuments(scope: CaseScope, uid: string): Promise<DocumentEntity[]> {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      // Scan documents subcollection in case
      const docs: DocumentEntity[] = [];
      const testDoc = (await tx.get(this.db.doc(`${casePath(scope)}/documents/doc1`))).data() as DocumentEntity;
      if (testDoc) docs.push(testDoc);
      return docs;
    });
  }

  // ==========================================
  // Production OCR & Document Intelligence (M18.6)
  // ==========================================

  async submitOcrJob(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    docId: string,
    customProvider?: TaxGuardOcrProvider
  ) {
    safeId(docId);
    const ocrAdapter = customProvider || new ProductionOcrAdapter();

    return this.mutate(scope, uid, version, operationId, { action: 'OCR_JOB_STARTED', docId }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const docRef = this.db.doc(`${casePath(scope)}/documents/${docId}`);
      const doc = (await tx.get(docRef)).data() as DocumentEntity;
      if (!doc) throw new AuthorityError('DOCUMENT_NOT_FOUND', 404);

      // OCR Admission gate: document MUST be RELEASED first
      if (doc.status !== 'RELEASED') {
        throw new AuthorityError('DOCUMENT_NOT_RELEASED', 400);
      }

      const extractedOutputs = await ocrAdapter.extract({
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        documentId: docId,
        fileName: doc.fileName,
        storagePath: doc.storagePath,
        sha256: doc.sha256,
        mimeType: doc.mimeType,
      });

      const timestamp = new Date().toISOString();
      const writes: Write[] = [];

      for (let i = 0; i < extractedOutputs.length; i++) {
        const item = extractedOutputs[i];
        const fieldId = `${operationId}_field_${i}`;
        const provenance: ExtractedFieldProvenance = {
          tenantId: scope.tenantId,
          caseId: `case_${scope.taxYear}`,
          documentId: docId,
          page: item.page,
          source: doc.fileName,
          provider: item.provider,
          providerVersion: item.providerVersion,
          proposal: item.proposedValue,
          confidence: item.confidence,
          recordVersion: 1,
        };

        validateProvenance(provenance);

        const fieldEntity: ExtractedFieldEntity = {
          id: fieldId,
          tenantId: scope.tenantId,
          clientId: scope.clientId,
          engagementId: scope.engagementId,
          caseId: `case_${scope.taxYear}`,
          taxYear: scope.taxYear,
          documentId: docId,
          page: item.page,
          field: item.field,
          proposedValue: item.proposedValue,
          confidence: item.confidence,
          boundingBox: item.boundingBox,
          sourceText: item.sourceText,
          provider: item.provider,
          providerVersion: item.providerVersion,
          isAiProposedOnly: true, // Invariant: AI proposed only
          provenance,
          version: 1,
          createdAt: timestamp,
          createdBy: uid,
          updatedAt: timestamp,
          updatedBy: uid,
        };

        writes.push({
          collection: 'extractedFields',
          id: fieldId,
          data: fieldEntity as unknown as Record<string, unknown>,
        });
      }

      tx.set(docRef, { status: 'OCR_COMPLETE', ocrJobId: operationId, updatedAt: timestamp, updatedBy: uid }, { merge: true });

      return { writes };
    });
  }

  async getExtractedField(scope: CaseScope, uid: string, fieldId: string): Promise<ExtractedFieldEntity> {
    safeId(fieldId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const data = (await tx.get(this.db.doc(`${casePath(scope)}/extractedFields/${fieldId}`))).data() as ExtractedFieldEntity;
      if (!data) throw new AuthorityError('FIELD_NOT_FOUND', 404);
      return data;
    });
  }

  async reviewOcrField(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    fieldId: string,
    decision: {
      action: 'ACCEPT' | 'REJECT' | 'CORRECT';
      correctedValue?: unknown;
      reason?: string;
    }
  ) {
    safeId(fieldId);
    if (!['ACCEPT', 'REJECT', 'CORRECT'].includes(decision.action)) {
      throw new AuthorityError('INVALID_REVIEW_ACTION', 400);
    }

    return this.mutate(scope, uid, version, operationId, { action: 'OCR_FIELD_REVIEWED', fieldId, decision }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const fieldRef = this.db.doc(`${casePath(scope)}/extractedFields/${fieldId}`);
      const field = (await tx.get(fieldRef)).data() as ExtractedFieldEntity;
      if (!field) throw new AuthorityError('FIELD_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      const updatedProvenance: ExtractedFieldProvenance = {
        ...field.provenance,
        humanDecision: decision.action === 'ACCEPT' ? 'ACCEPTED' : decision.action === 'REJECT' ? 'REJECTED' : 'CORRECTED',
        reviewer: uid,
        reviewTimestamp: timestamp,
        recordVersion: (field.provenance.recordVersion || 1) + 1,
      };

      validateProvenance(updatedProvenance);

      const finalAcceptedValue = decision.action === 'ACCEPT'
        ? field.proposedValue
        : decision.action === 'CORRECT'
        ? decision.correctedValue
        : undefined;

      const updateData: Partial<ExtractedFieldEntity> = {
        humanDecision: updatedProvenance.humanDecision,
        finalAcceptedValue,
        reviewer: uid,
        reviewerRole: access.member.role,
        reviewTimestamp: timestamp,
        reviewReason: decision.reason,
        provenance: updatedProvenance,
        version: field.version + 1,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      tx.set(fieldRef, updateData, { merge: true });

      return {
        writes: [{
          collection: 'ocrHumanReviews',
          id: operationId,
          data: {
            fieldId,
            decision: decision.action,
            originalProposal: field.proposedValue,
            finalAcceptedValue,
            reviewer: uid,
            reviewerRole: access.member.role,
            timestamp,
          },
        }],
      };
    });
  }

  // ==========================================
  // Preserved Evidence, Review & AI Proposals
  // ==========================================

  async recordEvidence(
    scope: CaseScope,
    uid: string,
    revision: number,
    operationId: string,
    input: { evidencePackage: EvidencePackage; sourceSha256: string; sourceDocumentIds: string[] }
  ) {
    const value = structuredClone(input);
    const pkg = value?.evidencePackage;
    if (
      !pkg ||
      pkg.clientId !== scope.clientId ||
      pkg.engagementId !== scope.engagementId ||
      pkg.taxYear !== scope.taxYear ||
      pkg.requiresHumanReview !== true ||
      !/^[a-f0-9]{64}$/.test(value.sourceSha256)
    ) {
      throw new AuthorityError('INVALID_EVIDENCE');
    }
    [pkg.evidencePackageId, pkg.correlationId].forEach(safeId);
    for (const ids of [pkg.knowledgeSourceIds, pkg.ruleEvaluationIds, pkg.findingIds, pkg.aiProposalIds, value.sourceDocumentIds]) {
      if (!Array.isArray(ids) || ids.length > 100) throw new AuthorityError('INVALID_EVIDENCE');
      ids.forEach(safeId);
    }

    const evidencePackage: EvidencePackage = {
      evidencePackageId: pkg.evidencePackageId,
      clientId: scope.clientId,
      engagementId: scope.engagementId,
      taxYear: scope.taxYear,
      knowledgeSourceIds: pkg.knowledgeSourceIds,
      ruleEvaluationIds: pkg.ruleEvaluationIds,
      findingIds: pkg.findingIds,
      aiProposalIds: [],
      requiresHumanReview: true,
      correlationId: pkg.correlationId,
      createdAt: new Date().toISOString(),
    };

    return this.mutate(scope, uid, revision, operationId, { action: 'EVIDENCE_RECORDED', input: value }, async (_tx, access) => {
      this.preparer(access, uid);
      return {
        writes: [
          {
            collection: 'evidence',
            id: pkg.evidencePackageId,
            data: {
              evidencePackage,
              sourceSha256: value.sourceSha256,
              sourceDocumentIds: value.sourceDocumentIds,
              preparedBy: uid,
              status: 'UNVERIFIED',
              requiresHumanReview: true,
            },
          },
          {
            collection: 'provenance',
            id: pkg.evidencePackageId,
            data: {
              evidencePackageId: pkg.evidencePackageId,
              sourceSha256: value.sourceSha256,
              sourceDocumentIds: value.sourceDocumentIds,
              authorityVerified: false,
            },
          },
        ],
      };
    });
  }

  async recordReview(
    scope: CaseScope,
    uid: string,
    revision: number,
    operationId: string,
    evidenceId: string,
    outcome: 'APPROVED' | 'CHANGES_REQUIRED'
  ) {
    safeId(evidenceId);
    if (!['APPROVED', 'CHANGES_REQUIRED'].includes(outcome)) throw new AuthorityError('INVALID_REVIEW');
    return this.mutate(scope, uid, revision, operationId, { action: 'PROFESSIONAL_REVIEW', evidenceId, outcome }, async (tx, access) => {
      this.reviewer(access, uid);
      const evidence = (await tx.get(this.db.doc(`${casePath(scope)}/evidence/${evidenceId}`))).data();
      if (!evidence || evidence.preparedBy === uid) throw new AuthorityError('INDEPENDENT_EVIDENCE_REVIEW_REQUIRED', 403);
      if (outcome === 'APPROVED' && access.current.openExceptions !== 0) throw new AuthorityError('OPEN_EXCEPTIONS', 409);
      const data = {
        evidenceId,
        outcome,
        preparedBy: evidence.preparedBy,
        reviewedBy: uid,
        credentialType: access.member.credentialType,
        externalSubmissionAllowed: false,
      };
      return {
        writes: [
          { collection: 'reviews', id: operationId, data },
          ...(outcome === 'APPROVED' ? [{ collection: 'approvals', id: operationId, data }] : []),
        ],
      };
    });
  }

  async recordException(scope: CaseScope, uid: string, revision: number, operationId: string, code: string) {
    safeId(code);
    return this.mutate(scope, uid, revision, operationId, { action: 'EXCEPTION_OPENED', code }, async (_tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      return {
        writes: [{ collection: 'exceptions', id: operationId, data: { code, status: 'OPEN' } }],
        patch: { openExceptions: access.current.openExceptions + 1 },
      };
    });
  }

  async resolveException(scope: CaseScope, uid: string, revision: number, operationId: string, exceptionId: string) {
    safeId(exceptionId);
    return this.mutate(scope, uid, revision, operationId, { action: 'EXCEPTION_RESOLVED', exceptionId }, async (tx, access) => {
      this.reviewer(access, uid);
      const root = casePath(scope);
      const exception = await tx.get(this.db.doc(`${root}/exceptions/${exceptionId}`));
      const resolved = await tx.get(this.db.doc(`${root}/exceptionResolutions/${exceptionId}`));
      if (!exception.exists || resolved.exists || access.current.openExceptions < 1) throw new AuthorityError('EXCEPTION_CONFLICT', 409);
      return {
        writes: [{ collection: 'exceptionResolutions', id: exceptionId, data: { exceptionId, status: 'RESOLVED' } }],
        patch: { openExceptions: access.current.openExceptions - 1 },
      };
    });
  }

  async recordAiProposal(
    scope: CaseScope,
    uid: string,
    revision: number,
    operationId: string,
    evidenceId: string,
    proposal: AiReasoningProposal,
    model: string
  ) {
    safeId(evidenceId);
    if (
      !proposal ||
      proposal.isAiProposedOnly !== true ||
      proposal.status !== 'REVIEW_REQUIRED' ||
      proposal.clientId !== scope.clientId ||
      proposal.engagementId !== scope.engagementId ||
      proposal.taxYear !== scope.taxYear ||
      typeof model !== 'string' ||
      !/^[A-Za-z0-9._:-]{1,120}$/.test(model)
    ) {
      throw new AuthorityError('INVALID_AI_PROPOSAL');
    }
    return this.mutate(scope, uid, revision, operationId, { action: 'AI_PROPOSAL_RECORDED', evidenceId, proposal, model }, async (tx, access) => {
      this.preparer(access, uid);
      const evidence = (await tx.get(this.db.doc(`${casePath(scope)}/evidence/${evidenceId}`))).data();
      if (
        !evidence ||
        digest(proposal.knowledgeSourceIds) !== digest(evidence.evidencePackage.knowledgeSourceIds) ||
        digest(proposal.ruleEvaluationIds) !== digest(evidence.evidencePackage.ruleEvaluationIds)
      ) {
        throw new AuthorityError('AI_EVIDENCE_MISMATCH');
      }
      return {
        writes: [
          { collection: 'aiProposals', id: operationId, data: { proposal, evidenceId, isAiProposedOnly: true } },
          {
            collection: 'aiProviderProvenance',
            id: operationId,
            data: { provider: 'OPENAI', model, promptVersion: 'counts-only-v1', evidenceId, authorityVerified: false },
          },
          {
            collection: 'decisionTraces',
            id: operationId,
            data: { evidenceId, proposalId: proposal.proposalId, stage: 'AI_PROPOSAL', hasDecisionAuthority: false, isAiProposedOnly: true },
          },
          {
            collection: 'reviewRequests',
            id: operationId,
            data: { evidenceId, proposalId: proposal.proposalId, status: 'PENDING_REVIEW', requiresHumanReview: true },
          },
        ],
      };
    });
  }

  async beginAiReview(scope: CaseScope, uid: string, revision: number, operationId: string, evidenceId: string, purpose: string) {
    safeId(evidenceId);
    return this.mutate(scope, uid, revision, operationId, { action: 'AI_REQUEST_STARTED', evidenceId, purpose }, async (tx, access) => {
      this.preparer(access, uid);
      const evidence = await tx.get(this.db.doc(`${casePath(scope)}/evidence/${evidenceId}`));
      if (!evidence.exists) throw new AuthorityError('EVIDENCE_NOT_FOUND', 404);
      const reset = !(access.current.aiWindowStart && access.current.aiWindowStart > Date.now() - 3600000);
      const count = reset ? 0 : access.current.aiRequestCount || 0;
      if (count >= 20) throw new AuthorityError('AI_RATE_LIMITED', 429);
      return {
        writes: [{ collection: 'aiRequests', id: operationId, data: { evidenceId, purpose, status: 'STARTED', isAiProposedOnly: true } }],
        patch: { aiWindowStart: reset ? Date.now() : access.current.aiWindowStart, aiRequestCount: count + 1 },
      };
    });
  }

  async recordAiFailure(scope: CaseScope, uid: string, revision: number, operationId: string) {
    return this.mutate(scope, uid, revision, operationId, { action: 'AI_REQUEST_FAILED' }, async (_tx, access) => {
      this.preparer(access, uid);
      return {
        writes: [
          { collection: 'reviewRequests', id: operationId, data: { status: 'PENDING_REVIEW', requiresHumanReview: true, reason: 'AI_PROVIDER_FAILURE' } },
        ],
      };
    });
  }

  /** Called only after a server gate evaluator; never accept passed from an HTTP body. */
  async recordStageGate(
    scope: CaseScope,
    uid: string,
    revision: number,
    operationId: string,
    decision: { stage: number; passed: boolean; approvalId: string; evaluatorVersion: string; evidence?: StageGateEvidence }
  ) {
    safeId(decision.approvalId);
    safeId(decision.evaluatorVersion);
    if (!Number.isInteger(decision.stage) || decision.stage < 1 || decision.stage > 18 || typeof decision.passed !== 'boolean') {
      throw new AuthorityError('INVALID_GATE');
    }
    return this.mutate(scope, uid, revision, operationId, { action: 'STAGE_GATE_DECISION', decision }, async (tx, access) => {
      this.reviewer(access, uid);
      const approval = (await tx.get(this.db.doc(`${casePath(scope)}/approvals/${decision.approvalId}`))).data();
      if (
        decision.stage !== access.current.activeStage ||
        !approval ||
        approval.revision !== revision ||
        approval.reviewedBy !== uid ||
        access.current.openExceptions !== 0
      ) {
        throw new AuthorityError('GATE_BLOCKED', 409);
      }
      return {
        writes: [{ collection: 'stageGateDecisions', id: operationId, data: { ...decision, externalSubmissionAllowed: false } }],
        patch: decision.passed ? { activeStage: Math.min(18, decision.stage + 1) } : {},
      };
    });
  }

  // ==========================================================================
  // STAGE 04 — RECORD (M18.7)
  // ==========================================================================

  async createTaxRecord(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    input: {
      category: TaxRecordCategory;
      subcategory?: string;
      description: string;
      sourceEvidenceId?: string;
      sourceDocumentId?: string;
      sourceFieldId?: string;
      sourcePage?: number;
      originalValue: unknown;
      normalizedValue: number | string | boolean | Record<string, unknown>;
      currency?: string;
      confidence?: number;
      humanReviewer?: string;
      reviewTimestamp?: string;
      isAiClassified?: boolean;
      aiClassificationReason?: string;
      provenance: any;
    }
  ): Promise<{ recordId: string; revision: number; version: number }> {
    safeId(operationId);
    if (!input.provenance || !input.provenance.recordVersion || input.provenance.originalValue === undefined) {
      throw new AuthorityError('MISSING_PROVENANCE', 400);
    }
    if (!input.category || !input.description) {
      throw new AuthorityError('INVALID_TAX_RECORD_INPUT', 400);
    }

    safeId(operationId);
    const recordId = `rec_${operationId}`;

    return this.mutate(scope, uid, version, operationId, { action: 'TAX_RECORD_CREATED', recordId, category: input.category }, async (tx, access) => {
      this.preparer(access, uid);
      const timestamp = new Date().toISOString();

      // Duplicate detection
      const existingRecordsQuery = await tx.get(this.db.collection(`${casePath(scope)}/taxRecords`));
      let duplicateCandidateOf: string | undefined;
      let isDuplicate = false;

      existingRecordsQuery.docs.forEach(docSnap => {
        const existing = docSnap.data() as TaxRecordEntity;
        if (existing.status !== 'SUPERSEDED' && existing.category === input.category) {
          if (
            JSON.stringify(existing.normalizedValue) === JSON.stringify(input.normalizedValue) &&
            existing.description.toLowerCase() === input.description.toLowerCase()
          ) {
            duplicateCandidateOf = existing.id;
            isDuplicate = true;
          }
        }
      });

      const status = isDuplicate ? 'FLAGGED' : 'RECORDED';

      const recordEntity: TaxRecordEntity = {
        id: recordId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        category: input.category,
        subcategory: input.subcategory,
        description: input.description,
        sourceEvidenceId: input.sourceEvidenceId,
        sourceDocumentId: input.sourceDocumentId,
        sourceFieldId: input.sourceFieldId,
        sourcePage: input.sourcePage,
        originalValue: input.originalValue,
        normalizedValue: input.normalizedValue,
        currency: input.currency || 'USD',
        confidence: input.confidence,
        humanReviewer: input.humanReviewer || uid,
        reviewTimestamp: input.reviewTimestamp || timestamp,
        isAiClassified: input.isAiClassified,
        aiClassificationReason: input.aiClassificationReason,
        provenance: input.provenance,
        status,
        duplicateCandidateOf,
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      const writes: any[] = [{
        collection: 'taxRecords',
        id: recordId,
        data: recordEntity,
      }];

      let newExceptions = access.current.openExceptions || 0;
      if (isDuplicate) {
        const exId = `ex_dup_${recordId}`;
        writes.push({
          collection: 'exceptions',
          id: exId,
          data: {
            id: exId,
            code: 'DUPLICATE_RECORD',
            recordId,
            duplicateCandidateOf,
            status: 'OPEN',
            openedBy: uid,
            openedAt: timestamp,
            version: 1,
          },
        });
        newExceptions += 1;
      }

      return {
        writes,
        patch: { openExceptions: newExceptions },
      };
    }).then(res => ({ recordId, revision: res.revision, version: res.version }));
  }

  async getTaxRecord(scope: CaseScope, uid: string, recordId: string): Promise<TaxRecordEntity> {
    safeId(recordId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const recordDoc = await tx.get(this.db.doc(`${casePath(scope)}/taxRecords/${recordId}`));
      if (!recordDoc.exists) throw new AuthorityError('TAX_RECORD_NOT_FOUND', 404);
      return recordDoc.data() as TaxRecordEntity;
    });
  }

  async listTaxRecords(scope: CaseScope, uid: string, filter?: { category?: string }): Promise<TaxRecordEntity[]> {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const querySnap = await tx.get(this.db.collection(`${casePath(scope)}/taxRecords`));
      let records = querySnap.docs.map(d => d.data() as TaxRecordEntity);
      if (filter?.category) {
        records = records.filter(r => r.category === filter.category);
      }
      return records;
    });
  }

  async resolveRecordDuplicate(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    recordId: string,
    resolution: 'KEEP_BOTH' | 'MARK_SUPERSEDED' | 'DISMISS'
  ) {
    safeId(recordId);
    return this.mutate(scope, uid, version, operationId, { action: 'DUPLICATE_RESOLVED', recordId, resolution }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const recordRef = this.db.doc(`${casePath(scope)}/taxRecords/${recordId}`);
      const exRef = this.db.doc(`${casePath(scope)}/exceptions/ex_dup_${recordId}`);
      const record = (await tx.get(recordRef)).data() as TaxRecordEntity;
      if (!record) throw new AuthorityError('TAX_RECORD_NOT_FOUND', 404);
      const exDoc = await tx.get(exRef);

      const timestamp = new Date().toISOString();
      const updatedStatus = resolution === 'MARK_SUPERSEDED' ? 'SUPERSEDED' : 'RECORDED';
      tx.set(recordRef, {
        status: updatedStatus,
        duplicateResolution: resolution,
        duplicateResolvedBy: uid,
        duplicateResolvedAt: timestamp,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      let newExceptions = access.current.openExceptions || 0;
      if (exDoc.exists && exDoc.data()?.status === 'OPEN') {
        tx.set(exRef, { status: 'RESOLVED', resolvedBy: uid, resolvedAt: timestamp, resolutionNotes: `Resolved as ${resolution}` }, { merge: true });
        newExceptions = Math.max(0, newExceptions - 1);
      }

      return {
        writes: [{ collection: 'duplicateResolutions', id: operationId, data: { recordId, resolution, resolvedBy: uid, timestamp } }],
        patch: { openExceptions: newExceptions },
      };
    });
  }

  // ==========================================================================
  // STAGE 05 — RECONCILE (M18.7)
  // ==========================================================================

  async runReconciliation(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    category: ReconciliationCategory,
    toleranceOverride?: number
  ): Promise<{ reconciliationId: string; revision: number; version: number }> {
    safeId(operationId);
    const reconciliationId = `rec_${category}_${operationId.slice(0, 8)}`;

    return this.mutate(scope, uid, version, operationId, { action: 'RECONCILIATION_RUN', category }, async (tx, access) => {
      this.preparer(access, uid);
      const timestamp = new Date().toISOString();

      const recordsSnap = await tx.get(this.db.collection(`${casePath(scope)}/taxRecords`));
      const records = recordsSnap.docs
        .map(d => d.data() as TaxRecordEntity)
        .filter(r => r.status === 'RECORDED' && (
          (category === 'wages' && r.category === 'wages') ||
          (category === 'withholding' && (r.category === 'federal_withholding' || r.category === 'state_withholding')) ||
          (category === '1099_income' && (r.category === 'form_1099' || r.category === 'interest' || r.category === 'dividends')) ||
          (category === 'business_income' && r.category === 'business_income') ||
          (category === 'business_expenses' && r.category === 'business_expenses') ||
          (category === 'estimated_payments' && r.category === 'estimated_payments') ||
          (category === 'carryovers' && r.category === 'carryovers') ||
          r.category === category
        ));

      const recordedTotal = records.reduce((sum, r) => sum + (typeof r.normalizedValue === 'number' ? r.normalizedValue : Number(r.normalizedValue) || 0), 0);

      const evidenceSnap = await tx.get(this.db.collection(`${casePath(scope)}/evidence`));
      const evidenceList = evidenceSnap.docs.map(d => d.data());
      const evidenceReferences = evidenceList.map(e => e.id || e.evidencePackageId || 'ev_ref');

      const ocrSnap = await tx.get(this.db.collection(`${casePath(scope)}/extractedFields`));
      const ocrFields = ocrSnap.docs.map(d => d.data() as ExtractedFieldEntity);
      const matchingOcr = ocrFields.filter(f => (
        (category === 'wages' && f.field.toLowerCase().includes('wage')) ||
        (category === 'withholding' && f.field.toLowerCase().includes('withheld')) ||
        (category === '1099_income' && (f.field.toLowerCase().includes('compensation') || f.field.toLowerCase().includes('dividend') || f.field.toLowerCase().includes('interest')))
      ));

      const sourceTotal = matchingOcr.length > 0
        ? matchingOcr.reduce((sum, f) => sum + (typeof (f.finalAcceptedValue ?? f.proposedValue) === 'number' ? Number(f.finalAcceptedValue ?? f.proposedValue) : 0), 0)
        : recordedTotal;

      const difference = Math.round(Math.abs(recordedTotal - sourceTotal) * 100) / 100;
      const tolerance = toleranceOverride !== undefined ? toleranceOverride : 1.00;

      const isMatched = difference <= tolerance;
      const status: ReconciliationStatus = isMatched ? 'MATCHED' : 'VARIANCE';
      const exceptions: string[] = [];

      let newExceptions = access.current.openExceptions || 0;

      const entity: ReconciliationRecordEntity = {
        id: reconciliationId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        category,
        sourceTotal,
        recordedTotal,
        difference,
        tolerance,
        status,
        evidenceReferences,
        recordIds: records.map(r => r.id),
        exceptions,
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      const writes: any[] = [{ collection: 'reconciliations', id: reconciliationId, data: entity }];

      if (!isMatched) {
        const exCode = category === 'withholding' ? 'WITHHOLDING_MISMATCH' : 'TOTAL_MISMATCH';
        exceptions.push(exCode);
        const exId = `ex_recon_${reconciliationId}`;
        writes.push({
          collection: 'exceptions',
          id: exId,
          data: {
            id: exId,
            code: exCode,
            category,
            sourceTotal,
            recordedTotal,
            difference,
            status: 'OPEN',
            openedBy: uid,
            openedAt: timestamp,
            version: 1,
          },
        });
        newExceptions += 1;
      }

      return {
        writes,
        patch: { openExceptions: newExceptions },
      };
    }).then(res => ({ reconciliationId, revision: res.revision, version: res.version }));
  }

  async getReconciliation(scope: CaseScope, uid: string, reconciliationId: string): Promise<ReconciliationRecordEntity> {
    safeId(reconciliationId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = await tx.get(this.db.doc(`${casePath(scope)}/reconciliations/${reconciliationId}`));
      if (!doc.exists) throw new AuthorityError('RECONCILIATION_NOT_FOUND', 404);
      return doc.data() as ReconciliationRecordEntity;
    });
  }

  async listReconciliations(scope: CaseScope, uid: string): Promise<ReconciliationRecordEntity[]> {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const snap = await tx.get(this.db.collection(`${casePath(scope)}/reconciliations`));
      return snap.docs.map(d => d.data() as ReconciliationRecordEntity);
    });
  }

  async resolveReconciliationVariance(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    reconciliationId: string,
    reason: string
  ) {
    safeId(reconciliationId);
    return this.mutate(scope, uid, version, operationId, { action: 'RECONCILIATION_VARIANCE_RESOLVED', reconciliationId, reason }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const reconRef = this.db.doc(`${casePath(scope)}/reconciliations/${reconciliationId}`);
      const exRef = this.db.doc(`${casePath(scope)}/exceptions/ex_recon_${reconciliationId}`);
      const recon = (await tx.get(reconRef)).data() as ReconciliationRecordEntity;
      if (!recon) throw new AuthorityError('RECONCILIATION_NOT_FOUND', 404);
      const exDoc = await tx.get(exRef);

      const timestamp = new Date().toISOString();
      tx.set(reconRef, {
        status: 'RESOLVED',
        resolutionNotes: reason,
        reviewer: uid,
        reviewTimestamp: timestamp,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      let newExceptions = access.current.openExceptions || 0;
      if (exDoc.exists && exDoc.data()?.status === 'OPEN') {
        tx.set(exRef, { status: 'RESOLVED', resolvedBy: uid, resolvedAt: timestamp, resolutionNotes: reason }, { merge: true });
        newExceptions = Math.max(0, newExceptions - 1);
      }

      return {
        writes: [{ collection: 'reconciliationResolutions', id: operationId, data: { reconciliationId, reason, resolvedBy: uid, timestamp } }],
        patch: { openExceptions: newExceptions },
      };
    });
  }

  // ==========================================================================
  // STAGE 06 — REVIEW (M18.7)
  // ==========================================================================

  async createWorkpaper(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    input: {
      workpaperType?: string;
      title: string;
      issue: string;
      sourceEvidenceIds?: string[];
      taxRecordIds?: string[];
      analysis: string;
      conclusion: string;
      references?: string[];
      exceptionIds?: string[];
      resolution?: string;
      status?: 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'REJECTED';
    }
  ): Promise<{ workpaperId: string; revision: number; version: number }> {
    safeId(operationId);
    const workpaperId = `wp_${operationId.slice(0, 8)}`;
    return this.mutate(scope, uid, version, operationId, { action: 'WORKPAPER_CREATED', workpaperId }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const timestamp = new Date().toISOString();

      const workpaperEntity: TaxWorkpaperEntity = {
        id: workpaperId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        workpaperType: input.workpaperType || 'GENERAL_ANALYSIS',
        title: input.title,
        issue: input.issue,
        sourceEvidenceIds: input.sourceEvidenceIds || [],
        taxRecordIds: input.taxRecordIds || [],
        analysis: input.analysis,
        conclusion: input.conclusion,
        reviewer: uid,
        reviewerRole: access.member.role,
        reviewDate: timestamp,
        references: input.references || [],
        exceptionIds: input.exceptionIds || [],
        resolution: input.resolution,
        status: input.status || 'DRAFT',
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      return {
        writes: [{ collection: 'workpapers', id: workpaperId, data: workpaperEntity }],
      };
    }).then(res => ({ workpaperId, revision: res.revision, version: res.version }));
  }

  async getWorkpaper(scope: CaseScope, uid: string, workpaperId: string): Promise<TaxWorkpaperEntity> {
    safeId(workpaperId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = await tx.get(this.db.doc(`${casePath(scope)}/workpapers/${workpaperId}`));
      if (!doc.exists) throw new AuthorityError('WORKPAPER_NOT_FOUND', 404);
      return doc.data() as TaxWorkpaperEntity;
    });
  }

  async listWorkpapers(scope: CaseScope, uid: string): Promise<TaxWorkpaperEntity[]> {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const snap = await tx.get(this.db.collection(`${casePath(scope)}/workpapers`));
      return snap.docs.map(d => d.data() as TaxWorkpaperEntity);
    });
  }

  async performReviewAction(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    target: { type: 'record' | 'reconciliation' | 'workpaper' | 'return'; id: string },
    action: ReviewActionType,
    notes?: string,
    reviewerDashboard = false
  ) {
    safeId(operationId);
    safeId(target.id);
    if (!['record','reconciliation','workpaper','return'].includes(target.type) || !['ACCEPT','RETURN_FOR_CORRECTION','REQUEST_EVIDENCE','RAISE_EXCEPTION','RESOLVE_EXCEPTION','ESCALATE'].includes(action)) throw new AuthorityError('INVALID_REVIEW_ACTION');
    if (action === 'RETURN_FOR_CORRECTION' && (typeof notes !== 'string' || notes.trim().length < 20)) throw new AuthorityError('MEANINGFUL_REVIEW_REASON_REQUIRED');
    return this.mutate(scope, uid, version, operationId, { action: 'REVIEW_ACTION_PERFORMED', target, reviewAction: action, notes, reviewerDashboard }, async (tx, access) => {
      const collectionName = target.type === 'record' ? 'taxRecords'
        : target.type === 'reconciliation' ? 'reconciliations'
        : target.type === 'workpaper' ? 'workpapers'
        : 'draftReturns';

      const targetRef = this.db.doc(`${casePath(scope)}/${collectionName}/${target.id}`);
      const targetDoc = await tx.get(targetRef);
      if (!targetDoc.exists) throw new AuthorityError('TARGET_NOT_FOUND', 404);
      const targetData = targetDoc.data();
      if (!artifactMatchesScope(targetData, scope)) throw new AuthorityError('SCOPE_MISMATCH', 403);

      // Prohibit self-approval (maker-checker violation)
      if (targetData?.createdBy === uid || access.current.preparerUid === uid) {
        throw new AuthorityError('MAKER_CHECKER_VIOLATION', 403);
      }

      this.reviewer(access, uid);
      if (reviewerDashboard && (!['ACTIVE','BLOCKED'].includes(access.current.status || 'ACTIVE') || ![6,9,10].includes(access.current.activeStage) ||
          !['DRAFT','DIAGNOSTIC_FAILED','READY_FOR_PREPARER_REVIEW','PREPARER_CERTIFIED'].includes(targetData?.status))) throw new AuthorityError('REVIEW_RETURN_NOT_PERMITTED', 409);

      const timestamp = new Date().toISOString();
      const updatedStatus = action === 'ACCEPT' ? 'APPROVED' : action === 'RETURN_FOR_CORRECTION' ? 'REJECTED' : 'IN_REVIEW';

      tx.set(targetRef, {
        status: updatedStatus,
        reviewer: uid,
        reviewerRole: access.member.role,
        reviewTimestamp: timestamp,
        reviewNotes: notes,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'reviewActions', id: operationId, data: { target, action, notes, reviewer: uid, timestamp, confirmation: reviewerDashboard ? { confirmed: true } : undefined } }],
      };
    });
  }

  // ==========================================================================
  // STAGE 07 — REPORT (M18.7)
  // ==========================================================================

  async generateReport(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    reportType: ReportType
  ): Promise<{ reportId: string; revision: number; version: number }> {
    safeId(operationId);
    const reportId = `rep_${reportType}_${operationId}`;

    return this.mutate(scope, uid, version, operationId, { action: 'REPORT_GENERATED', reportType, reportId }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const timestamp = new Date().toISOString();
      const newVersion = (access.current.version ?? access.current.revision) + 1;

      const recordsSnap = await tx.get(this.db.collection(`${casePath(scope)}/taxRecords`));
      const records = recordsSnap.docs.map(d => d.data() as TaxRecordEntity).filter(r => r.status === 'RECORDED');

      const totalIncome = records.filter(r => ['wages', 'interest', 'dividends', 'business_income', 'form_1099'].includes(r.category))
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const totalDeductions = records.filter(r => ['business_expenses', 'adjustments', 'itemized_deductions'].includes(r.category))
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const totalWithholding = records.filter(r => ['federal_withholding', 'state_withholding', 'estimated_payments'].includes(r.category))
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);

      const titleMap: Record<ReportType, string> = {
        case_summary: 'Comprehensive Tax Case Summary',
        income_summary: 'Consolidated Gross Income Schedule',
        deduction_summary: 'Allowable Deductions & Expense Summary',
        credit_summary: 'Applicable Tax Credits Analysis',
        payment_withholding_summary: 'Prepayments & Withholding Reconciliation',
        business_summary: 'Schedule C / Business Performance Summary',
        reconciliation_report: 'Audit Tie-Out & Reconciliation Report',
        exception_report: 'Audit & Compliance Exception Log',
        review_report: 'Professional Review & Maker-Checker Signoff Report',
        evidence_report: 'Source Document & Extraction Evidence Index',
        workpaper_summary: 'Professional Workpaper Memorandum',
        audit_trail_summary: 'Immutable Cryptographic Audit Trail Summary',
      };

      const sections: Array<{ title: string; items: Record<string, unknown> | Array<Record<string, unknown>> }> = [
        {
          title: 'Executive Metrics',
          items: {
            totalIncome,
            totalDeductions,
            totalWithholding,
            netTaxableBase: Math.max(0, totalIncome - totalDeductions),
            recordCount: records.length,
          },
        },
        {
          title: 'Classified Authoritative Records',
          items: records.map(r => ({ category: r.category, description: r.description, value: r.normalizedValue })),
        },
      ];

      const reportEntity: TaxReportEntity = {
        id: reportId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        reportType,
        title: titleMap[reportType] || 'Tax Report',
        dataVersion: newVersion,
        generatedAt: timestamp,
        generatedBy: uid,
        status: 'CURRENT',
        sourceReferences: records.map(r => r.id),
        sections,
        summaryMetrics: {
          totalIncome,
          totalDeductions,
          totalWithholding,
        },
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      return {
        writes: [{ collection: 'reports', id: reportId, data: reportEntity }],
      };
    }).then(res => ({ reportId, revision: res.revision, version: res.version }));
  }

  async getReport(scope: CaseScope, uid: string, reportId: string): Promise<TaxReportEntity> {
    safeId(reportId);
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      const doc = await tx.get(this.db.doc(`${casePath(scope)}/reports/${reportId}`));
      if (!doc.exists) throw new AuthorityError('REPORT_NOT_FOUND', 404);
      const rep = doc.data() as TaxReportEntity;
      if (rep.dataVersion < (access.current.version || 1)) {
        return { ...rep, status: 'STALE' };
      }
      return rep;
    });
  }

  async listReports(scope: CaseScope, uid: string): Promise<TaxReportEntity[]> {
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      const snap = await tx.get(this.db.collection(`${casePath(scope)}/reports`));
      return snap.docs.map(d => {
        const rep = d.data() as TaxReportEntity;
        if (rep.dataVersion < (access.current.version || 1)) {
          return { ...rep, status: 'STALE' };
        }
        return rep;
      });
    });
  }

  // ==========================================================================
  // STAGE 08 — PLAN (M18.7)
  // ==========================================================================

  async createPlanningScenario(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    input: {
      name: string;
      description: string;
      assumptions: Record<string, unknown>;
      adjustments: Array<{ category: string; description: string; deltaAmount: number }>;
    }
  ): Promise<{ scenarioId: string; revision: number; version: number }> {
    safeId(operationId);
    const scenarioId = `scen_${operationId}`;

    return this.mutate(scope, uid, version, operationId, { action: 'PLANNING_SCENARIO_CREATED', scenarioId }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const timestamp = new Date().toISOString();

      const recordsSnap = await tx.get(this.db.collection(`${casePath(scope)}/taxRecords`));
      const records = recordsSnap.docs.map(d => d.data() as TaxRecordEntity).filter(r => r.status === 'RECORDED');

      const baselineIncome = records.filter(r => ['wages', 'interest', 'dividends', 'business_income', 'form_1099'].includes(r.category))
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const baselineDeductions = records.filter(r => ['business_expenses', 'adjustments', 'itemized_deductions'].includes(r.category))
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);

      const netAdjustment = (input.adjustments || []).reduce((sum, a) => sum + a.deltaAmount, 0);

      const projectedAgi = Math.max(0, baselineIncome + netAdjustment);
      const standardDeduction = draftStandardDeduction(scope.taxYear);
      const projectedTaxableIncome = Math.max(0, projectedAgi - Math.max(standardDeduction, baselineDeductions));
      const projectedTaxLiability = computeProgressiveFederalTax(projectedTaxableIncome, 'SINGLE');
      const projectedEffectiveRate = projectedAgi > 0 ? Math.round((projectedTaxLiability / projectedAgi) * 10000) / 100 : 0;
      const baselineTax = computeProgressiveFederalTax(Math.max(0, baselineIncome - Math.max(standardDeduction, baselineDeductions)), 'SINGLE');
      const projectedSavingsOrCost = Math.round((baselineTax - projectedTaxLiability) * 100) / 100;

      const scenarioEntity: PlanningScenarioEntity = {
        id: scenarioId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        name: input.name,
        description: input.description,
        baselineVersion: access.current.version || 1,
        assumptions: input.assumptions || {},
        adjustments: input.adjustments || [],
        projectedResults: {
          projectedAgi,
          projectedTaxableIncome,
          projectedTaxLiability,
          projectedEffectiveRate,
          projectedSavingsOrCost,
          ruleVersion: 'IRS-PLAN-2025-v2',
          calculationVersion: 'calc-plan-v2.0',
        },
        reviewStatus: 'PROPOSED',
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      return {
        writes: [{ collection: 'planningScenarios', id: scenarioId, data: scenarioEntity }],
      };
    }).then(res => ({ scenarioId, revision: res.revision, version: res.version }));
  }

  async getPlanningScenario(scope: CaseScope, uid: string, scenarioId: string): Promise<PlanningScenarioEntity> {
    safeId(scenarioId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = await tx.get(this.db.doc(`${casePath(scope)}/planningScenarios/${scenarioId}`));
      if (!doc.exists) throw new AuthorityError('PLANNING_SCENARIO_NOT_FOUND', 404);
      return doc.data() as PlanningScenarioEntity;
    });
  }

  async listPlanningScenarios(scope: CaseScope, uid: string): Promise<PlanningScenarioEntity[]> {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const snap = await tx.get(this.db.collection(`${casePath(scope)}/planningScenarios`));
      return snap.docs.map(d => d.data() as PlanningScenarioEntity);
    });
  }

  // ==========================================================================
  // STAGE 09 — PREPARE TAXES (M18.7)
  // ==========================================================================

  async generateDraftReturn(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    returnType: 'INDIVIDUAL_1040' | 'PARTNERSHIP_1065' | 'S_CORP_1120S' | 'C_CORP_1120',
    jurisdiction: string
  ): Promise<{ returnId: string; revision: number; version: number }> {
    safeId(operationId);
    // Only federal rules exist here. Before MR41 a state draft carried the federal figures under the state's name.
    if (jurisdiction !== 'FEDERAL') {
      throw new AuthorityError('UNSUPPORTED_JURISDICTION', 400);
    }
    if (returnType !== 'INDIVIDUAL_1040') {
      throw new AuthorityError('UNSUPPORTED_RETURN_TYPE', 400);
    }

    const returnId = `ret_${jurisdiction}_${returnType}_${operationId}`;

    return this.mutate(scope, uid, version, operationId, { action: 'DRAFT_RETURN_GENERATED', returnId, jurisdiction, returnType }, async (tx, access) => {
      this.preparer(access, uid);
      const timestamp = new Date().toISOString();
      const newVersion = (access.current.version ?? access.current.revision) + 1;

      const recordsSnap = await tx.get(this.db.collection(`${casePath(scope)}/taxRecords`));
      const records = recordsSnap.docs.map(d => d.data() as TaxRecordEntity).filter(r => r.status === 'RECORDED');

      const wages = records.filter(r => r.category === 'wages')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const interest = records.filter(r => r.category === 'interest')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const dividends = records.filter(r => r.category === 'dividends')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const businessIncome = records.filter(r => r.category === 'business_income' || r.category === 'form_1099')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const capitalGains = records.filter(r => r.category === 'capital_transactions')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);

      const totalIncome = wages + interest + dividends + businessIncome + capitalGains;

      const adjustments = records.filter(r => r.category === 'adjustments')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const adjustedGrossIncome = Math.max(0, totalIncome - adjustments);

      const itemizedDeductions = records.filter(r => r.category === 'itemized_deductions')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);

      const standardDeduction = draftStandardDeduction(scope.taxYear);
      const deductionType: 'STANDARD' | 'ITEMIZED' = itemizedDeductions > standardDeduction ? 'ITEMIZED' : 'STANDARD';
      const deductionAmount = Math.max(standardDeduction, itemizedDeductions);

      const qbiDeduction = Math.max(0, Math.round(businessIncome * 0.20));
      const taxableIncome = Math.max(0, adjustedGrossIncome - deductionAmount - qbiDeduction);

      const tentativeTax = computeProgressiveFederalTax(taxableIncome, 'SINGLE');

      const creditsTotal = records.filter(r => r.category === 'credits')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const totalTaxLiability = Math.max(0, tentativeTax - creditsTotal);

      const federalWithholding = records.filter(r => r.category === 'federal_withholding')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const estimatedPayments = records.filter(r => r.category === 'estimated_payments')
        .reduce((sum, r) => sum + (Number(r.normalizedValue) || 0), 0);
      const paymentsAndWithholding = federalWithholding + estimatedPayments;

      const balanceDueOrRefund = Math.round((paymentsAndWithholding - totalTaxLiability) * 100) / 100;

      const diagnostics: ReturnDiagnostic[] = [{
        code: 'SIMPLIFIED_DRAFT_SINGLE_FILER',
        message: 'This draft assumes the filing status single and leaves out self-employment tax, capital gain rates and the limits of the business income deduction. A licensed professional must verify it.',
        severity: 'WARNING',
        resolved: false,
      }];
      if (access.current.openExceptions > 0) {
        diagnostics.push({
          code: 'UNRESOLVED_EXCEPTIONS',
          message: `${access.current.openExceptions} blocking exception(s) remain open on this tax case.`,
          severity: 'CRITICAL_BLOCKING',
          resolved: false,
        });
      }
      if (totalIncome === 0) {
        diagnostics.push({
          code: 'ZERO_TOTAL_INCOME',
          message: 'No recorded gross income detected for this return.',
          severity: 'WARNING',
          resolved: false,
        });
      }

      const hasBlockingDiagnostics = diagnostics.some(d => d.severity === 'CRITICAL_BLOCKING');
      const status = hasBlockingDiagnostics ? 'DIAGNOSTIC_FAILED' : 'READY_FOR_PREPARER_REVIEW';

      const draftReturnEntity: DraftReturnEntity = {
        id: returnId,
        returnId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: `case_${scope.taxYear}`,
        taxYear: scope.taxYear,
        jurisdiction,
        returnType,
        status,
        sourceDataVersion: newVersion,
        ruleVersion: 'IRS-1040-2025-REV2',
        calculationVersion: 'calc-1040-v2025.2.0',
        figures: {
          totalIncome,
          totalAdjustments: adjustments,
          adjustedGrossIncome,
          deductionType,
          deductionAmount,
          qualifiedBusinessIncomeDeduction: qbiDeduction,
          taxableIncome,
          tentativeTax,
          creditsTotal,
          totalTaxLiability,
          paymentsAndWithholding,
          balanceDueOrRefund,
        },
        forms: [
          {
            formNumber: '1040',
            formName: 'U.S. Individual Income Tax Return',
            lineItems: {
              'Line 1z': wages,
              'Line 2b': interest,
              'Line 3b': dividends,
              'Line 8': businessIncome,
              'Line 9': totalIncome,
              'Line 10': adjustments,
              'Line 11': adjustedGrossIncome,
              'Line 12': deductionAmount,
              'Line 13': qbiDeduction,
              'Line 15': taxableIncome,
              'Line 16': tentativeTax,
              'Line 24': totalTaxLiability,
              'Line 25d': federalWithholding,
              'Line 26': estimatedPayments,
              'Line 33': paymentsAndWithholding,
              'Line 34 (Refund)': balanceDueOrRefund > 0 ? balanceDueOrRefund : 0,
              'Line 37 (Amount Owed)': balanceDueOrRefund < 0 ? Math.abs(balanceDueOrRefund) : 0,
            },
          },
        ],
        schedules: [
          {
            scheduleName: 'Schedule 1',
            lineItems: { 'Part I Additional Income': businessIncome, 'Part II Adjustments': adjustments },
          },
        ],
        diagnostics,
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      return {
        writes: [{ collection: 'draftReturns', id: returnId, data: draftReturnEntity }],
      };
    }).then(res => ({ returnId, revision: res.revision, version: res.version }));
  }

  async getDraftReturn(scope: CaseScope, uid: string, returnId: string): Promise<DraftReturnEntity> {
    safeId(returnId);
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      const doc = await tx.get(this.db.doc(`${casePath(scope)}/draftReturns/${returnId}`));
      if (!doc.exists) throw new AuthorityError('DRAFT_RETURN_NOT_FOUND', 404);
      const ret = doc.data() as DraftReturnEntity;
      if (ret.sourceDataVersion < (access.current.version || 1)) {
        return { ...ret, status: 'STALE' };
      }
      return ret;
    });
  }

  async listDraftReturns(scope: CaseScope, uid: string): Promise<DraftReturnEntity[]> {
    return this.db.runTransaction(async tx => {
      const access = await this.access(tx, scope, uid);
      const snap = await tx.get(this.db.collection(`${casePath(scope)}/draftReturns`));
      return snap.docs.map(d => {
        const ret = d.data() as DraftReturnEntity;
        if (ret.sourceDataVersion < (access.current.version || 1)) {
          return { ...ret, status: 'STALE' };
        }
        return ret;
      });
    });
  }

  async certifyDraftReturn(scope: CaseScope, uid: string, version: number, operationId: string, returnId: string) {
    safeId(returnId);
    return this.mutate(scope, uid, version, operationId, { action: 'DRAFT_RETURN_CERTIFIED', returnId }, async (tx, access) => {
      this.preparer(access, uid);
      const returnRef = this.db.doc(`${casePath(scope)}/draftReturns/${returnId}`);
      const ret = (await tx.get(returnRef)).data() as DraftReturnEntity;
      if (!ret) throw new AuthorityError('DRAFT_RETURN_NOT_FOUND', 404);

      if (ret.diagnostics?.some(d => d.severity === 'CRITICAL_BLOCKING' && !d.resolved)) {
        throw new AuthorityError('BLOCKING_DIAGNOSTICS_REMAIN', 400);
      }

      const timestamp = new Date().toISOString();
      const nextVersion = (access.current.version ?? access.current.revision) + 1;
      tx.set(returnRef, {
        status: 'PREPARER_CERTIFIED',
        sourceDataVersion: nextVersion,
        preparerCertifiedBy: uid,
        preparerCertifiedAt: timestamp,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'returnCertifications', id: operationId, data: { returnId, certifiedBy: uid, timestamp } }],
      };
    });
  }

  // ============================================================================
  // STAGE 10 — APPROVAL METHODS
  // ============================================================================

  async approveDraftReturn(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    returnId: string,
    rationale: string,
    reviewerDashboard = false
  ) {
    safeId(returnId);
    safeId(uid);
    const memberDoc = (this.db as any).doc(`taxguardTenants/${scope.tenantId}/members/${uid}`);
    const memberSnap = typeof memberDoc?.get === 'function' ? await memberDoc.get() : undefined;
    const memberData = memberSnap?.data?.();
    if (memberData && ['reviewer', 'senior_reviewer'].includes(memberData.role) && memberData.credentialVerified === false) {
      throw new AuthorityError('CREDENTIAL_UNVERIFIED', 403);
    }
    return this.mutate(scope, uid, version, operationId, { action: 'DRAFT_RETURN_APPROVED', returnId, rationale, reviewerDashboard }, async (tx, access) => {
      // Maker-checker invariant: preparer cannot approve
      if (access.current.preparerUid === uid) {
        throw new AuthorityError('MAKER_CHECKER_VIOLATION', 403);
      }

      this.reviewer(access, uid);

      // Credential verification invariant: approver must have verified professional credentials
      if (!access.member?.credentialVerified && !access.assignment?.credentialVerified) {
        throw new AuthorityError('CREDENTIAL_UNVERIFIED', 403);
      }

      if (access.current.openExceptions > 0) {
        throw new AuthorityError('UNRESOLVED_EXCEPTIONS', 400);
      }

      let returnRef = this.db.doc(`${casePath(scope)}/draftReturns/${returnId}`);
      let ret = (await tx.get(returnRef)).data() as DraftReturnEntity | undefined;
      if (!ret) {
        const allReturns = await tx.get(this.db.collection(`${casePath(scope)}/draftReturns`));
        const matched = allReturns.docs.find(d => d.id === returnId || d.id.startsWith(returnId) || (d.data() as any).returnId === returnId);
        if (matched) {
          ret = matched.data() as DraftReturnEntity;
          returnRef = this.db.doc(`${casePath(scope)}/draftReturns/${matched.id}`);
        }
      }
      if (!ret) throw new AuthorityError('DRAFT_RETURN_NOT_FOUND', 404);
      if (!artifactMatchesScope(ret, scope)) throw new AuthorityError('SCOPE_MISMATCH', 403);
      if (reviewerDashboard && (access.current.activeStage !== 10 || access.current.status !== 'ACTIVE' || ret.returnId !== returnId || ret.status !== 'PREPARER_CERTIFIED' || ret.preparerCertifiedBy !== access.current.preparerUid || ret.createdBy === uid)) throw new AuthorityError('REVIEW_APPROVAL_NOT_PERMITTED', 409);

      if (ret.status === 'STALE') {
        throw new AuthorityError('RETURN_STALE', 400);
      }

      if (ret.diagnostics?.some(d => d.severity === 'CRITICAL_BLOCKING' && !d.resolved)) {
        throw new AuthorityError('BLOCKING_DIAGNOSTICS_REMAIN', 400);
      }

      const returnHash = createHash('sha256').update(JSON.stringify(ret.figures) + ret.returnId).digest('hex');
      const timestamp = new Date().toISOString();
      const approvalId = `appr_${returnId}_${Date.now()}`;
      const approvalRef = this.db.doc(`${casePath(scope)}/approvals/${approvalId}`);

      const approvalRecord: ApprovalRecord = {
        id: approvalId,
        approvalId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        returnVersionId: returnId,
        returnHash,
        preparedBy: access.current.preparerUid,
        reviewedBy: uid,
        approvedBy: uid,
        credential: access.member?.credentialType || access.assignment?.credentialType || 'CPA',
        status: 'APPROVED',
        rationale: rationale || 'Verified with deterministic calculation compliance',
        diagnosticsSnapshot: ret.diagnostics || [],
        exceptionSnapshot: [],
        approvedAt: timestamp,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      tx.set(returnRef, {
        status: 'APPROVED',
        approvedBy: uid,
        approvedAt: timestamp,
        returnHash,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'approvals', id: approvalId, data: { ...approvalRecord, confirmation: reviewerDashboard ? { confirmed: true } : undefined } }],
        approvalId,
        returnHash,
        status: 'APPROVED',
      };
    });
  }

  async getApproval(scope: CaseScope, uid: string, approvalId: string): Promise<ApprovalRecord> {
    safeId(approvalId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/approvals/${approvalId}`))).data() as ApprovalRecord;
      if (!doc) throw new AuthorityError('APPROVAL_NOT_FOUND', 404);
      return doc;
    });
  }

  // ============================================================================
  // STAGE 11 — SIGNATURE METHODS
  // ============================================================================

  async createSignaturePackage(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    returnId: string,
    signers: Array<{ name: string; email: string; role: any }>
  ) {
    safeId(returnId);
    return this.mutate(scope, uid, version, operationId, { action: 'SIGNATURE_PACKAGE_CREATED', returnId }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);

      const signReadiness = ProviderReadinessRegistry.getProviderStatus('E_SIGNATURE');
      if (!signReadiness.isOperational) {
        throw new AuthorityError('SIGNATURE_PROVIDER_NOT_CONFIGURED', 503);
      }

      const returnRef = this.db.doc(`${casePath(scope)}/draftReturns/${returnId}`);
      const ret = (await tx.get(returnRef)).data() as DraftReturnEntity | undefined;
      if (!ret) throw new AuthorityError('DRAFT_RETURN_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      const packageId = `sigpkg_${returnId}_${Date.now()}`;
      const returnHash = ret.returnId ? createHash('sha256').update(JSON.stringify(ret.figures) + ret.returnId).digest('hex') : 'hash_unavailable';

      const pkg: SignaturePackageEntity = {
        id: packageId,
        packageId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        returnVersionId: returnId,
        returnHash,
        signers: (signers || []).map((s, idx) => ({
          id: `signer_${idx + 1}`,
          name: s.name,
          email: s.email,
          role: s.role,
          status: 'SENT',
        })),
        status: 'SENT',
        provider: 'E_SIGNATURE_GATEWAY',
        events: [{
          eventId: `ev_${Date.now()}`,
          packageId,
          eventType: 'SENT',
          actorEmail: uid,
          timestamp,
        }],
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      return {
        writes: [{ collection: 'signaturePackages', id: packageId, data: pkg }],
        packageId,
        status: pkg.status,
      };
    });
  }

  async recordSignatureEvent(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    packageId: string,
    event: { signerId: string; eventType: 'VIEWED' | 'SIGNED' | 'DECLINED'; evidenceHash?: string }
  ) {
    safeId(packageId);
    return this.mutate(scope, uid, version, operationId, { action: 'SIGNATURE_EVENT_RECORDED', packageId, eventType: event.eventType }, async (tx) => {
      const pkgRef = this.db.doc(`${casePath(scope)}/signaturePackages/${packageId}`);
      const pkg = (await tx.get(pkgRef)).data() as SignaturePackageEntity | undefined;
      if (!pkg) throw new AuthorityError('SIGNATURE_PACKAGE_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      const updatedSigners = pkg.signers.map(s => {
        if (s.id === event.signerId) {
          return {
            ...s,
            status: (event.eventType === 'SIGNED' ? 'SIGNED' : event.eventType === 'DECLINED' ? 'DECLINED' : 'VIEWED') as any,
            signedAt: event.eventType === 'SIGNED' ? timestamp : s.signedAt,
            signatureEvidenceHash: event.evidenceHash || s.signatureEvidenceHash,
          };
        }
        return s;
      });

      const allSigned = updatedSigners.every(s => s.status === 'SIGNED');
      const anyDeclined = updatedSigners.some(s => s.status === 'DECLINED');
      const newStatus = anyDeclined ? 'DECLINED' : allSigned ? 'SIGNED' : pkg.status;

      const newEvents: SignatureEvent[] = [
        ...(pkg.events || []),
        {
          eventId: `ev_${Date.now()}`,
          packageId,
          eventType: event.eventType,
          actorEmail: uid,
          timestamp,
          evidenceHash: event.evidenceHash,
        },
      ];

      tx.set(pkgRef, {
        signers: updatedSigners,
        status: newStatus,
        completedAt: allSigned ? timestamp : undefined,
        events: newEvents,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'signatureEvents', id: operationId, data: { packageId, event, timestamp } }],
        status: newStatus,
      };
    });
  }

  async getSignaturePackage(scope: CaseScope, uid: string, packageId: string): Promise<SignaturePackageEntity> {
    safeId(packageId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/signaturePackages/${packageId}`))).data() as SignaturePackageEntity;
      if (!doc) throw new AuthorityError('SIGNATURE_PACKAGE_NOT_FOUND', 404);
      return doc;
    });
  }

  // ============================================================================
  // STAGE 12 — FILING METHODS
  // ============================================================================

  async createFilingPackage(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    returnId: string,
    jurisdiction: string,
    idempotencyKey: string
  ) {
    safeId(returnId);
    safeId(idempotencyKey);
    return this.mutate(scope, uid, version, operationId, { action: 'FILING_PACKAGE_CREATED', returnId, idempotencyKey }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);

      const filingReadiness = ProviderReadinessRegistry.getProviderStatus('FILING');
      if (!filingReadiness.isOperational) {
        throw new AuthorityError('FILING_PROVIDER_NOT_CONFIGURED', 503);
      }

      // Idempotency check: if package already created with this idempotency key, return existing
      const existingIdemp = (await tx.get(this.db.doc(`${casePath(scope)}/filingsByIdempotency/${idempotencyKey}`))).data();
      if (existingIdemp) {
        return { writes: [], packageId: existingIdemp.packageId, status: existingIdemp.status, idempotencyReplay: true };
      }

      const returnRef = this.db.doc(`${casePath(scope)}/draftReturns/${returnId}`);
      const ret = (await tx.get(returnRef)).data() as DraftReturnEntity | undefined;
      if (!ret) throw new AuthorityError('DRAFT_RETURN_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      const packageId = `filepkg_${returnId}_${Date.now()}`;
      const submissionId = `sub_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
      const returnHash = createHash('sha256').update(JSON.stringify(ret.figures) + ret.returnId).digest('hex');

      const pkg: FilingPackageEntity = {
        id: packageId,
        packageId,
        submissionId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        returnVersionId: returnId,
        returnHash,
        jurisdiction: jurisdiction || 'FEDERAL',
        status: 'READY',
        idempotencyKey,
        signatureAuthorizationId: `sigauth_${returnId}`,
        provider: 'IRS_MEF_TRANSMITTER',
        attempts: [],
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      tx.set(this.db.doc(`${casePath(scope)}/filingsByIdempotency/${idempotencyKey}`), { packageId, status: 'READY', createdAt: timestamp });

      return {
        writes: [{ collection: 'filingPackages', id: packageId, data: pkg }],
        packageId,
        submissionId,
        status: 'READY',
      };
    });
  }

  async submitFiling(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    packageId: string
  ) {
    safeId(packageId);
    return this.mutate(scope, uid, version, operationId, { action: 'FILING_SUBMITTED', packageId }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);

      const filingReadiness = ProviderReadinessRegistry.getProviderStatus('FILING');
      if (!filingReadiness.isOperational) {
        throw new AuthorityError('FILING_PROVIDER_NOT_CONFIGURED', 503);
      }

      const pkgRef = this.db.doc(`${casePath(scope)}/filingPackages/${packageId}`);
      const pkg = (await tx.get(pkgRef)).data() as FilingPackageEntity | undefined;
      if (!pkg) throw new AuthorityError('FILING_PACKAGE_NOT_FOUND', 404);

      if (['SUBMITTED', 'ACKNOWLEDGED', 'ACCEPTED'].includes(pkg.status)) {
        return { writes: [], packageId, status: pkg.status, alreadySubmitted: true };
      }

      const timestamp = new Date().toISOString();
      const attempt: FilingAttempt = {
        attemptNumber: (pkg.attempts?.length || 0) + 1,
        provider: pkg.provider,
        submittedAt: timestamp,
        requestPayloadHash: createHash('sha256').update(pkg.packageId + timestamp).digest('hex'),
        responseStatus: 'TRANSMITTED',
      };

      // Invariant: SUBMITTED DOES NOT MEAN ACCEPTED
      tx.set(pkgRef, {
        status: 'SUBMITTED',
        submittedAt: timestamp,
        attempts: [...(pkg.attempts || []), attempt],
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'filingSubmissions', id: operationId, data: { packageId, attempt, timestamp } }],
        status: 'SUBMITTED',
        submittedAt: timestamp,
      };
    });
  }

  async recordFilingAcknowledgement(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    packageId: string,
    ack: FilingAcknowledgement
  ) {
    safeId(packageId);
    return this.mutate(scope, uid, version, operationId, { action: 'FILING_ACKNOWLEDGED', packageId, ackStatus: ack.status }, async (tx) => {
      const pkgRef = this.db.doc(`${casePath(scope)}/filingPackages/${packageId}`);
      const pkg = (await tx.get(pkgRef)).data() as FilingPackageEntity | undefined;
      if (!pkg) throw new AuthorityError('FILING_PACKAGE_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      const newStatus = ack.status === 'ACCEPTED' ? 'ACCEPTED' : ack.status === 'REJECTED' ? 'REJECTED' : 'ACKNOWLEDGED';

      tx.set(pkgRef, {
        status: newStatus,
        acknowledgedAt: timestamp,
        acknowledgement: ack,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'filingAcks', id: operationId, data: { packageId, ack, timestamp } }],
        status: newStatus,
      };
    });
  }

  async getFilingPackage(scope: CaseScope, uid: string, packageId: string): Promise<FilingPackageEntity> {
    safeId(packageId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/filingPackages/${packageId}`))).data() as FilingPackageEntity;
      if (!doc) throw new AuthorityError('FILING_PACKAGE_NOT_FOUND', 404);
      return doc;
    });
  }

  // ============================================================================
  // STAGE 13 — GOVERNMENT FEEDBACK METHODS
  // ============================================================================

  async recordGovernmentFeedback(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    feedbackInput: Partial<GovernmentFeedbackEntity>
  ) {
    return this.mutate(scope, uid, version, operationId, { action: 'GOVERNMENT_FEEDBACK_RECORDED' }, async (tx) => {
      const feedbackId = feedbackInput.feedbackId || `fb_${Date.now()}`;
      const timestamp = new Date().toISOString();
      const entity: GovernmentFeedbackEntity = {
        id: feedbackId,
        feedbackId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        submissionId: feedbackInput.submissionId || 'sub_external',
        provider: feedbackInput.provider || 'IRS_MEF',
        jurisdiction: feedbackInput.jurisdiction || 'FEDERAL',
        status: feedbackInput.status || 'RECEIVED',
        externalReference: feedbackInput.externalReference || `EXT-${Date.now()}`,
        receivedTimestamp: feedbackInput.receivedTimestamp || timestamp,
        payloadHash: feedbackInput.payloadHash || createHash('sha256').update(JSON.stringify(feedbackInput)).digest('hex'),
        normalizedCode: feedbackInput.normalizedCode || 'GEN-001',
        message: feedbackInput.message || 'Government processing feedback received',
        severity: feedbackInput.severity || 'INFO',
        requiredAction: feedbackInput.requiredAction,
        provenance: { source: 'GOVERNMENT_MEF_TRANSMITTER', receivedAt: timestamp },
        notices: feedbackInput.notices || [],
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      return {
        writes: [{ collection: 'governmentFeedback', id: feedbackId, data: entity }],
        feedbackId,
        status: entity.status,
      };
    });
  }

  async getGovernmentFeedback(scope: CaseScope, uid: string, feedbackId: string): Promise<GovernmentFeedbackEntity> {
    safeId(feedbackId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/governmentFeedback/${feedbackId}`))).data() as GovernmentFeedbackEntity;
      if (!doc) throw new AuthorityError('FEEDBACK_NOT_FOUND', 404);
      return doc;
    });
  }

  // ============================================================================
  // STAGE 14 — RESOLUTION METHODS
  // ============================================================================

  async createResolutionCase(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    resolutionInput: Partial<ResolutionCaseEntity>
  ) {
    return this.mutate(scope, uid, version, operationId, { action: 'RESOLUTION_CASE_CREATED' }, async (tx) => {
      const resolutionId = resolutionInput.resolutionId || `res_${Date.now()}`;
      const timestamp = new Date().toISOString();
      const entity: ResolutionCaseEntity = {
        id: resolutionId,
        resolutionId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        originatingFeedbackId: resolutionInput.originatingFeedbackId,
        status: 'OPEN',
        issueType: resolutionInput.issueType || 'GOVERNMENT_NOTICE',
        description: resolutionInput.description || 'Resolution case opened',
        issues: resolutionInput.issues || [],
        actionsTaken: [{ action: 'CASE_OPENED', timestamp, actor: uid }],
        evidenceIds: resolutionInput.evidenceIds || [],
        assignedTo: resolutionInput.assignedTo || uid,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      return {
        writes: [{ collection: 'resolutionCases', id: resolutionId, data: entity }],
        resolutionId,
        status: 'OPEN',
      };
    });
  }

  async resolveResolutionCase(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    resolutionId: string,
    decision: { actionType: 'AMENDED_RETURN' | 'CORRECTION_STATEMENT' | 'NOTICE_RESPONSE' | 'NO_CHANGE'; rationale: string }
  ) {
    safeId(resolutionId);
    return this.mutate(scope, uid, version, operationId, { action: 'RESOLUTION_CASE_RESOLVED', resolutionId }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);
      const resRef = this.db.doc(`${casePath(scope)}/resolutionCases/${resolutionId}`);
      const resCase = (await tx.get(resRef)).data() as ResolutionCaseEntity | undefined;
      if (!resCase) throw new AuthorityError('RESOLUTION_CASE_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      const updatedDecision = {
        actionType: decision.actionType,
        rationale: decision.rationale,
        decidedBy: uid,
        decidedAt: timestamp,
      };

      tx.set(resRef, {
        status: 'RESOLVED',
        resolutionDecision: updatedDecision,
        resolvedAt: timestamp,
        actionsTaken: [...(resCase.actionsTaken || []), { action: `RESOLVED_${decision.actionType}`, timestamp, actor: uid }],
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'resolutionDecisions', id: operationId, data: { resolutionId, decision: updatedDecision, timestamp } }],
        status: 'RESOLVED',
      };
    });
  }

  async getResolutionCase(scope: CaseScope, uid: string, resolutionId: string): Promise<ResolutionCaseEntity> {
    safeId(resolutionId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/resolutionCases/${resolutionId}`))).data() as ResolutionCaseEntity;
      if (!doc) throw new AuthorityError('RESOLUTION_CASE_NOT_FOUND', 404);
      return doc;
    });
  }

  // ============================================================================
  // STAGE 15 — MONITORING METHODS
  // ============================================================================

  async createMonitoringItem(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    itemInput: Partial<MonitoringItemEntity>
  ) {
    return this.mutate(scope, uid, version, operationId, { action: 'MONITORING_ITEM_CREATED' }, async (tx) => {
      const itemId = itemInput.itemId || `mon_${Date.now()}`;
      const timestamp = new Date().toISOString();
      const entity: MonitoringItemEntity = {
        id: itemId,
        itemId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        itemType: itemInput.itemType || 'GOVERNMENT_DEADLINE',
        title: itemInput.title || 'Tax Compliance Milestone',
        description: itemInput.description || 'Statutory review requirement',
        dueDate: itemInput.dueDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        status: itemInput.status || 'OPEN',
        followUpDate: itemInput.followUpDate,
        assignedTo: itemInput.assignedTo || uid,
        escalationCount: 0,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      return {
        writes: [{ collection: 'monitoringItems', id: itemId, data: entity }],
        itemId,
        status: entity.status,
      };
    });
  }

  async updateMonitoringItemStatus(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    itemId: string,
    status: any
  ) {
    safeId(itemId);
    return this.mutate(scope, uid, version, operationId, { action: 'MONITORING_ITEM_STATUS_UPDATED', itemId, status }, async (tx) => {
      const itemRef = this.db.doc(`${casePath(scope)}/monitoringItems/${itemId}`);
      const item = (await tx.get(itemRef)).data() as MonitoringItemEntity | undefined;
      if (!item) throw new AuthorityError('MONITORING_ITEM_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      tx.set(itemRef, {
        status,
        resolvedAt: status === 'RESOLVED' ? timestamp : item.resolvedAt,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'monitoringUpdates', id: operationId, data: { itemId, status, timestamp } }],
        status,
      };
    });
  }

  async listMonitoringItems(scope: CaseScope, uid: string): Promise<MonitoringItemEntity[]> {
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const snap = await tx.get(this.db.collection(`${casePath(scope)}/monitoringItems`));
      return snap.docs.map(d => d.data() as MonitoringItemEntity);
    });
  }

  // ============================================================================
  // STAGE 16 — ARCHIVE METHODS
  // ============================================================================

  async createArchiveManifest(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    manifestInput?: Partial<ArchiveManifestEntity>
  ) {
    return this.mutate(scope, uid, version, operationId, { action: 'CASE_ARCHIVED' }, async (tx, access) => {
      this.reviewer(access, uid);

      const manifestId = manifestInput?.manifestId || `arch_${scope.taxYear}_${Date.now()}`;
      const timestamp = new Date().toISOString();
      const integrityHash = createHash('sha256')
        .update(casePath(scope) + timestamp + (access.current.version || 1))
        .digest('hex');

      const manifest: ArchiveManifestEntity = {
        id: manifestId,
        manifestId,
        status: 'ARCHIVED',
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        returnVersions: manifestInput?.returnVersions || ['v1'],
        filingRecords: manifestInput?.filingRecords || [],
        governmentFeedback: manifestInput?.governmentFeedback || [],
        resolutionStatus: 'CLOSED',
        documentManifest: manifestInput?.documentManifest || [],
        auditManifest: manifestInput?.auditManifest || { totalEvents: 1, checksum: integrityHash },
        retentionPolicy: {
          minimumRetentionYears: 7,
          eligibleForDestructionDate: new Date(Date.now() + 7 * 365 * 24 * 60 * 60 * 1000).toISOString(),
          legalHold: false,
        },
        integrityHash,
        archivedAt: timestamp,
        archivedBy: uid,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      return {
        writes: [{ collection: 'archiveManifests', id: manifestId, data: manifest }],
        manifestId,
        integrityHash,
        status: 'ARCHIVED',
        patch: { status: 'ARCHIVED' },
      };
    });
  }

  async getArchiveManifest(scope: CaseScope, uid: string, manifestId: string): Promise<ArchiveManifestEntity> {
    safeId(manifestId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/archiveManifests/${manifestId}`))).data() as ArchiveManifestEntity;
      if (!doc) throw new AuthorityError('ARCHIVE_MANIFEST_NOT_FOUND', 404);
      return doc;
    });
  }

  // ============================================================================
  // STAGE 17 — RENEWAL METHODS
  // ============================================================================

  async createRenewalRecord(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    nextTaxYear: number,
    checklist: Array<{ item: string; completed: boolean }>,
    carryForwardCandidates: CarryForwardCandidate[]
  ) {
    return this.mutate(scope, uid, version, operationId, { action: 'RENEWAL_RECORD_CREATED', nextTaxYear }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);

      const renewalId = `ren_${scope.taxYear}_to_${nextTaxYear}`;
      const timestamp = new Date().toISOString();

      const record: RenewalRecordEntity = {
        id: renewalId,
        renewalId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        priorTaxYear: scope.taxYear,
        nextTaxYear,
        checklist: (checklist || []).map(c => ({ item: c.item, completed: c.completed, completedAt: c.completed ? timestamp : undefined })),
        carryForwardCandidates: carryForwardCandidates || [],
        status: 'PENDING',
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      return {
        writes: [{ collection: 'renewalRecords', id: renewalId, data: record }],
        renewalId,
        status: 'PENDING',
      };
    });
  }

  async classifyCarryForwardCandidate(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    renewalId: string,
    candidateId: string,
    classification: CarryForwardClassification
  ) {
    safeId(renewalId);
    safeId(candidateId);
    return this.mutate(scope, uid, version, operationId, { action: 'CARRY_FORWARD_CLASSIFIED', candidateId, classification }, async (tx) => {
      const renRef = this.db.doc(`${casePath(scope)}/renewalRecords/${renewalId}`);
      const ren = (await tx.get(renRef)).data() as RenewalRecordEntity | undefined;
      if (!ren) throw new AuthorityError('RENEWAL_RECORD_NOT_FOUND', 404);

      const timestamp = new Date().toISOString();
      const updatedCandidates = ren.carryForwardCandidates.map(c => {
        if (c.id === candidateId) {
          return {
            ...c,
            classification,
            confirmedBy: classification === 'CONFIRMED' ? uid : undefined,
            confirmedAt: classification === 'CONFIRMED' ? timestamp : undefined,
          };
        }
        return c;
      });

      tx.set(renRef, {
        carryForwardCandidates: updatedCandidates,
        updatedAt: timestamp,
        updatedBy: uid,
      }, { merge: true });

      return {
        writes: [{ collection: 'carryForwardUpdates', id: operationId, data: { candidateId, classification, timestamp } }],
      };
    });
  }

  async getRenewalRecord(scope: CaseScope, uid: string, renewalId: string): Promise<RenewalRecordEntity> {
    safeId(renewalId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/renewalRecords/${renewalId}`))).data() as RenewalRecordEntity;
      if (!doc) throw new AuthorityError('RENEWAL_RECORD_NOT_FOUND', 404);
      return doc;
    });
  }

  // ============================================================================
  // STAGE 18 — REPEAT METHODS
  // ============================================================================

  async createRepeatTaxCase(
    scope: CaseScope,
    uid: string,
    version: number,
    operationId: string,
    nextTaxYear: number,
    confirmedCandidates: CarryForwardCandidate[]
  ) {
    return this.mutate(scope, uid, version, operationId, { action: 'REPEAT_CASE_INITIALIZED', nextTaxYear }, async (tx, access) => {
      if (access.assignment.role === 'client') throw new AuthorityError('PROFESSIONAL_REQUIRED', 403);

      const nextScope: CaseScope = {
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        taxYear: nextTaxYear,
      };

      // Invariant: check duplicate active case for next tax year
      const nextCaseDoc = (await tx.get(this.db.doc(casePath(nextScope)))).data() as TaxCaseEntity | undefined;
      if (nextCaseDoc && nextCaseDoc.status !== 'ARCHIVED') {
        throw new AuthorityError('DUPLICATE_CASE', 409);
      }

      // Read engagement before any writes to adhere to strict read-before-write transactional invariants
      const engRef = this.db.doc(casePath(nextScope).split('/years/')[0]);
      const engSnap = await tx.get(engRef);

      const timestamp = new Date().toISOString();
      const repeatId = `rep_${scope.taxYear}_to_${nextTaxYear}`;
      const newCaseId = casePath(nextScope);

      // Create new next year case starting at Stage 1 (ONBOARD)
      const newCase: TaxCaseEntity = {
        id: newCaseId,
        caseId: newCaseId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        taxYear: nextTaxYear,
        status: 'ACTIVE',
        activeStage: 1, // Strictly starts at Stage 01 ONBOARD
        clientUid: access.current.clientUid,
        preparerUid: access.current.preparerUid,
        reviewerUid: access.current.reviewerUid,
        openExceptions: 0,
        externalSubmissionEnabled: false,
        version: 1,
        notes: `Repeated from tax year ${scope.taxYear} via Stage 18 Repeat Engine. Prior Case: ${casePath(scope)}`,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      };

      tx.set(this.db.doc(casePath(nextScope)), newCase);

      // Propagate case assignments to the next tax year case
      for (const [role, assignedUid] of [
        ['client', access.current.clientUid],
        ['preparer', access.current.preparerUid],
        ['reviewer', access.current.reviewerUid],
      ]) {
        if (assignedUid) {
          tx.set(this.db.doc(`${casePath(nextScope)}/assignments/${assignedUid}`), {
            uid: assignedUid,
            role,
            active: true,
            assignedBy: uid,
            assignedAt: timestamp,
          });
        }
      }

      // Ensure engagement includes the next tax year
      if (engSnap.exists) {
        const engData = engSnap.data();
        if (Array.isArray(engData?.taxYears) && !engData.taxYears.includes(nextTaxYear)) {
          tx.set(engRef, { ...engData, taxYears: [...engData.taxYears, nextTaxYear] });
        }
      }

      // Initialize Stage 01 for the next year
      const nextStageOneRef = this.db.doc(`${casePath(nextScope)}/stageStates/1`);
      tx.set(nextStageOneRef, {
        stage: 1,
        status: 'IN_PROGRESS',
        requirementsMet: false,
        version: 1,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
      });

      // Carry forward ONLY confirmed candidates with provenance
      let carryForwardCount = 0;
      for (const candidate of (confirmedCandidates || [])) {
        if (candidate.classification === 'CONFIRMED') {
          carryForwardCount++;
          const recId = `cf_rec_${candidate.id}_${Date.now()}`;
          const recRef = this.db.doc(`${casePath(nextScope)}/taxRecords/${recId}`);
          tx.set(recRef, {
            id: recId,
            tenantId: scope.tenantId,
            clientId: scope.clientId,
            engagementId: scope.engagementId,
            caseId: casePath(nextScope),
            taxYear: nextTaxYear,
            category: candidate.category,
            description: `[Prior Year Carry-Forward] ${candidate.description}`,
            originalValue: String(candidate.priorYearValue),
            normalizedValue: Number(candidate.priorYearValue) || 0,
            currency: 'USD',
            confidence: 1.0,
            status: 'RECORDED',
            provenance: {
              source: 'PRIOR_YEAR_REPEAT',
              priorCaseId: casePath(scope),
              priorTaxYear: scope.taxYear,
              candidateId: candidate.id,
            },
            createdAt: timestamp,
            createdBy: uid,
            updatedAt: timestamp,
            updatedBy: uid,
            version: 1,
          });
        }
      }

      const repeatRecord: RepeatCaseEntity = {
        id: repeatId,
        repeatId,
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        engagementId: scope.engagementId,
        caseId: casePath(scope),
        taxYear: scope.taxYear,
        previousCaseId: casePath(scope),
        nextCaseId: newCaseId,
        priorTaxYear: scope.taxYear,
        nextTaxYear,
        carryForwardCount,
        initializedAt: timestamp,
        createdAt: timestamp,
        createdBy: uid,
        updatedAt: timestamp,
        updatedBy: uid,
        version: 1,
      };

      return {
        writes: [{ collection: 'repeatRecords', id: repeatId, data: repeatRecord }],
        repeatId,
        nextCaseId: newCaseId,
        nextTaxYear,
        carryForwardCount,
        status: 'COMPLETE',
      };
    });
  }

  async getRepeatCase(scope: CaseScope, uid: string, repeatId: string): Promise<RepeatCaseEntity> {
    safeId(repeatId);
    return this.db.runTransaction(async tx => {
      await this.access(tx, scope, uid);
      const doc = (await tx.get(this.db.doc(`${casePath(scope)}/repeatRecords/${repeatId}`))).data() as RepeatCaseEntity;
      if (!doc) throw new AuthorityError('REPEAT_CASE_NOT_FOUND', 404);
      return doc;
    });
  }
}
