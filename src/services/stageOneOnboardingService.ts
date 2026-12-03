export type TaxpayerType = 'individual' | 'business' | 'trust' | 'nonprofit' | string;
export type EntityClassification =
  | 'individual_1040'
  | 'sole_proprietor'
  | 'single_member_llc'
  | 'partnership_1065'
  | 's_corp_1120s'
  | 'c_corp_1120'
  | 'trust_1041'
  | string;

export interface SupportingIdDoc {
  id: string;
  type?: string;
  name?: string;
  fileName?: string;
  category?: string;
  sha256Hash?: string;
  fileSize?: string | number;
  uploadedAt?: string;
  verified?: boolean;
  [key: string]: any;
}

export interface DuplicateCheckReport {
  hasDuplicates: boolean;
  matches: Array<{ clientId: string; reason: string; score?: number }>;
  checkedAt?: string;
  [key: string]: any;
}

export interface StageOneDossier {
  clientId?: string;
  taxYear?: number;
  taxpayerType?: TaxpayerType;
  entityClassification?: EntityClassification;
  fullName?: string;
  email?: string;
  phone?: string;
  stateOfResidence?: string;
  filingStatus?: string;
  supportingDocs?: SupportingIdDoc[];
  status?: string;
  completedAt?: string | null;
  [key: string]: any;
}

const dossierCache = new Map<string, StageOneDossier>();

let activeStageOneClientId: string | null = null;

export const StageOneOnboardingService = {
  getActiveClientId(): string | null {
    return activeStageOneClientId;
  },
  setActiveClientId(clientId: string | null): void {
    activeStageOneClientId = clientId;
  },
  maskTIN(raw?: string | null, tinType?: string): { masked: string; last4: string } {
    const digits = String(raw || '').replace(/\D/g, '');
    const last4 = digits.length >= 4 ? digits.slice(-4) : '0000';
    const masked = tinType === 'EIN' ? `**-***${last4}` : `***-**-${last4}`;
    return { masked, last4 };
  },
  createInitialDossier(clientIdOrSeed: string | Partial<StageOneDossier>, seed?: Partial<StageOneDossier>): StageOneDossier {
    const base = typeof clientIdOrSeed === 'string' ? { clientId: clientIdOrSeed, ...seed } : { ...clientIdOrSeed };
    const clientId = String(base.clientId || `cli_${Date.now().toString(36)}`);
    const dossier: StageOneDossier = {
      ...base,
      clientId,
      status: base.status || 'DRAFT',
    };
    dossierCache.set(clientId, dossier);
    return dossier;
  },
  hasPassedHardExitGate(clientId?: string, user?: Record<string, any> | null): boolean {
    if (user) {
      const st = String(user.onboardingStatus || '').toUpperCase();
      if (st === 'COMPLETED' || st === 'APPROVED' || Boolean(user.onboardingCompletedAt)) return true;
    }
    if (!clientId) return false;
    const cached = dossierCache.get(clientId);
    return Boolean(cached && (cached.status === 'COMPLETED' || cached.completedAt));
  },
  passHardExitGate(clientIdOrDossier: string | Partial<StageOneDossier>, dossier?: Partial<StageOneDossier>): StageOneDossier {
    const clientId = typeof clientIdOrDossier === 'string' ? clientIdOrDossier : String(clientIdOrDossier?.clientId || '');
    const patch = typeof clientIdOrDossier === 'string' ? dossier : clientIdOrDossier;
    const existing = dossierCache.get(clientId) || { clientId };
    const updated: StageOneDossier = {
      ...existing,
      ...patch,
      clientId,
      status: 'COMPLETED',
      completedAt: new Date().toISOString(),
    };
    dossierCache.set(clientId, updated);
    return updated;
  },
  evaluateReadiness(dossier?: Partial<StageOneDossier> | null): {
    isReady: boolean;
    ready: boolean;
    missingFields: string[];
    blockingItems: Array<{ key: string; label: string; satisfied: boolean }>;
    percentComplete: number;
  } {
    const items = [
      { key: 'fullName', label: 'Legal Full Name', satisfied: Boolean(String(dossier?.fullName || '').trim()) },
      { key: 'email', label: 'Primary Email', satisfied: Boolean(String(dossier?.email || '').trim()) },
      { key: 'maskedTIN', label: 'Masked TIN/EIN', satisfied: Boolean(String(dossier?.maskedTIN || '').trim()) },
    ];
    const missing = items.filter((i) => !i.satisfied).map((i) => i.key);
    const percentComplete = Math.round(((items.length - missing.length) / items.length) * 100);
    return {
      isReady: missing.length === 0,
      ready: missing.length === 0,
      missingFields: missing,
      blockingItems: items,
      percentComplete,
    };
  },
  restoreDossierFromUser(user?: Record<string, any> | null): StageOneDossier | null {
    if (!user?.clientId) return null;
    const existing = dossierCache.get(user.clientId) || {};
    const merged: StageOneDossier = {
      ...existing,
      clientId: user.clientId,
      fullName: user.name,
      email: user.email,
      phone: user.phone,
      status: user.onboardingStatus,
      completedAt: user.onboardingCompletedAt ?? null,
    };
    dossierCache.set(user.clientId, merged);
    return merged;
  },
  clearSensitiveClientData(): void {
    dossierCache.clear();
    activeStageOneClientId = null;
  },
  getDossier(clientId: string): StageOneDossier | null {
    return dossierCache.get(clientId) || null;
  },
  saveDossier(clientIdOrDossier: string | StageOneDossier, maybeDossier?: StageOneDossier): StageOneDossier {
    const dossier = typeof clientIdOrDossier === 'string' ? (maybeDossier ?? { clientId: clientIdOrDossier }) : clientIdOrDossier;
    const clientId = typeof clientIdOrDossier === 'string' ? clientIdOrDossier : String(dossier.clientId || '');
    dossierCache.set(clientId, dossier);
    return dossier;
  },
  runDuplicateCheck(_dossier: Partial<StageOneDossier>): DuplicateCheckReport {
    return { hasDuplicates: false, matches: [], checkedAt: new Date().toISOString() };
  },
  resolveDuplicateReview(clientId: string, ...args: any[]): DuplicateCheckReport {
    const existing = dossierCache.get(clientId);
    if (existing) {
      dossierCache.set(clientId, { ...existing, duplicateDecision: args[0], duplicateNotes: args[1] });
    }
    return { hasDuplicates: false, matches: [], checkedAt: new Date().toISOString() };
  },
};
