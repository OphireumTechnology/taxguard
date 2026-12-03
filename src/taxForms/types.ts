export type Applicability = 'REQUIRED' | 'CONDITIONAL' | 'OPTIONAL' | 'NOT_APPLICABLE' | string;
export type CapabilityKey = 'intake' | 'extraction' | 'calculation' | 'form_mapping' | 'efile' | string;
export type LibraryGroupId =
  | 'individual-1040'
  | 'partnerships-1065'
  | 'c-corporations-1120'
  | 's-corporations-1120s'
  | 'state-local'
  | 'search-reference'
  | string;
export type StateTaxCategoryId = string;

export interface StateJurisdiction {
  code: string;
  name: string;
  hasIncomeTax?: boolean;
  categories?: Array<Record<string, any>>;
  [key: string]: any;
}

export const BLOCKED_LABEL = 'Not Yet Commissioned';

export const READINESS_LADDER: readonly string[] = [
  'Reference Only',
  'Document Intake',
  'Draft Preparation',
  'Commissioned Filing',
];
