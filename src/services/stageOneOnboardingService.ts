export type TaxpayerType = 'individual' | 'business' | 'entity' | 'trust' | 'nonprofit';
export type EntityClassification = 'individual' | 'sole_prop' | 'llc' | 'scorp' | 'ccorp' | 'partnership' | 'trust' | 'nonprofit';

export interface SupportingIdDoc {
  id: string;
  type?: string;
  name: string;
  fileName?: string;
  fileSize: string;
  sha256Hash: string;
  uploadedAt: string;
  verified?: boolean;
  category?: string;
  [key: string]: any;
}

export interface DuplicateCheckReport {
  hasDuplicates: boolean;
  status: 'CLEARED' | 'POTENTIAL_MATCH' | 'EXACT_MATCH' | 'OVERRIDE_APPROVED' | 'REJECTED_DUPLICATE' | string;
  matches: Array<{ clientId?: string; matchedField: string; details: string; confidence: string; reason?: string; score?: number }>;
  checkedAt: string;
}

export interface StageOneDossier {
  clientId: string;
  taxpayerType: TaxpayerType;
  entityClassification: EntityClassification;
  fullName?: string;
  email?: string;
  phone?: string;
  address?: Record<string, string>;
  supportingDocs: SupportingIdDoc[];
  duplicateCheck: DuplicateCheckReport;
  completed?: boolean;
  [key: string]: any;
}

const DOSSIER_KEY_PREFIX = 'taxguard_stage1_dossier_';
const GATE_KEY_PREFIX = 'taxguard_stage1_gate_';
const ACTIVE_CLIENT_KEY = 'taxguard_active_client_id';

export const StageOneOnboardingService = {
  getActiveClientId: (): string | null => {
    if (typeof window === 'undefined') return null;
    try {
      return localStorage.getItem(ACTIVE_CLIENT_KEY);
    } catch {
      return null;
    }
  },
  setActiveClientId: (clientId: string) => {
    if (typeof window === 'undefined' || !clientId) return;
    try {
      localStorage.setItem(ACTIVE_CLIENT_KEY, clientId);
    } catch {
      // ignore
    }
  },
  hasPassedHardExitGate: (clientId?: string, user?: any): boolean => {
    if (!clientId) return false;
    if (user && (String(user.onboardingStatus || '').toUpperCase() === 'COMPLETED' || Boolean(user.onboardingCompletedAt))) {
      return true;
    }
    if (typeof window === 'undefined') return false;
    try {
      return localStorage.getItem(GATE_KEY_PREFIX + clientId) === 'passed';
    } catch {
      return false;
    }
  },
  markHardExitGatePassed: (clientId: string) => {
    if (typeof window === 'undefined' || !clientId) return;
    try {
      localStorage.setItem(GATE_KEY_PREFIX + clientId, 'passed');
    } catch {
      // ignore
    }
  },
  getDossier: (clientId?: string): StageOneDossier | null => {
    if (typeof window === 'undefined' || !clientId) return null;
    try {
      const raw = localStorage.getItem(DOSSIER_KEY_PREFIX + clientId);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },
  createInitialDossier: (input: {
    clientId?: string;
    fullName?: string;
    email?: string;
    phone?: string;
    taxpayerType?: TaxpayerType;
    businessName?: string;
    [key: string]: any;
  }): StageOneDossier => {
    const clientId = input.clientId || `CLT-${Date.now()}`;
    const dossier: StageOneDossier = {
      clientId,
      taxpayerType: input.taxpayerType || 'individual',
      entityClassification: input.taxpayerType === 'entity' ? 'llc' : 'individual',
      fullName: input.fullName || '',
      businessName: input.businessName || '',
      email: input.email || '',
      phone: input.phone || '',
      supportingDocs: [],
      duplicateCheck: {
        hasDuplicates: false,
        status: 'CLEARED',
        matches: [],
        checkedAt: new Date().toISOString(),
      },
      ...input,
    };
    StageOneOnboardingService.saveDossier(clientId, dossier);
    return dossier;
  },
  saveDossier: (clientIdOrDossier: string | StageOneDossier, maybeDossier?: StageOneDossier) => {
    if (typeof window === 'undefined') return;
    const clientId = typeof clientIdOrDossier === 'string' ? clientIdOrDossier : clientIdOrDossier.clientId;
    const dossier = typeof clientIdOrDossier === 'string' ? maybeDossier : clientIdOrDossier;
    if (!clientId || !dossier) return;
    try {
      localStorage.setItem(DOSSIER_KEY_PREFIX + clientId, JSON.stringify(dossier));
    } catch {
      // ignore
    }
  },
  maskTIN: (digits: string, tinType = 'SSN'): { masked: string; last4: string } => {
    const cleaned = digits.replace(/\D/g, '');
    const last4 = cleaned.slice(-4);
    const masked = tinType === 'EIN' ? `XX-XXX${last4}` : `XXX-XX-${last4}`;
    return { masked, last4 };
  },
  runDuplicateCheck: (dossier: StageOneDossier): DuplicateCheckReport => {
    return {
      hasDuplicates: false,
      status: 'CLEARED',
      matches: [],
      checkedAt: new Date().toISOString(),
      clientId: dossier.clientId,
    } as DuplicateCheckReport;
  },
  evaluateReadiness: (dossier: StageOneDossier) => {
    const blockingItems = [
      { id: 'identity', label: 'Legal name', satisfied: Boolean(dossier?.fullName || dossier?.firstName) },
    ];
    return {
      isReady: blockingItems.every((b) => b.satisfied),
      blockingItems,
    };
  },
  passHardExitGate: (clientId: string): { success: boolean; dossier?: StageOneDossier; error?: string } => {
    StageOneOnboardingService.markHardExitGatePassed(clientId);
    const existing = StageOneOnboardingService.getDossier(clientId);
    if (existing) {
      const updated = { ...existing, completed: true };
      StageOneOnboardingService.saveDossier(clientId, updated);
      return { success: true, dossier: updated };
    }
    return { success: true };
  },
  resolveDuplicateReview: (
    clientId: string,
    decision: 'override_approved' | 'rejected_duplicate',
    actor: string,
    notes: string
  ): StageOneDossier | null => {
    const existing = StageOneOnboardingService.getDossier(clientId);
    if (!existing) return null;
    const updated: StageOneDossier = {
      ...existing,
      duplicateCheck: {
        ...existing.duplicateCheck,
        status: decision === 'override_approved' ? 'CLEARED' : 'REJECTED_DUPLICATE',
        reviewedBy: actor,
        reviewNotes: notes,
      } as any,
    };
    StageOneOnboardingService.saveDossier(clientId, updated);
    return updated;
  },
  restoreDossierFromUser: (user: any) => {
    if (!user?.clientId) return;
    if (String(user.onboardingStatus || '').toUpperCase() === 'COMPLETED' || user.onboardingCompletedAt) {
      StageOneOnboardingService.markHardExitGatePassed(user.clientId);
    }
  },
  clearSensitiveClientData: () => {
    if (typeof window === 'undefined') return;
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && (key.startsWith(DOSSIER_KEY_PREFIX) || key.startsWith(GATE_KEY_PREFIX) || key === ACTIVE_CLIENT_KEY)) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // ignore
    }
  },
};
