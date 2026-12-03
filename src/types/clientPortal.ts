export type ClientPortalTab =
  | 'overview'
  | 'dashboard'
  | 'documents'
  | 'collection'
  | 'requests'
  | 'messages'
  | 'appointments'
  | 'billing'
  | 'tax_return'
  | 'tax_strategies'
  | 'accounting'
  | 'notifications'
  | 'profile'
  | 'security'
  | string;

export type TaxWorkspaceTab =
  | 'overview'
  | 'documents'
  | 'questionnaire'
  | 'return'
  | 'signatures'
  | 'messages'
  | string;

export type ProfileSecurityTab =
  | 'profile'
  | 'security'
  | 'mfa'
  | 'sessions'
  | 'notifications'
  | 'evidence'
  | string;
