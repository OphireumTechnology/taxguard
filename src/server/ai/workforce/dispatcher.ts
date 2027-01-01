import type { WorkforceAgentContext } from './contracts';
/**
 * TaxGuard AI Workforce — Canonical 61-Agent Specialized Dispatcher (A00–A60)
 *
 * Maps every single one of the 60 authorized agents to its exact specialized deterministic
 * domain handler across Batches 1–6 and preserves A39 as strictly RESERVED / FAIL-CLOSED.
 */

import type { AgentId } from '../../../ai/types';
import type { SpecializedAgentContext, SpecializedAgentHandler, SpecializedAgentOutput } from './types';
import {
  runA00SupervisorOrchestrator,
  runA01ClientOnboarding,
  runA02IdentityVerification,
  runA03Engagement,
  runA04TaxOrganizer,
  runA05DocumentIntake,
  runA06DocumentClassification,
  runA07OcrExtraction,
  runA08DocumentValidation,
  runA09MissingDocument,
  runA10DuplicateDetection,
  runA11EvidenceChain,
} from './experimentalBatches/batch1FoundationCollection';
import {
  runA12Bookkeeping,
  runA13Reconciliation,
  runA14JournalEntry,
  runA15FinancialStatement,
  runA16BookToTax,
} from './experimentalBatches/batch2Accounting';
import {
  runA17TaxResearch,
  runA18FederalTax,
  runA19StateTax,
  runA20EntityTax,
  runA21IndividualTax,
  runA22Deduction,
  runA23Credit,
  runA24Depreciation,
  runA25PayrollTax,
  runA26EstimatedTax,
  runA27TaxPlanning,
  runA28CalculationVerification,
  runA29ReturnPreparation,
  runA30FormMapping,
  runA31ReturnDiagnostics,
} from './experimentalBatches/batch3TaxPreparation';
import {
  runA32Exception,
  runA33RiskMateriality,
  runA34ReviewerSupport,
  runA35QualityControl,
  runA36SignatureReadiness,
  runA37FilingReadiness,
  runA38FilingManifest,
  runA39GovernmentResponseReserved,
  runA40RejectionResolution,
  runA41TaxNotice,
  runA42Amendment,
} from './experimentalBatches/batch4ReviewRelease';
import {
  runA43ClientCommunication,
  runA44Appointment,
  runA45TaskProposal,
  runA46Deadline,
  runA47Billing,
  runA48PaymentReconciliation,
  runA49Archive,
  runA50Renewal,
} from './experimentalBatches/batch5PracticeOperations';
import {
  runA51AuditTrail,
  runA52Compliance,
  runA53Privacy,
  runA54Security,
  runA55AccessControl,
  runA56AiGovernance,
  runA57HallucinationVerification,
  runA58SystemHealth,
  runA59ProviderIntegration,
  runA60PracticeIntelligence,
} from './experimentalBatches/batch6AdminGovernance';

export const SPECIALIZED_AGENT_HANDLERS: Readonly<Record<AgentId, SpecializedAgentHandler>> = Object.freeze({
  A00: runA00SupervisorOrchestrator,
  A01: runA01ClientOnboarding,
  A02: runA02IdentityVerification,
  A03: runA03Engagement,
  A04: runA04TaxOrganizer,
  A05: runA05DocumentIntake,
  A06: runA06DocumentClassification,
  A07: runA07OcrExtraction,
  A08: runA08DocumentValidation,
  A09: runA09MissingDocument,
  A10: runA10DuplicateDetection,
  A11: runA11EvidenceChain,
  A12: runA12Bookkeeping,
  A13: runA13Reconciliation,
  A14: runA14JournalEntry,
  A15: runA15FinancialStatement,
  A16: runA16BookToTax,
  A17: runA17TaxResearch,
  A18: runA18FederalTax,
  A19: runA19StateTax,
  A20: runA20EntityTax,
  A21: runA21IndividualTax,
  A22: runA22Deduction,
  A23: runA23Credit,
  A24: runA24Depreciation,
  A25: runA25PayrollTax,
  A26: runA26EstimatedTax,
  A27: runA27TaxPlanning,
  A28: runA28CalculationVerification,
  A29: runA29ReturnPreparation,
  A30: runA30FormMapping,
  A31: runA31ReturnDiagnostics,
  A32: runA32Exception,
  A33: runA33RiskMateriality,
  A34: runA34ReviewerSupport,
  A35: runA35QualityControl,
  A36: runA36SignatureReadiness,
  A37: runA37FilingReadiness,
  A38: runA38FilingManifest,
  A39: runA39GovernmentResponseReserved,
  A40: runA40RejectionResolution,
  A41: runA41TaxNotice,
  A42: runA42Amendment,
  A43: runA43ClientCommunication,
  A44: runA44Appointment,
  A45: runA45TaskProposal,
  A46: runA46Deadline,
  A47: runA47Billing,
  A48: runA48PaymentReconciliation,
  A49: runA49Archive,
  A50: runA50Renewal,
  A51: runA51AuditTrail,
  A52: runA52Compliance,
  A53: runA53Privacy,
  A54: runA54Security,
  A55: runA55AccessControl,
  A56: runA56AiGovernance,
  A57: runA57HallucinationVerification,
  A58: runA58SystemHealth,
  A59: runA59ProviderIntegration,
  A60: runA60PracticeIntelligence,
});

export function dispatchSpecializedAgent(ctx: SpecializedAgentContext, authorized?: WorkforceAgentContext): SpecializedAgentOutput {
  if (ctx.agentId === 'A10') return runA10DuplicateDetection(ctx, authorized);
  const handler = SPECIALIZED_AGENT_HANDLERS[ctx.agentId];
  if (!handler) {
    const err: any = new Error(`Unknown canonical agent ID: ${ctx.agentId}`);
    err.status = 404;
    err.code = 'AI_AGENT_NOT_FOUND';
    throw err;
  }
  return handler(ctx);
}
