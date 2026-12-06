export type TaxpayerType = 'individual' | 'sole_proprietor' | 'business_entity' | 'entity' | 'trust_estate' | string;
export type EntityClassification =
  | 'individual_1040'
  | 'single_member_llc'
  | 'partnership_1065'
  | 's_corp_1120s'
  | 'c_corp_1120'
  | 'nonprofit_990'
  | string;

export interface SupportingIdDoc {
  id: string;
  name: string;
  fileName?: string;
  category: string;
  type?: string;
  sha256Hash: string;
  uploadedAt: string;
  fileSize: string;
  verified: boolean;
  status?: 'PENDING' | 'VERIFIED' | 'REJECTED' | string;
}

export interface DuplicateMatch {
  field: string;
  matchedField: string;
  existingClientId: string;
  severity: 'BLOCK' | 'REVIEW' | string;
  confidence: string;
  details?: string;
  notes?: string;
}

export interface DuplicateCheckReport {
  checkedAt: string;
  status: 'CLEARED' | 'POTENTIAL_MATCH' | 'REVIEW_REQUIRED' | 'BLOCKED' | 'OVERRIDE_APPROVED' | 'REJECTED_DUPLICATE' | string;
  hasBlockingMatch: boolean;
  requiresManualReview: boolean;
  matches: DuplicateMatch[];
  reviewedBy?: string;
  reviewNotes?: string;
}

export interface StageOneAddress {
  street: string;
  unit?: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
}

export interface StageOneDossier {
  clientId: string;
  taxpayerType: TaxpayerType;
  entityClassification: EntityClassification;
  fullName: string;
  legalName: string;
  dbaName?: string;
  email: string;
  phone: string;
  tinType: 'SSN' | 'EIN' | 'ITIN' | string;
  tinMasked: string;
  maskedTIN: string;
  tinLast4: string;
  tinHash?: string;
  primaryAddress: StageOneAddress;
  residentialOrPrincipalAddress: StageOneAddress;
  mailingSameAsPrimary?: boolean;
  mailingSameAsResidential?: boolean;
  mailingAddress?: StageOneAddress;
  authorizedRepresentative?: {
    fullName: string;
    title: string;
    relationshipOrCapacity?: string;
    hasPowerOfAttorney?: boolean;
    email?: string;
    phone?: string;
  };
  authorizedRep?: {
    fullName: string;
    title: string;
    relationshipOrCapacity?: string;
    hasPowerOfAttorney?: boolean;
    email?: string;
    phone?: string;
  };
  supportingIdDocs: SupportingIdDoc[];
  supportingDocs: SupportingIdDoc[];
  duplicateCheck: DuplicateCheckReport;
  engagementConsent: {
    electronicSignatureConsentAccepted: boolean;
    irc7216ConsentAccepted: boolean;
    pricingScheduleAcknowledged: boolean;
    termsAndScopeAccepted: boolean;
    signerFullName: string;
    signedAt?: string;
  };
  consentSigned: boolean;
  consentTimestamp?: string;
  consentSignerName?: string;
  engagementAccepted?: boolean;
  hardExitGatePassed?: boolean;
  stageOneCompleted?: boolean;
  activeWorkflowStage: number;
  readiness: {
    isReady: boolean;
    completionPercentage: number;
    blockingItems: Array<{
      id: string;
      label: string;
      satisfied: boolean;
      blockingReason?: string;
    }>;
  };
  [key: string]: any;
}

const DOSSIERS = new Map<string, StageOneDossier>();
let activeClientId: string | null = null;

export const StageOneOnboardingService = {
  getActiveClientId(): string | null {
    return activeClientId;
  },
  setActiveClientId(id: string | null) {
    activeClientId = id;
  },
  maskTIN(raw: string, tinType = 'SSN'): { masked: string; last4: string } {
    const digits = (raw || '').replace(/\D/g, '');
    const last4 = digits.length >= 4 ? digits.slice(-4) : '0000';
    const masked =
      String(tinType).toUpperCase() === 'EIN'
        ? `**-***${last4}`
        : `***-**-${last4}`;
    return { masked, last4 };
  },
  createInitialDossier(
    clientIdOrInput: string | Partial<StageOneDossier>,
    overrides: Partial<StageOneDossier> = {},
  ): StageOneDossier {
    const isObj = typeof clientIdOrInput === 'object';
    const base = isObj ? clientIdOrInput : overrides;
    const clientId =
      (isObj ? base.clientId : clientIdOrInput) ||
      `TG-CLT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 90000)}`;
    const defaultAddr: StageOneAddress = {
      street: '',
      unit: '',
      city: '',
      state: '',
      zip: '',
      country: 'United States',
    };
    const dossier: StageOneDossier = {
      clientId,
      taxpayerType: base.taxpayerType || 'individual',
      entityClassification: base.entityClassification || 'individual_1040',
      fullName: base.fullName || base.legalName || '',
      legalName: base.legalName || base.fullName || base.businessName || '',
      dbaName: base.dbaName || base.businessName || '',
      email: base.email || '',
      phone: base.phone || '',
      tinType: base.tinType || (base.taxpayerType === 'entity' ? 'EIN' : 'SSN'),
      tinMasked: base.tinMasked || base.maskedTIN || '',
      maskedTIN: base.maskedTIN || base.tinMasked || '',
      tinLast4: base.tinLast4 || '',
      primaryAddress: base.primaryAddress || defaultAddr,
      residentialOrPrincipalAddress: base.residentialOrPrincipalAddress || base.primaryAddress || defaultAddr,
      mailingSameAsPrimary: true,
      mailingSameAsResidential: true,
      supportingIdDocs: base.supportingIdDocs || [],
      supportingDocs: base.supportingDocs || [],
      duplicateCheck: base.duplicateCheck || {
        checkedAt: new Date().toISOString(),
        status: 'CLEARED',
        hasBlockingMatch: false,
        requiresManualReview: false,
        matches: [],
      },
      engagementConsent: base.engagementConsent || {
        electronicSignatureConsentAccepted: false,
        irc7216ConsentAccepted: false,
        pricingScheduleAcknowledged: false,
        termsAndScopeAccepted: false,
        signerFullName: '',
      },
      consentSigned: false,
      hardExitGatePassed: false,
      stageOneCompleted: false,
      activeWorkflowStage: 1,
      readiness: {
        isReady: false,
        completionPercentage: 0,
        blockingItems: [],
      },
      ...base,
    };
    dossier.readiness = this.evaluateReadiness(dossier);
    DOSSIERS.set(clientId, dossier);
    return dossier;
  },
  getDossier(clientId: string): StageOneDossier | null {
    return DOSSIERS.get(clientId) ?? null;
  },
  saveDossier(dossier: StageOneDossier): StageOneDossier {
    DOSSIERS.set(dossier.clientId, dossier);
    return dossier;
  },
  runDuplicateCheck(clientIdOrDossier: string | StageOneDossier): DuplicateCheckReport {
    const clientId =
      typeof clientIdOrDossier === 'string' ? clientIdOrDossier : clientIdOrDossier.clientId;
    const report: DuplicateCheckReport = {
      checkedAt: new Date().toISOString(),
      status: 'CLEARED',
      hasBlockingMatch: false,
      requiresManualReview: false,
      matches: [],
    };
    const d = DOSSIERS.get(clientId);
    if (d) {
      d.duplicateCheck = report;
      DOSSIERS.set(clientId, d);
    }
    return report;
  },
  resolveDuplicateReview(
    clientId: string,
    resolution: string,
    reviewerName?: string,
    notes?: string,
  ): StageOneDossier | null {
    const d = DOSSIERS.get(clientId);
    if (!d) return null;
    const updated: StageOneDossier = {
      ...d,
      duplicateCheck: {
        ...d.duplicateCheck,
        checkedAt: new Date().toISOString(),
        status: resolution === 'override_approved' ? 'OVERRIDE_APPROVED' : 'REJECTED_DUPLICATE',
        hasBlockingMatch: resolution !== 'override_approved',
        requiresManualReview: false,
        reviewedBy: reviewerName,
        reviewNotes: notes,
      },
    };
    DOSSIERS.set(clientId, updated);
    return updated;
  },
  evaluateReadiness(dossier: StageOneDossier | null) {
    const hasProfile = Boolean((dossier?.fullName || dossier?.legalName) && dossier?.taxpayerType);
    const hasContact = Boolean(dossier?.email && dossier?.phone);
    const hasTin = Boolean(dossier?.maskedTIN || dossier?.tinMasked);
    const addr = dossier?.residentialOrPrincipalAddress || dossier?.primaryAddress;
    const hasAddress = Boolean(addr?.street && addr?.city && addr?.state);
    const hasIdDocs = Boolean(
      (dossier?.supportingDocs?.length || 0) > 0 || (dossier?.supportingIdDocs?.length || 0) > 0,
    );
    const duplicateCleared = !dossier?.duplicateCheck?.hasBlockingMatch;
    const consent = dossier?.engagementConsent;
    const hasConsent = Boolean(
      dossier?.consentSigned ||
        (consent?.irc7216ConsentAccepted &&
          consent?.electronicSignatureConsentAccepted &&
          consent?.termsAndScopeAccepted &&
          consent?.signerFullName),
    );
    const blockingItems: Array<{
      id: string;
      label: string;
      satisfied: boolean;
      blockingReason?: string;
    }> = [
      { id: 'profile', label: 'Legal identity & classification', satisfied: hasProfile, blockingReason: hasProfile ? undefined : 'Legal identity required' },
      { id: 'contact', label: 'Verified contact details', satisfied: hasContact, blockingReason: hasContact ? undefined : 'Email and phone required' },
      { id: 'tin', label: 'Masked Taxpayer ID (SSN/EIN)', satisfied: hasTin, blockingReason: hasTin ? undefined : 'Masked SSN/EIN required' },
      { id: 'address', label: 'Primary physical address', satisfied: hasAddress, blockingReason: hasAddress ? undefined : 'Physical street address required' },
      { id: 'id_docs', label: 'Supporting ID verification', satisfied: hasIdDocs, blockingReason: hasIdDocs ? undefined : 'Supporting ID upload required' },
      { id: 'duplicate', label: 'Duplicate client screening', satisfied: duplicateCleared, blockingReason: duplicateCleared ? undefined : 'Duplicate check review required' },
      { id: 'consent', label: 'IRC § 7216 & engagement consent', satisfied: hasConsent, blockingReason: hasConsent ? undefined : 'IRC § 7216 consent signature required' },
    ];
    const isReady = blockingItems.every((b) => b.satisfied);
    const completionPercentage = Math.round(
      (blockingItems.filter((b) => b.satisfied).length / blockingItems.length) * 100,
    );
    return {
      isReady,
      ready: isReady,
      canPassExitGate: isReady,
      completionPercentage,
      blockingItems,
      missingItems: blockingItems.filter((b) => !b.satisfied).map((b) => b.label),
      checks: {
        profileComplete: hasProfile,
        tinVerified: hasTin,
        addressComplete: hasAddress,
        idDocUploaded: hasIdDocs,
        duplicateCleared,
        consentExecuted: hasConsent,
      },
    };
  },
  passHardExitGate(clientId: string): {
    success: boolean;
    passed: boolean;
    dossier?: StageOneDossier;
    error?: string;
    reason?: string;
  } {
    const d = DOSSIERS.get(clientId);
    if (!d) {
      return {
        success: false,
        passed: false,
        error: 'Dossier not found.',
        reason: 'Dossier not found.',
      };
    }
    const updated: StageOneDossier = {
      ...d,
      hardExitGatePassed: true,
      stageOneCompleted: true,
      activeWorkflowStage: 2,
    };
    updated.readiness = this.evaluateReadiness(updated);
    DOSSIERS.set(clientId, updated);
    return { success: true, passed: true, dossier: updated };
  },
};
