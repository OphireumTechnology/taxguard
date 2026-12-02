export type StageEvidenceMode = 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED';

export interface StageCapability {
  stage: number;
  name: string;
  purpose: string;
  evidence: StageEvidenceMode;
  responsibility: string;
  clientGuidance: string;
  blockedReason?: string;
}

export const BLOCKED_STAGES: readonly number[] = [12, 13, 14, 15, 16, 17, 18];

const STAGE_LIST: StageCapability[] = [
  { stage: 1, name: 'Client Intake & Identity', purpose: 'Establish verified taxpayer profile and engagement scope.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Client & Practice Operations', clientGuidance: 'Complete your identity profile and engagement agreements.' },
  { stage: 2, name: 'Document Collection', purpose: 'Gather authoritative source tax and accounting documents.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Client & Assigned Tax Team', clientGuidance: 'Upload requested documents or submit applicable waivers.' },
  { stage: 3, name: 'Validation & Completeness', purpose: 'Verify completeness and cross-document consistency.', evidence: 'HUMAN_ATTESTED', responsibility: 'Assigned Accountant & Reviewer', clientGuidance: 'Respond to any open document or clarification requests.' },
  { stage: 4, name: 'Record Financial Activity', purpose: 'Record and classify authoritative accounting entries.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Assigned Bookkeeper / Accountant', clientGuidance: 'Monitor document requests while your team records activity.' },
  { stage: 5, name: 'Reconcile Accounts', purpose: 'Reconcile bank statements, ledgers, and supporting schedules.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Assigned Bookkeeper / Accountant', clientGuidance: 'Respond promptly to reconciliation questions in Messages.' },
  { stage: 6, name: 'Quality Review', purpose: 'Independent professional review of workpapers and calculations.', evidence: 'HUMAN_ATTESTED', responsibility: 'Independent Reviewer', clientGuidance: 'Your case reviewer is inspecting completed workpapers.' },
  { stage: 7, name: 'Deliver Reports', purpose: 'Release approved financial and tax summary deliverables.', evidence: 'HUMAN_ATTESTED', responsibility: 'Assigned Accountant & Reviewer', clientGuidance: 'Review delivered summaries once notified.' },
  { stage: 8, name: 'Advisory & Tax Planning', purpose: 'Document tax planning considerations and forward projections.', evidence: 'HUMAN_ATTESTED', responsibility: 'Lead Tax Advisor', clientGuidance: 'Schedule a planning consultation if needed.' },
  { stage: 9, name: 'Draft Return Preparation', purpose: 'Map verified balances to federal and state tax forms.', evidence: 'HUMAN_ATTESTED', responsibility: 'Credentialed Tax Preparer', clientGuidance: 'Preparation is underway with your tax team.' },
  { stage: 10, name: 'Final Authorization', purpose: 'Senior practitioner authorization prior to client signature release.', evidence: 'HUMAN_ATTESTED', responsibility: 'Senior Reviewer', clientGuidance: 'Awaiting final internal sign-off.' },
  { stage: 11, name: 'Client Signature Package', purpose: 'Client review and e-file authorization signature.', evidence: 'HUMAN_ATTESTED', responsibility: 'Taxpayer & Practice', clientGuidance: 'Review and sign your release package when available.' },
  { stage: 12, name: 'E-File Transmission', purpose: 'Authorized electronic filing submission.', evidence: 'BLOCKED', responsibility: 'Authorized ERO', clientGuidance: 'E-file submission requires completed signature release and transmitter commissioning.', blockedReason: 'Electronic filing transmitter is not commissioned in this environment.' },
  { stage: 13, name: 'Agency Acknowledgement', purpose: 'Track federal and state acceptance notices.', evidence: 'BLOCKED', responsibility: 'Practice Operations', clientGuidance: 'Available after authorized electronic transmission.', blockedReason: 'Agency acknowledgement polling is not commissioned in this environment.' },
  { stage: 14, name: 'Post-Filing Payments & Vouchers', purpose: 'Coordinate balance due or estimated payment schedules.', evidence: 'BLOCKED', responsibility: 'Taxpayer & Advisor', clientGuidance: 'Contact your advisor regarding payment vouchers.', blockedReason: 'Automated payment remittance is not enabled.' },
  { stage: 15, name: 'Archive & Retention', purpose: 'Seal final filing package in long-term retention vault.', evidence: 'BLOCKED', responsibility: 'Practice Compliance', clientGuidance: 'Records remain securely stored in your document vault.', blockedReason: 'Retention seal automation requires production archive commissioning.' },
  { stage: 16, name: 'Notice Monitoring', purpose: 'Monitor post-filing correspondence.', evidence: 'BLOCKED', responsibility: 'Tax Representation Team', clientGuidance: 'Upload any received agency notices in your document vault.', blockedReason: 'Agency transcript monitoring is not connected.' },
  { stage: 17, name: 'Estimated Tax Tracking', purpose: 'Track quarterly estimated installments for the next cycle.', evidence: 'BLOCKED', responsibility: 'Tax Advisor', clientGuidance: 'Discuss next-year estimates with your advisor.', blockedReason: 'Quarterly estimate tracking requires an active advisory engagement.' },
  { stage: 18, name: 'Annual Rollover', purpose: 'Carry forward prior-year entity and basis schedules.', evidence: 'BLOCKED', responsibility: 'Practice Operations', clientGuidance: 'Prior-year schedules remain archived for next season.', blockedReason: 'Automated multi-year rollover is not enabled in this environment.' },
];

export function stageCapability(stage: number): StageCapability | undefined {
  return STAGE_LIST.find((s) => s.stage === stage);
}
