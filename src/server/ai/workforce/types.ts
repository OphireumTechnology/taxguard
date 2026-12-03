/**
 * Shared contracts for all 60 active specialized AI Workforce domain handlers (A00–A60, A39 fail-closed).
 */

import type { AgentId } from '../../../ai/types';

export interface SpecializedAgentContext {
  readonly agentId: AgentId;
  readonly tenantId: string;
  readonly clientId: string;
  readonly taxCaseId: string;
  readonly taxYear: number;
  readonly workflowStage: number;
  readonly actorUid: string;
  readonly actorRole: string;
  readonly payload: Record<string, any>;
}

export interface SpecializedAgentFinding {
  readonly code: string;
  readonly severity: 'LOW' | 'MATERIAL' | 'HIGH' | 'CRITICAL';
  readonly message: string;
  readonly evidenceIds?: readonly string[];
  readonly metrics?: Record<string, number | string | boolean | null>;
}

export interface SpecializedAgentOutput {
  readonly status: 'REVIEW_REQUIRED' | 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED';
  readonly riskLevel: 'LOW' | 'MATERIAL' | 'HIGH' | 'CRITICAL';
  readonly summary: string;
  readonly findings: readonly SpecializedAgentFinding[];
  readonly authorityCitations: readonly string[];
  readonly structuredResult: Record<string, unknown>;
}

export type SpecializedAgentHandler = (ctx: SpecializedAgentContext) => SpecializedAgentOutput;
