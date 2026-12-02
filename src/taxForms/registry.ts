import type {
  CapabilityKey,
  CapabilityStatus,
  LibraryGroupId,
  StateJurisdiction,
  StateTaxCategoryId,
} from './types';

export interface FormCapabilityInfo {
  status: CapabilityStatus;
  note: string;
}

export interface FormVersionHistoryEntry {
  taxYear: number;
  revision?: string | null;
  note: string;
}

export interface FormView {
  id: string;
  formNumber: string;
  officialName: string;
  classification: string;
  entityCategory: string;
  groups: LibraryGroupId[];
  taxYears: number[];
  readiness: string;
  preparation: string;
  schedules: string[];
  officialSourceUrl: string;
  instructionsNote: string;
  source: {
    status: string;
    method: string;
    checkedOn?: string;
  };
  requiredDocuments: string[];
  notes?: string;
  capabilities: Record<CapabilityKey, FormCapabilityInfo>;
  versionHistory: FormVersionHistoryEntry[];
}

export interface LibraryCatalog {
  disclaimer?: string;
  catalogTaxYears: number[];
  groups: Array<{ id: LibraryGroupId; label: string }>;
  coreCategories: Array<{ id: LibraryGroupId; title: string; scope: string }>;
  stateCategories: Array<{ id: StateTaxCategoryId; label: string }>;
  federalForms: FormView[];
  states: StateJurisdiction[];
  preparationPipeline: Array<{
    id: string;
    label: string;
    workflowStages: number[];
    status: string;
    evidence: string;
  }>;
}
