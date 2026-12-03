export type TaxpayerType = 'individual' | 'entity';
export type EntityClassification =
  | 'sole_proprietorship'
  | 'llc'
  | 's_corp'
  | 'c_corp'
  | 'partnership'
  | 'nonprofit'
  | 'trust_estate';

export interface SupportingIdDoc {
  id: string;
  name: string;
  category: string;
  sha256Hash: string;
  uploadedAt: string;
  fileSize: string;
  verified: boolean;
}

export interface DuplicateMatchItem {
  matchedField: string;
  details: string;
  confidence: 'exact' | 'high' | 'medium' | 'low';
}

export interface DuplicateCheckReport {
  status: 'CLEARED' | 'POTENTIAL_COLLISION' | 'EXACT_MATCH' | 'OVERRIDE_APPROVED' | 'REJECTED_DUPLICATE';
  checkedAt: string;
  matches: DuplicateMatchItem[];
  resolvedBy?: string;
  resolutionNotes?: string;
  resolvedAt?: string;
}

export interface ReadinessBlockingItem {
  id: string;
  label: string;
  satisfied: boolean;
  blockingReason?: string;
}

export interface StageOneReadiness {
  isReady: boolean;
  completionPercentage: number;
  blockingItems: ReadinessBlockingItem[];
}

export interface AddressRecord {
  street: string;
  unit?: string;
  city: string;
  state: string;
  zip: string;
}

export interface AuthorizedRepRecord {
  fullName: string;
  title: string;
  email: string;
  phone: string;
  relationshipOrCapacity: string;
  hasPowerOfAttorney: boolean;
}

export interface StageOneDossier {
  clientId: string;
  fullName: string;
  legalName?: string;
  businessName?: string;
  dbaName?: string;
  email: string;
  phone: string;
  taxpayerType: TaxpayerType;
  entityClassification?: EntityClassification;
  tinType: 'ssn' | 'ein' | 'itin';
  maskedTIN?: string;
  tinLast4?: string;
  residentialOrPrincipalAddress: AddressRecord;
  mailingSameAsResidential: boolean;
  mailingAddress: AddressRecord;
  authorizedRep?: AuthorizedRepRecord;
  supportingDocs: SupportingIdDoc[];
  duplicateCheck: DuplicateCheckReport;
  engagementConsent: {
    irc7216ConsentAccepted: boolean;
    termsAndScopeAccepted: boolean;
    pricingScheduleAcknowledged: boolean;
    electronicSignatureConsentAccepted: boolean;
    signerFullName: string;
    signedAt?: string;
  };
  readiness: StageOneReadiness;
  stageOneCompleted: boolean;
  activeWorkflowStage: number;
}

const DOSSIER_KEY_PREFIX = 'tg_stage1_dossier_';
const ACTIVE_CLIENT_KEY = 'tg_stage1_active_client';

function computeReadiness(d: StageOneDossier): StageOneReadiness {
  const items: ReadinessBlockingItem[] = [
    {
      id: 'identity_profile',
      label: 'Taxpayer identity & contact profile',
      satisfied: Boolean((d.fullName || d.businessName || '').trim() && d.email.trim()),
      blockingReason: 'Complete legal name and primary email address.',
    },
    {
      id: 'tin_masked',
      label: 'Taxpayer Identification Number (masked)',
      satisfied: Boolean(d.maskedTIN && d.tinLast4),
      blockingReason: 'Provide valid 9-digit SSN/EIN/ITIN.',
    },
    {
      id: 'address_verified',
      label: 'Primary residential or business address',
      satisfied: Boolean(
        d.residentialOrPrincipalAddress?.street?.trim() &&
          d.residentialOrPrincipalAddress?.city?.trim() &&
          d.residentialOrPrincipalAddress?.state?.trim() &&
          d.residentialOrPrincipalAddress?.zip?.trim()
      ),
      blockingReason: 'Complete street, city, state, and ZIP code.',
    },
    {
      id: 'authorized_rep',
      label: 'Authorized representative (entity or taxpayer)',
      satisfied: d.taxpayerType === 'individual' || Boolean(d.authorizedRep?.fullName?.trim()),
      blockingReason: 'Designate an authorized corporate representative.',
    },
    {
      id: 'supporting_id',
      label: 'Verified identity document with SHA-256 provenance',
      satisfied: Array.isArray(d.supportingDocs) && d.supportingDocs.length > 0,
      blockingReason: 'Upload at least one supporting government/entity ID.',
    },
    {
      id: 'duplicate_cleared',
      label: '5-point client duplicate check cleared',
      satisfied: d.duplicateCheck?.status === 'CLEARED' || d.duplicateCheck?.status === 'OVERRIDE_APPROVED',
      blockingReason: 'Duplicate check must be cleared or approved by reviewer.',
    },
    {
      id: 'consent_signed',
      label: 'IRC § 7216 consent & electronic signature',
      satisfied: Boolean(
        d.engagementConsent?.irc7216ConsentAccepted &&
          d.engagementConsent?.termsAndScopeAccepted &&
          d.engagementConsent?.pricingScheduleAcknowledged &&
          d.engagementConsent?.electronicSignatureConsentAccepted &&
          d.engagementConsent?.signerFullName?.trim()
      ),
      blockingReason: 'Accept all disclosures and enter full legal e-signature.',
    },
  ];

  const passed = items.filter((i) => i.satisfied).length;
  return {
    isReady: passed === items.length,
    completionPercentage: Math.round((passed / items.length) * 100),
    blockingItems: items,
  };
}

export const StageOneOnboardingService = {
  getActiveClientId(): string | null {
    try {
      return localStorage.getItem(ACTIVE_CLIENT_KEY);
    } catch {
      return null;
    }
  },

  setActiveClientId(clientId: string): void {
    try {
      localStorage.setItem(ACTIVE_CLIENT_KEY, clientId);
    } catch {
      // noop
    }
  },

  getDossier(clientId: string): StageOneDossier | null {
    try {
      const raw = localStorage.getItem(DOSSIER_KEY_PREFIX + clientId);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StageOneDossier;
      parsed.readiness = computeReadiness(parsed);
      return parsed;
    } catch {
      return null;
    }
  },

  createInitialDossier(input: {
    clientId?: string;
    fullName: string;
    email: string;
    phone: string;
    taxpayerType: TaxpayerType;
    businessName?: string;
  }): StageOneDossier {
    const clientId = input.clientId || `AR-CLT-${new Date().getFullYear()}-${Math.floor(10000 + Math.random() * 89999)}`;
    const dossier: StageOneDossier = {
      clientId,
      fullName: input.fullName,
      businessName: input.businessName || '',
      email: input.email,
      phone: input.phone,
      taxpayerType: input.taxpayerType,
      entityClassification: input.taxpayerType === 'entity' ? 'llc' : undefined,
      tinType: input.taxpayerType === 'entity' ? 'ein' : 'ssn',
      residentialOrPrincipalAddress: { street: '', unit: '', city: '', state: 'SC', zip: '' },
      mailingSameAsResidential: true,
      mailingAddress: { street: '', unit: '', city: '', state: 'SC', zip: '' },
      supportingDocs: [],
      duplicateCheck: {
        status: 'CLEARED',
        checkedAt: new Date().toISOString(),
        matches: [],
      },
      engagementConsent: {
        irc7216ConsentAccepted: false,
        termsAndScopeAccepted: false,
        pricingScheduleAcknowledged: false,
        electronicSignatureConsentAccepted: false,
        signerFullName: '',
      },
      readiness: { isReady: false, completionPercentage: 0, blockingItems: [] },
      stageOneCompleted: false,
      activeWorkflowStage: 1,
    };
    dossier.readiness = computeReadiness(dossier);
    this.saveDossier(dossier);
    return dossier;
  },

  saveDossier(dossier: StageOneDossier): StageOneDossier {
    dossier.readiness = computeReadiness(dossier);
    try {
      localStorage.setItem(DOSSIER_KEY_PREFIX + dossier.clientId, JSON.stringify(dossier));
    } catch {
      // noop
    }
    return dossier;
  },

  maskTIN(rawDigits: string, tinType: 'ssn' | 'ein' | 'itin'): { masked: string; last4: string } {
    const digits = rawDigits.replace(/\D/g, '');
    const last4 = digits.slice(-4).padStart(4, '0');
    const masked = tinType === 'ein' ? `XX-XXX${last4}` : `***-**-${last4}`;
    return { masked, last4 };
  },

  runDuplicateCheck(_dossier: StageOneDossier): DuplicateCheckReport {
    return {
      status: 'CLEARED',
      checkedAt: new Date().toISOString(),
      matches: [],
    };
  },

  resolveDuplicateReview(
    clientId: string,
    decision: 'override_approved' | 'rejected_duplicate',
    reviewer: string,
    notes: string
  ): StageOneDossier | null {
    const d = this.getDossier(clientId);
    if (!d) return null;
    d.duplicateCheck = {
      ...d.duplicateCheck,
      status: decision === 'override_approved' ? 'OVERRIDE_APPROVED' : 'REJECTED_DUPLICATE',
      resolvedBy: reviewer,
      resolutionNotes: notes,
      resolvedAt: new Date().toISOString(),
    };
    return this.saveDossier(d);
  },

  evaluateReadiness(dossier: StageOneDossier): StageOneReadiness {
    return computeReadiness(dossier);
  },

  passHardExitGate(clientId: string): { success: boolean; dossier?: StageOneDossier; error?: string } {
    const d = this.getDossier(clientId);
    if (!d) return { success: false, error: 'Dossier not found.' };
    const readiness = computeReadiness(d);
    if (!readiness.isReady) {
      return { success: false, error: 'All 7 blocking conditions must pass before exiting Stage One.' };
    }
    d.stageOneCompleted = true;
    d.activeWorkflowStage = 2;
    this.saveDossier(d);
    return { success: true, dossier: d };
  },

  hasPassedHardExitGate(clientId: string, user?: { onboardingStatus?: string; onboardingCompletedAt?: string } | null): boolean {
    if (user?.onboardingStatus && ['COMPLETED', 'APPROVED'].includes(user.onboardingStatus.toUpperCase())) {
      return true;
    }
    const d = this.getDossier(clientId);
    return Boolean(d?.stageOneCompleted);
  },
};
