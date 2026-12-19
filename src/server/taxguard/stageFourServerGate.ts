import { StageGateDecision } from './stageGate.types';

export interface StageFourGateSnapshot {
  stageThreeComplete: boolean;
  validatedEvidenceRecorded: boolean;
  provenanceComplete: boolean;
  unresolvedBlockingExceptions: number;
  unresolvedDuplicateConflicts: number;
  professionalReviewComplete: boolean;
  hardExitGatePassed: boolean;
  blockingReasons?: string[];
}

export function evaluateStageFourServerGate(snapshot: StageFourGateSnapshot): StageGateDecision {
  const checks = {
    stageThreeComplete: snapshot.stageThreeComplete === true,
    validatedEvidenceRecorded: snapshot.validatedEvidenceRecorded === true,
    provenanceComplete: snapshot.provenanceComplete === true,
    noBlockingExceptions: snapshot.unresolvedBlockingExceptions === 0,
    noDuplicateConflicts: snapshot.unresolvedDuplicateConflicts === 0,
    professionalReviewComplete: snapshot.professionalReviewComplete === true,
    existingHardExitGatePassed: snapshot.hardExitGatePassed === true,
  };

  const suppliedReasons: unknown = snapshot.blockingReasons;
  const blockingReasons: string[] = [];
  if (suppliedReasons !== undefined) {
    if (Array.isArray(suppliedReasons) &&
        Array.from(suppliedReasons).every(reason => typeof reason === 'string')) {
      blockingReasons.push(...suppliedReasons);
    } else {
      blockingReasons.push('Stage 04 requirement failed: malformed blocking reasons');
    }
  }

  for (const [name, passed] of Object.entries(checks)) {
    if (!passed) {
      blockingReasons.push(`Stage 04 requirement failed: ${name}`);
    }
  }

  return {
    stage: 4,
    passed: Object.values(checks).every(Boolean) && blockingReasons.length === 0,
    gateName: 'STAGE_04_RECORD_GATE',
    evidence: {
      source: 'TaxGuardRecordEngine',
      evaluatedAt: new Date().toISOString(),
      checks,
      blockingReasons,
      metadata: {
        unresolvedBlockingExceptions: snapshot.unresolvedBlockingExceptions ?? null,
        unresolvedDuplicateConflicts: snapshot.unresolvedDuplicateConflicts ?? null,
      },
    },
  };
}
