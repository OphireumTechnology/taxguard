import type { LibraryGroupId, StateJurisdiction } from './types';

export interface FormView {
  id: string;
  formCode: string;
  title: string;
  groupId?: LibraryGroupId;
  category?: string;
  readiness?: string;
  taxYears?: number[];
  description?: string;
  [key: string]: any;
}

export interface LibraryCatalog {
  disclaimer: string;
  catalogTaxYears: number[];
  groups: Array<{ id: LibraryGroupId; label: string }>;
  coreCategories: Array<Record<string, any>>;
  stateCategories: Array<Record<string, any>>;
  federalForms: FormView[];
  states: StateJurisdiction[];
  preparationPipeline: Array<Record<string, any>>;
  [key: string]: any;
}
