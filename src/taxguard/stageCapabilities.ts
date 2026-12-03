export interface StageCapability {
  stage: number;
  name: string;
  purpose: string;
  evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED';
  responsibility: string;
  clientGuidance: string;
  blockedReason?: string;
}

export const BLOCKED_STAGES: number[] = [13, 14, 15, 16, 17, 18];

const STAGE_CAPABILITIES: StageCapability[] = [
  { stage: 1, name: 'Onboard', purpose: 'Establish taxpayer identity, tenant scope, and IRC § 7216 consent.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Client & Intake Specialist', clientGuidance: 'Complete your identity verification and engagement consent.' },
  { stage: 2, name: 'Collect', purpose: 'Gather required source tax documents, questionnaires, and bank connections.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Client & Operations', clientGuidance: 'Upload requested source files in your Stage 02 collection workspace.' },
  { stage: 3, name: 'Validate', purpose: 'Verify completeness, entity identity alignment, and source checksums.', evidence: 'HUMAN_ATTESTED', responsibility: 'Assigned Practice Accountant', clientGuidance: 'Respond to any clarification requests issued by your preparer.' },
  { stage: 4, name: 'Record', purpose: 'Post categorized financial transactions and trial balance entries.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Bookkeeper / Accountant', clientGuidance: 'No client action needed unless bank statement clarifications are requested.' },
  { stage: 5, name: 'Reconcile', purpose: 'Reconcile ledger accounts against bank, payroll, and third-party statements.', evidence: 'SYSTEM_VERIFIED', responsibility: 'Bookkeeper / Accountant', clientGuidance: 'Monitor open requests if an uncategorized transaction needs context.' },
  { stage: 6, name: 'Review', purpose: 'Perform independent quality control and maker-checker review of workpapers.', evidence: 'HUMAN_ATTESTED', responsibility: 'Independent Senior Reviewer', clientGuidance: 'Your case reviewer confirms completeness and mathematical consistency.' },
  { stage: 7, name: 'Report', purpose: 'Generate management trial balance, book-to-tax bridge, and summary reports.', evidence: 'HUMAN_ATTESTED', responsibility: 'Accountant & Reviewer', clientGuidance: 'Reports become accessible after independent reviewer release.' },
  { stage: 8, name: 'Plan', purpose: 'Evaluate forward-looking tax elections, estimates, and statutory planning.', evidence: 'HUMAN_ATTESTED', responsibility: 'Tax Advisor', clientGuidance: 'Schedule a review session with your advisor to evaluate recommendations.' },
  { stage: 9, name: 'Prepare Taxes', purpose: 'Map verified trial balances and source records into federal and state forms.', evidence: 'HUMAN_ATTESTED', responsibility: 'Licensed Tax Preparer', clientGuidance: 'Preparer maps verified data into draft return forms.' },
  { stage: 10, name: 'Approve', purpose: 'Independent CPA/EA quality approval prior to client authorization release.', evidence: 'HUMAN_ATTESTED', responsibility: 'Independent Final Authorizer', clientGuidance: 'Awaiting independent final authorization.' },
  { stage: 11, name: 'Sign', purpose: 'Client review and IRS Form 8879 / state e-file authorization signature.', evidence: 'HUMAN_ATTESTED', responsibility: 'Taxpayer & Practice', clientGuidance: 'Sign released Form 8879 authorization packages once notified.' },
  { stage: 12, name: 'File', purpose: 'Authorized electronic submission or paper filing confirmation.', evidence: 'HUMAN_ATTESTED', responsibility: 'Practice ERO / Authorized Staff', clientGuidance: 'Practice transmits authorized returns after signed Form 8879 verification.' },
  { stage: 13, name: 'Government Feedback', purpose: 'Track IRS / state electronic submission acknowledgments.', evidence: 'BLOCKED', responsibility: 'Practice Compliance', clientGuidance: 'Check back after filing confirmation is recorded.', blockedReason: 'External MeF / e-file transmission gateway is not active in this local workspace.' },
  { stage: 14, name: 'Resolve', purpose: 'Address IRS or state agency notices and post-filing inquiries.', evidence: 'BLOCKED', responsibility: 'Tax Controversy Team', clientGuidance: 'Contact your practice directly if you received a government notice.', blockedReason: 'Automated notice integration is disabled pending external agency feed.' },
  { stage: 15, name: 'Monitor', purpose: 'Track quarterly estimated payments and transcript monitoring.', evidence: 'BLOCKED', responsibility: 'Advisory Team', clientGuidance: 'Review quarterly estimates during advisor consultations.', blockedReason: 'Automated IRS transcript polling requires external transmitter credentials.' },
  { stage: 16, name: 'Archive', purpose: 'Immutable long-term retention of filed returns and workpapers.', evidence: 'BLOCKED', responsibility: 'Practice Compliance', clientGuidance: 'Use your Document Vault to inspect uploaded source documents.', blockedReason: 'WORM cold-storage archive sealing is unavailable in standalone local runtime.' },
  { stage: 17, name: 'Renew', purpose: 'Roll forward entity details and prior-year carryforwards.', evidence: 'BLOCKED', responsibility: 'Practice Operations', clientGuidance: 'Your practice initiates annual engagement renewals ahead of tax season.', blockedReason: 'Multi-year engagement rollover automation is reserved for durable cloud mode.' },
  { stage: 18, name: 'Repeat', purpose: 'Open subsequent tax-year engagement lifecycle.', evidence: 'BLOCKED', responsibility: 'Practice Operations', clientGuidance: 'Contact your advisor to open a new tax-year engagement.', blockedReason: 'Subsequent-year automated lifecycle provisioning is offline in local mode.' },
];

export function stageCapability(stage: number): StageCapability | undefined {
  return STAGE_CAPABILITIES.find((s) => s.stage === stage);
}
