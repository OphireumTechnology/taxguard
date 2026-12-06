export type StageEvidenceMode = 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED';

export interface StageCapabilityInfo {
  stage: number;
  name: string;
  purpose: string;
  evidence: StageEvidenceMode;
  responsibility: string;
  clientGuidance: string;
  blockedReason?: string;
}

export const BLOCKED_STAGES: number[] = [12, 13, 14, 15, 16, 17, 18];

const STAGE_CAPABILITIES: Record<number, StageCapabilityInfo> = {
  1: {
    stage: 1,
    name: 'Onboard & Identity Verification',
    purpose: 'Confirm taxpayer profile, entity classification, and engagement authorization.',
    evidence: 'SYSTEM_VERIFIED',
    responsibility: 'Client submission with automated duplicate and identity validation.',
    clientGuidance: 'Complete your identity dossier and consent authorization.',
  },
  2: {
    stage: 2,
    name: 'Document Collection',
    purpose: 'Gather personalized federal, state, and source tax documents.',
    evidence: 'SYSTEM_VERIFIED',
    responsibility: 'Client uploads paired with TaxGuard checklist coverage.',
    clientGuidance: 'Upload missing tax forms or mark inapplicable requirements.',
  },
  3: {
    stage: 3,
    name: 'Document Validation',
    purpose: 'Verify uploaded forms, TIN consistency, and completeness gate.',
    evidence: 'SYSTEM_VERIFIED',
    responsibility: 'Automated completeness validation reviewed by assigned preparer.',
    clientGuidance: 'Replace any flagged documents or respond to open advisor requests.',
  },
  4: {
    stage: 4,
    name: 'Accounting Records',
    purpose: 'Confirm general ledger entries and accounting feeds for the tax year.',
    evidence: 'SYSTEM_VERIFIED',
    responsibility: 'Assigned bookkeeper and tax accountant.',
    clientGuidance: 'Ensure bank feeds and bookkeeping records are up to date.',
  },
  5: {
    stage: 5,
    name: 'Reconcile Accounts',
    purpose: 'Complete period-close reconciliations and tie out trial balances.',
    evidence: 'SYSTEM_VERIFIED',
    responsibility: 'Assigned bookkeeper and preparer.',
    clientGuidance: 'Respond promptly to any open discrepancy or clarification request.',
  },
  6: {
    stage: 6,
    name: 'Professional Review',
    purpose: 'CPA and Senior Reviewer verification of workpapers and positions.',
    evidence: 'HUMAN_ATTESTED',
    responsibility: 'Licensed CPA preparer and independent senior reviewer.',
    clientGuidance: 'Your practice team is reviewing workpapers. No action is needed unless requested.',
  },
  7: {
    stage: 7,
    name: 'Financial & Tax Reporting',
    purpose: 'Prepare client-ready tax summary and reporting package.',
    evidence: 'HUMAN_ATTESTED',
    responsibility: 'Senior reviewer approval required before release.',
    clientGuidance: 'Reports will appear once released by your reviewer.',
  },
  8: {
    stage: 8,
    name: 'Strategic Tax Planning',
    purpose: 'Document statutory planning opportunities for current and upcoming years.',
    evidence: 'HUMAN_ATTESTED',
    responsibility: 'Senior tax advisor.',
    clientGuidance: 'Review planning notes once published by your advisor.',
  },
  9: {
    stage: 9,
    name: 'Tax Return Preparation',
    purpose: 'Prepare federal and applicable state tax returns.',
    evidence: 'HUMAN_ATTESTED',
    responsibility: 'Assigned CPA and preparer.',
    clientGuidance: 'Your draft return is being prepared for quality review.',
  },
  10: {
    stage: 10,
    name: 'Client Return Review & Approval',
    purpose: 'Review finalized return summary prior to filing authorization.',
    evidence: 'HUMAN_ATTESTED',
    responsibility: 'Client review alongside CPA sign-off.',
    clientGuidance: 'Review your return package when released for approval.',
  },
  11: {
    stage: 11,
    name: 'Authorized Signature (Form 8879)',
    purpose: 'Execute electronic filing authorization signatures.',
    evidence: 'HUMAN_ATTESTED',
    responsibility: 'Taxpayer and ERO authorization.',
    clientGuidance: 'Sign open Form 8879 authorization packages in your portal.',
  },
  12: {
    stage: 12,
    name: 'Electronic Filing Transmission',
    purpose: 'Transmit authorized return to IRS and state revenue authorities.',
    evidence: 'BLOCKED',
    responsibility: 'Authorized Electronic Return Originator (ERO).',
    clientGuidance: 'Filing transmission occurs only after signed Form 8879 and final reviewer clearance.',
    blockedReason: 'E-file transmission controls require production ERO provider commissioning.',
  },
};

export function stageCapability(stage: number): StageCapabilityInfo | null {
  if (!Number.isInteger(stage) || stage < 1 || stage > 18) return null;
  if (STAGE_CAPABILITIES[stage]) return STAGE_CAPABILITIES[stage];
  return {
    stage,
    name: `Stage ${String(stage).padStart(2, '0')}`,
    purpose: 'Post-filing IRS monitoring, archival retention, and annual renewal.',
    evidence: 'BLOCKED',
    responsibility: 'Practice compliance and operations team.',
    clientGuidance: 'Available after active return filing and acknowledgment.',
    blockedReason: 'Post-filing workflow stages are gated until electronic filing is accepted.',
  };
}
