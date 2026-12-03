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

export const StageOneOnboardingService: Record<string, any> = new Proxy(
  {
    hasPassedHardExitGate(clientId?: string, user?: Record<string, any> | null): boolean {
      if (user) {
        const st = String(user.onboardingStatus || '').toUpperCase();
        if (st === 'COMPLETED' || st === 'APPROVED' || Boolean(user.onboardingCompletedAt)) return true;
      }
      if (!clientId) return false;
      const cached = dossierCache.get(clientId);
      return Boolean(cached && (cached.status === 'COMPLETED' || cached.completedAt));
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
    },
    getDossier(clientId: string): StageOneDossier | null {
      return dossierCache.get(clientId) || null;
    },
    saveDossier(clientId: string, dossier: StageOneDossier): StageOneDossier {
      dossierCache.set(clientId, dossier);
      return dossier;
    },
    runDuplicateCheck(_dossier: Partial<StageOneDossier>): DuplicateCheckReport {
      return { hasDuplicates: false, matches: [], checkedAt: new Date().toISOString() };
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return (..._args: any[]) => null;
    },
  }
);
