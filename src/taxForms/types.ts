export type CapabilityKey =
  | 'dataEntry'
  | 'calculation'
  | 'validation'
  | 'pdf'
  | 'reviewReady'
  | 'efile'
  | 'filingReady';

export type CapabilityStatus = 'available' | 'prototype' | 'not_implemented' | 'blocked';

export type LibraryGroupId =
  | 'individual-1040'
  | 'estates-trusts-1041'
  | 'partnerships-1065'
  | 'c-corporations-1120'
  | 's-corporations-1120s'
  | 'nonprofits-990'
  | 'estate-tax-706'
  | 'gift-tax-709'
  | 'state-local'
  | 'search-reference';

export type Applicability = 'applies' | 'limited' | 'does-not-apply' | 'not-confirmed';

export type StateTaxCategoryId =
  | 'individual-income'
  | 'corporate-income'
  | 'franchise-privilege'
  | 'sales-use'
  | 'pass-through-ptet'
  | 'payroll-withholding';

export const BLOCKED_LABEL = 'Blocked';

export const READINESS_LADDER = [
  'Cataloged / Reference Only',
  'Intake & Data Entry Ready',
  'Deterministic Calculation Ready',
  'Validation & Review Ready',
  'E-File Integration Ready',
] as const;

export interface StateJurisdiction {
  code: string;
  name: string;
  agencyName: string;
  agencyUrl: string;
  agencyCheck: {
    checkedOn: string;
    result: string;
  };
  verification: {
    method: string;
  };
  categories: Record<
    StateTaxCategoryId,
    {
      applicability: Applicability;
      byYear?: Record<number, Applicability>;
      note?: string;
    }
  >;
}
