export type TaxWorkspaceTab =
  | 'client_intake'
  | 'required_documents'
  | 'document_center'
  | 'accounting_connections'
  | 'tax_strategies'
  | 'tax_return'
  | 'reports'
  | string;

export type ClientPortalTab =
  | 'dashboard'
  | 'home'
  | 'workspace'
  | TaxWorkspaceTab
  | 'documents'
  | 'integrations'
  | 'approvals'
  | 'messages'
  | 'requests'
  | 'appointments'
  | 'calendar'
  | 'notifications'
  | 'billing'
  | 'profile_security'
  | 'advisor'
  | 'legal'
  | string;

export type ProfileSecurityTab =
  | 'taxpayer_profile'
  | 'business_entity'
  | 'dependents_reps'
  | 'privacy_consent'
  | 'mfa_security'
  | 'audit_activity'
  | 'storage_selection'
  | 'devices_sessions'
  | 'data_export_closure'
  | string;
