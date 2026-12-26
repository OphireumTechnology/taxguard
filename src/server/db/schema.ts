import type { DbClient } from './postgres';

export const AUTHORITATIVE_TABLES_22 = [
  'taxguard_identities',
  'taxguard_tenants',
  'taxguard_clients',
  'taxguard_engagements',
  'taxguard_tax_years',
  'taxguard_workflow_cases',
  'taxguard_documents',
  'taxguard_evidence_extractions',
  'taxguard_reviewed_facts',
  'taxguard_journal_entries',
  'taxguard_reconciliations',
  'taxguard_tax_calculations',
  'taxguard_professional_reviews',
  'taxguard_approvals',
  'taxguard_filing_packages',
  'taxguard_monitoring_items',
  'taxguard_renewals',
  'taxguard_annual_rollovers',
  'taxguard_ai_executions',
  'taxguard_notifications',
  'taxguard_audit_log',
  'taxguard_sessions',
] as const;

export const MANDATORY_RPCS_4 = [
  'taxguard_provision_client_identity',
  'taxguard_register_client_with_onboarding',
  'taxguard_create_session',
  'taxguard_revoke_session',
] as const;

const SCHEMA_SQL = `
CREATE SEQUENCE IF NOT EXISTS taxguard_client_seq START WITH 1002 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS taxguard_invoice_seq START WITH 5001 INCREMENT BY 1;

-- 1. Tenant Authority
CREATE TABLE IF NOT EXISTS taxguard_tenants (
  tenant_id TEXT PRIMARY KEY,
  legal_name TEXT NOT NULL,
  dba_name TEXT,
  domain TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Identity Authority
CREATE TABLE IF NOT EXISTS taxguard_identities (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  phone TEXT,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mfa_secret_enc TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT TRUE,
  failed_login_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Client Authority
CREATE TABLE IF NOT EXISTS taxguard_clients (
  client_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  identity_id TEXT UNIQUE REFERENCES taxguard_identities(id),
  legal_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  taxpayer_type TEXT NOT NULL DEFAULT 'INDIVIDUAL',
  tin_type TEXT,
  tin_last4 TEXT,
  tin_encrypted TEXT,
  mailing_address JSONB NOT NULL DEFAULT '{}'::jsonb,
  comm_prefs JSONB NOT NULL DEFAULT '{"email":true,"sms":false,"portal":true}'::jsonb,
  assigned_accountant_uid TEXT,
  assigned_reviewer_uid TEXT,
  assigned_bookkeeper_uid TEXT,
  onboarding_status TEXT NOT NULL DEFAULT 'PENDING',
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_onboarding_dossiers (
  client_id TEXT PRIMARY KEY REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','CHANGES_REQUESTED','APPROVED')),
  revision INTEGER NOT NULL DEFAULT 1,
  fields_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  consent_version TEXT,
  consent_signer TEXT,
  consent_at TIMESTAMPTZ,
  duplicate_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
  review_note TEXT,
  client_reason TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tax-Year Authority
CREATE TABLE IF NOT EXISTS taxguard_tax_years (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2015 AND 2040),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','FILED','ARCHIVED','ROLLED_OVER')),
  locked_at TIMESTAMPTZ,
  rollover_from_year INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id, tax_year)
);

-- 5. Engagement Authority
CREATE TABLE IF NOT EXISTS taxguard_engagements (
  engagement_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2015 AND 2040),
  title TEXT NOT NULL,
  engagement_type TEXT NOT NULL DEFAULT 'TAX_PREPARATION',
  engagement_status TEXT NOT NULL DEFAULT 'active' CHECK (engagement_status IN ('pending','active','on_hold','completed','cancelled')),
  scope_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id, tax_year, engagement_type)
);

-- 6. Workflow Authority
CREATE TABLE IF NOT EXISTS taxguard_workflow_cases (
  case_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT NOT NULL REFERENCES taxguard_engagements(engagement_id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  active_stage INTEGER NOT NULL DEFAULT 1 CHECK (active_stage BETWEEN 1 AND 18),
  case_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (case_status IN ('ACTIVE','ON_HOLD','CLOSED','CANCELLED')),
  stage_statuses JSONB NOT NULL DEFAULT '{}'::jsonb,
  questionnaire_answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  questionnaire_version INTEGER NOT NULL DEFAULT 1,
  preparer_uid TEXT,
  reviewer_uid TEXT,
  hold_reason TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id, tax_year)
);

CREATE TABLE IF NOT EXISTS taxguard_workflow_stage_events (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES taxguard_workflow_cases(case_id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  from_stage INTEGER NOT NULL,
  to_stage INTEGER NOT NULL,
  action TEXT NOT NULL,
  actor_uid TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  reason TEXT,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Document Authority
CREATE TABLE IF NOT EXISTS taxguard_documents (
  document_id TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  category TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  sha256_hash TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  content_base64 TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  quarantine_status TEXT NOT NULL DEFAULT 'CLEAN',
  scan_result TEXT DEFAULT 'CLEAN_VERIFIED',
  client_reason TEXT,
  uploaded_by TEXT NOT NULL,
  uploader_role TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (document_id, version)
);

CREATE TABLE IF NOT EXISTS taxguard_document_requests (
  request_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  required BOOLEAN NOT NULL DEFAULT TRUE,
  due_date TEXT,
  instructions TEXT,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','REQUESTED','SUBMITTED','FULFILLED','WAIVED','CANCELLED','RESOLVED')),
  resolution_reason TEXT,
  linked_document_id TEXT,
  linked_version INTEGER,
  client_response TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_checklist_templates (
  template_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  version INTEGER NOT NULL DEFAULT 1,
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Evidence Authority
CREATE TABLE IF NOT EXISTS taxguard_evidence_extractions (
  field_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  document_id TEXT NOT NULL,
  doc_version INTEGER NOT NULL DEFAULT 1,
  field_key TEXT NOT NULL,
  proposed_value JSONB,
  verified_value JSONB,
  confidence NUMERIC(5,4) NOT NULL DEFAULT 0.9000,
  provider TEXT NOT NULL DEFAULT 'TAXGUARD_DETERMINISTIC_PARSER',
  decision TEXT CHECK (decision IN ('ACCEPTED','CORRECTED','REJECTED')),
  verified_by TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Reviewed-Facts Authority
CREATE TABLE IF NOT EXISTS taxguard_reviewed_facts (
  record_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL,
  description TEXT NOT NULL,
  source_document_id TEXT,
  source_document_name TEXT,
  source_document_version INTEGER,
  source_document_sha256 TEXT,
  source_extraction_id TEXT,
  supersedes_record_id TEXT,
  invalidation_reason TEXT,
  invalidated_at TIMESTAMPTZ,
  invalidated_by TEXT,
  normalized_value NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('PROPOSED','RECORDED','DISPUTED','SUPERSEDED')),
  certified_by TEXT,
  certified_at TIMESTAMPTZ,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Additive MR55 exact document-version lineage columns for existing dev databases.
ALTER TABLE taxguard_reviewed_facts ADD COLUMN IF NOT EXISTS source_document_version INTEGER;
ALTER TABLE taxguard_reviewed_facts ADD COLUMN IF NOT EXISTS source_document_sha256 TEXT;
ALTER TABLE taxguard_reviewed_facts ADD COLUMN IF NOT EXISTS source_extraction_id TEXT;
ALTER TABLE taxguard_reviewed_facts ADD COLUMN IF NOT EXISTS supersedes_record_id TEXT;
ALTER TABLE taxguard_reviewed_facts ADD COLUMN IF NOT EXISTS invalidation_reason TEXT;
ALTER TABLE taxguard_reviewed_facts ADD COLUMN IF NOT EXISTS invalidated_at TIMESTAMPTZ;
ALTER TABLE taxguard_reviewed_facts ADD COLUMN IF NOT EXISTS invalidated_by TEXT;
ALTER TABLE taxguard_reviewed_facts DROP CONSTRAINT IF EXISTS taxguard_reviewed_facts_status_check;
ALTER TABLE taxguard_reviewed_facts ADD CONSTRAINT taxguard_reviewed_facts_status_check CHECK (status IN ('PROPOSED','RECORDED','DISPUTED','SUPERSEDED'));

-- 10. Accounting Authority
CREATE TABLE IF NOT EXISTS taxguard_coa_accounts (
  account_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  account_code TEXT NOT NULL,
  account_name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('ASSET','LIABILITY','EQUITY','REVENUE','EXPENSE')),
  normal_balance TEXT NOT NULL CHECK (normal_balance IN ('DEBIT','CREDIT')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id, account_code)
);

CREATE TABLE IF NOT EXISTS taxguard_accounting_periods (
  period_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  period_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED','LOCKED')),
  closed_by TEXT,
  closed_at TIMESTAMPTZ,
  reopen_reason TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id, tax_year, period_key)
);

CREATE TABLE IF NOT EXISTS taxguard_journal_entries (
  entry_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  period_key TEXT NOT NULL,
  entry_date TEXT NOT NULL,
  memo TEXT NOT NULL,
  source_ref TEXT,
  status TEXT NOT NULL DEFAULT 'POSTED' CHECK (status IN ('DRAFT','POSTED','REVERSED')),
  total_debits NUMERIC(14,2) NOT NULL CHECK (total_debits >= 0),
  total_credits NUMERIC(14,2) NOT NULL CHECK (total_credits >= 0),
  posted_by TEXT NOT NULL,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reversed_entry_id TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (total_debits = total_credits)
);
-- The person who entered a journal entry; posted_by is the second person who approved it.
ALTER TABLE taxguard_journal_entries ADD COLUMN IF NOT EXISTS prepared_by TEXT;

CREATE TABLE IF NOT EXISTS taxguard_journal_lines (
  line_id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES taxguard_journal_entries(entry_id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  account_id TEXT NOT NULL REFERENCES taxguard_coa_accounts(account_id),
  debit_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (debit_amount >= 0),
  credit_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00 CHECK (credit_amount >= 0),
  description TEXT,
  CHECK (NOT (debit_amount > 0 AND credit_amount > 0))
);

CREATE TABLE IF NOT EXISTS taxguard_sync_authorizations (
  auth_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  read_connected BOOLEAN NOT NULL DEFAULT FALSE,
  write_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  authorized_by TEXT,
  authorized_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (tenant_id, client_id, provider)
);

-- Billing sub-ledger inside Accounting Authority
CREATE TABLE IF NOT EXISTS taxguard_billing_catalog (
  service_code TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  name TEXT NOT NULL,
  base_fee NUMERIC(14,2) NOT NULL CHECK (base_fee >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS taxguard_invoices (
  invoice_id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  amount_paid NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING_APPROVAL','ISSUED','PARTIALLY_PAID','PAID','PAST_DUE','VOID')),
  review_note TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_invoice_lines (
  line_id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES taxguard_invoices(invoice_id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  service_code TEXT,
  description TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  unit_rate NUMERIC(14,2) NOT NULL CHECK (unit_rate >= 0),
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  rate_override_reason TEXT
);

CREATE TABLE IF NOT EXISTS taxguard_invoice_payments (
  payment_id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES taxguard_invoices(invoice_id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SETTLED',
  refunded_amount NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_invoice_credits (
  credit_id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES taxguard_invoices(invoice_id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  requested_by TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','APPLIED','REJECTED')),
  decided_by TEXT,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_invoice_refunds (
  refund_id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES taxguard_invoice_payments(payment_id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES taxguard_invoices(invoice_id) ON DELETE CASCADE,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  recorded_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Reconciliation Authority
CREATE TABLE IF NOT EXISTS taxguard_reconciliations (
  reconciliation_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  category TEXT NOT NULL,
  account_id TEXT,
  source_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  recorded_total NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  statement_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  book_balance NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  variance NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'UNDER_REVIEW' CHECK (status IN ('BALANCED','VARIANCE_DETECTED','UNDER_REVIEW','FINALIZED')),
  cleared_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  reconciled_by TEXT,
  finalized_by TEXT,
  finalized_at TIMESTAMPTZ,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Tax-Preparation Authority
CREATE TABLE IF NOT EXISTS taxguard_tax_calculations (
  calculation_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  form_type TEXT NOT NULL DEFAULT '1040' CHECK (form_type IN ('1040','1120-S','1065')),
  filing_status TEXT NOT NULL DEFAULT 'SINGLE',
  payload_json JSONB NOT NULL,
  schedule_outputs JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_lineage JSONB NOT NULL DEFAULT '[]'::jsonb,
  calculation_status TEXT NOT NULL DEFAULT 'CALCULATED' CHECK (calculation_status IN ('PROVISIONAL','CALCULATED','LOCKED','APPROVED')),
  engine_version TEXT NOT NULL DEFAULT 'TAXGUARD-ENGINE-2026.1',
  calculated_by TEXT NOT NULL,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  row_version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, client_id, tax_year, form_type)
);

-- 13. Professional-Review Authority (Maker-Checker constraint enforced at SQL level)
CREATE TABLE IF NOT EXISTS taxguard_professional_reviews (
  review_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  case_id TEXT,
  tax_year INTEGER NOT NULL,
  preparer_uid TEXT NOT NULL,
  reviewer_uid TEXT,
  checklist_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  exceptions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  workpaper_notes TEXT,
  review_status TEXT NOT NULL DEFAULT 'IN_REVIEW' CHECK (review_status IN ('PENDING_ASSIGNMENT','IN_REVIEW','APPROVED','RETURNED_FOR_REVISION')),
  signed_off_by TEXT,
  signed_off_at TIMESTAMPTZ,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (signed_off_by IS NULL OR signed_off_by <> preparer_uid)
);

-- 14. Approval Authority
CREATE TABLE IF NOT EXISTS taxguard_approvals (
  approval_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  approval_type TEXT NOT NULL,
  preparer_uid TEXT NOT NULL,
  reviewer_uid TEXT NOT NULL,
  taxpayer_uid TEXT,
  status TEXT NOT NULL DEFAULT 'APPROVED' CHECK (status IN ('PENDING','APPROVED','REVOKED','RETURNED')),
  attestation_text TEXT NOT NULL,
  hash_seal TEXT NOT NULL,
  approved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reviewer_uid <> preparer_uid)
);

-- 15. Filing Authority
CREATE TABLE IF NOT EXISTS taxguard_filing_packages (
  package_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  form_type TEXT NOT NULL DEFAULT '1040',
  submission_mode TEXT NOT NULL DEFAULT 'FAIL_CLOSED_STAGED',
  efile_status TEXT NOT NULL DEFAULT 'PROVIDER_BLOCKED' CHECK (efile_status IN ('READY_FOR_FILING','PROVIDER_BLOCKED','SUBMITTED','ACKNOWLEDGED','ACCEPTED','REJECTED')),
  provider_configured BOOLEAN NOT NULL DEFAULT FALSE,
  manifest_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ack_code TEXT,
  ack_received_at TIMESTAMPTZ,
  transmitted_at TIMESTAMPTZ,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_signature_packages (
  package_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  tax_year INTEGER NOT NULL,
  form_code TEXT NOT NULL DEFAULT 'FORM_8879',
  provider_status TEXT NOT NULL DEFAULT 'NOT_CONFIGURED',
  status TEXT NOT NULL DEFAULT 'PROVIDER_BLOCKED',
  signer_name TEXT,
  signer_email TEXT,
  released_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  signed_at TIMESTAMPTZ,
  row_version INTEGER NOT NULL DEFAULT 1
);

-- Signature provider binding (MR34): which request, envelope and approval a signature belongs to.
ALTER TABLE taxguard_signature_packages ADD COLUMN IF NOT EXISTS signature_request_id TEXT;
ALTER TABLE taxguard_signature_packages ADD COLUMN IF NOT EXISTS envelope_id TEXT;
ALTER TABLE taxguard_signature_packages ADD COLUMN IF NOT EXISTS provider_name TEXT;
ALTER TABLE taxguard_signature_packages ADD COLUMN IF NOT EXISTS approval_id TEXT;
ALTER TABLE taxguard_signature_packages ADD COLUMN IF NOT EXISTS signature_requested_at TIMESTAMPTZ;
CREATE UNIQUE INDEX IF NOT EXISTS idx_signature_packages_envelope ON taxguard_signature_packages (envelope_id) WHERE envelope_id IS NOT NULL;

-- 16. Monitoring Authority
CREATE TABLE IF NOT EXISTS taxguard_monitoring_items (
  item_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  item_type TEXT NOT NULL CHECK (item_type IN ('ESTIMATED_TAX','NOTICE','STATUTORY_DEADLINE','SLA_ESCALATION')),
  jurisdiction TEXT NOT NULL DEFAULT 'IRS',
  notice_code TEXT,
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  statutory_days INTEGER,
  amount_due NUMERIC(14,2) DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('UPCOMING','OPEN','IN_REVIEW','ESCALATED','RESOLVED')),
  escalation_level INTEGER NOT NULL DEFAULT 0,
  resolution_notes TEXT,
  assigned_uid TEXT,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. Renewal Authority
CREATE TABLE IF NOT EXISTS taxguard_renewals (
  renewal_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  prior_tax_year INTEGER NOT NULL,
  target_tax_year INTEGER NOT NULL,
  prior_engagement_id TEXT,
  new_engagement_id TEXT,
  status TEXT NOT NULL DEFAULT 'OFFERED' CHECK (status IN ('OFFERED','CLIENT_CONSENTED','COMMISSIONED','DECLINED')),
  fee_quote NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  client_consented_by TEXT,
  client_consented_at TIMESTAMPTZ,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  row_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id, target_tax_year)
);

-- 18. Annual-Rollover Authority
CREATE TABLE IF NOT EXISTS taxguard_annual_rollovers (
  rollover_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  from_tax_year INTEGER NOT NULL,
  to_tax_year INTEGER NOT NULL,
  carryovers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  fixed_assets_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  carryover_checklist_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('COMPLETED','FAILED_ROLLED_BACK')),
  executed_by TEXT NOT NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  checksum TEXT NOT NULL,
  UNIQUE (tenant_id, client_id, from_tax_year, to_tax_year)
);

-- 19. AI-Execution Authority
CREATE TABLE IF NOT EXISTS taxguard_ai_executions (
  execution_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL,
  tax_case_id TEXT NOT NULL,
  tax_year INTEGER NOT NULL,
  workflow_stage INTEGER NOT NULL,
  agent_id TEXT NOT NULL,
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
  prompt_version TEXT NOT NULL DEFAULT '2026.1',
  model_id TEXT NOT NULL DEFAULT 'taxguard-deterministic-advisory',
  token_usage INTEGER NOT NULL DEFAULT 0,
  estimated_cost NUMERIC(10,4) NOT NULL DEFAULT 0.0000,
  input_sanitized_hash TEXT NOT NULL,
  advisory_json JSONB NOT NULL,
  requires_human_review BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_ai_decisions (
  decision_id TEXT PRIMARY KEY,
  execution_id TEXT NOT NULL REFERENCES taxguard_ai_executions(execution_id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  tax_case_id TEXT NOT NULL,
  action_state TEXT NOT NULL,
  outcome TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  actor_uid TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_ai_kill_switches (
  switch_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  scope TEXT NOT NULL CHECK (scope IN ('GLOBAL','AGENT','MODEL','TOOL','WORKFLOW')),
  target TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  reason TEXT NOT NULL,
  activated_by TEXT NOT NULL,
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_ai_security_events (
  event_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  agent_id TEXT,
  actor_uid TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Notification Authority (+ durable job queue)
CREATE TABLE IF NOT EXISTS taxguard_notifications (
  notification_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT,
  recipient_uid TEXT,
  category TEXT NOT NULL DEFAULT 'GENERAL',
  kind TEXT NOT NULL DEFAULT 'INFO',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  request_id TEXT,
  channel TEXT NOT NULL DEFAULT 'IN_APP',
  outbox_status TEXT NOT NULL DEFAULT 'QUEUED',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_notification_preferences (
  client_id TEXT NOT NULL,
  category TEXT NOT NULL,
  in_app BOOLEAN NOT NULL DEFAULT TRUE,
  mandatory BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (client_id, category)
);

CREATE TABLE IF NOT EXISTS taxguard_durable_jobs (
  job_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  job_type TEXT NOT NULL,
  client_id TEXT,
  case_id TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','leased','completed','failed','dead_letter','cancelled')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  lease_owner TEXT,
  lease_expires_at TIMESTAMPTZ,
  idempotency_key TEXT,
  last_error_code TEXT,
  last_error_message TEXT,
  scheduled_for TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. Audit Authority (Append-Only Hash-Chained Audit Log)
CREATE TABLE IF NOT EXISTS taxguard_audit_log (
  event_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_uid TEXT NOT NULL,
  actor_role TEXT,
  client_id TEXT,
  case_id TEXT,
  target_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload_hash TEXT NOT NULL,
  prev_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. Session Authority
CREATE TABLE IF NOT EXISTS taxguard_sessions (
  session_id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  identity_id TEXT NOT NULL REFERENCES taxguard_identities(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  role TEXT NOT NULL,
  client_id TEXT,
  email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idle_expires_at TIMESTAMPTZ NOT NULL,
  absolute_expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT,
  ip_hash TEXT,
  user_agent TEXT
);

-- Additional Practice & Public Operational Tables
CREATE TABLE IF NOT EXISTS taxguard_staff_invitations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  email TEXT NOT NULL,
  legal_first_name TEXT NOT NULL,
  legal_last_name TEXT NOT NULL,
  role TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','revoked','expired')),
  invited_by TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_staff_recovery_requests (
  request_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  uid TEXT NOT NULL,
  email TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
  requested_by TEXT NOT NULL,
  approved_by TEXT,
  completed_at TIMESTAMPTZ,
  history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_comm_threads (
  thread_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  engagement_id TEXT,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'GENERAL',
  status TEXT NOT NULL DEFAULT 'OPEN',
  unread INTEGER NOT NULL DEFAULT 0,
  awaiting_staff_reply BOOLEAN NOT NULL DEFAULT FALSE,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_comm_messages (
  message_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES taxguard_comm_threads(thread_id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  body TEXT NOT NULL,
  sender_uid TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'CLIENT_VISIBLE' CHECK (visibility IN ('CLIENT_VISIBLE','INTERNAL_ONLY')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_appointments (
  appointment_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT,
  client_name TEXT,
  client_email TEXT,
  service_type_code TEXT NOT NULL,
  title TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/New_York',
  mode TEXT NOT NULL DEFAULT 'VIDEO',
  assigned_staff_uid TEXT,
  founder_only BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('HELD','CONFIRMED','RESCHEDULED','CANCELLED','COMPLETED')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_legal_matters (
  matter_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT,
  status TEXT NOT NULL DEFAULT 'INTAKE',
  external_attorney TEXT,
  law_firm TEXT,
  attorney_bar_number TEXT,
  filing_deadline TEXT,
  cancel_reason TEXT,
  documents_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_reassignment_requests (
  request_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  preferred_specialization TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING',
  decided_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_planning_scenarios (
  scenario_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES taxguard_tenants(tenant_id),
  client_id TEXT NOT NULL REFERENCES taxguard_clients(client_id) ON DELETE CASCADE,
  tax_year INTEGER NOT NULL,
  target_tax_year INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  projected_savings NUMERIC(14,2) NOT NULL DEFAULT 0.00,
  category TEXT NOT NULL,
  advisory_basis TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PROPOSAL_UNDER_REVIEW',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_consultation_requests (
  reference TEXT PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  service_interest TEXT,
  notes TEXT,
  consent_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'RECEIVED',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_career_applications (
  application_id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  linkedin_url TEXT,
  cover_note TEXT,
  status TEXT NOT NULL DEFAULT 'SUBMITTED',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_idempotency_keys (
  idem_key TEXT NOT NULL,
  scope TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (idem_key, scope)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_tg_sessions_identity ON taxguard_sessions(identity_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_tg_docs_client_year ON taxguard_documents(client_id, tax_year);
CREATE INDEX IF NOT EXISTS idx_tg_je_client_year ON taxguard_journal_entries(client_id, tax_year, period_key);
CREATE INDEX IF NOT EXISTS idx_tg_audit_tenant_at ON taxguard_audit_log(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tg_jobs_status ON taxguard_durable_jobs(status, scheduled_for);

-- ============================================================================
-- MANDATORY REGISTRATION, ONBOARDING & SESSION LIFECYCLE POSTGRESQL RPCs (23.1)
-- ============================================================================

CREATE OR REPLACE FUNCTION taxguard_provision_client_identity(
  p_tenant_id TEXT,
  p_email TEXT,
  p_password_hash TEXT,
  p_legal_name TEXT,
  p_phone TEXT DEFAULT NULL,
  p_taxpayer_type TEXT DEFAULT 'INDIVIDUAL'
)
RETURNS TABLE(identity_id TEXT, client_id TEXT, email TEXT, onboarding_status TEXT)
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_seq BIGINT;
  v_identity_id TEXT;
  v_client_id TEXT;
  v_norm_email TEXT;
BEGIN
  v_norm_email := LOWER(TRIM(p_email));
  IF EXISTS (SELECT 1 FROM taxguard_identities WHERE LOWER(taxguard_identities.email) = v_norm_email) THEN
    RAISE EXCEPTION 'EMAIL_IN_USE';
  END IF;

  v_seq := nextval('taxguard_client_seq');
  v_client_id := 'CLIENT-' || v_seq::TEXT;
  v_identity_id := 'usr-' || v_seq::TEXT || '-' || substr(md5(v_norm_email || clock_timestamp()::TEXT), 1, 8);

  INSERT INTO taxguard_identities(id, tenant_id, email, password_hash, name, role, status, phone, mfa_enabled, email_verified)
  VALUES (v_identity_id, p_tenant_id, v_norm_email, p_password_hash, p_legal_name, 'client', 'active', p_phone, FALSE, FALSE);

  INSERT INTO taxguard_clients(client_id, tenant_id, identity_id, legal_name, email, phone, taxpayer_type, onboarding_status)
  VALUES (v_client_id, p_tenant_id, v_identity_id, p_legal_name, v_norm_email, p_phone, COALESCE(NULLIF(TRIM(p_taxpayer_type), ''), 'INDIVIDUAL'), 'DRAFT');

  INSERT INTO taxguard_onboarding_dossiers(client_id, tenant_id, status, revision, fields_json)
  VALUES (v_client_id, p_tenant_id, 'DRAFT', 1, jsonb_build_object('legalName', p_legal_name, 'taxpayerType', COALESCE(NULLIF(TRIM(p_taxpayer_type), ''), 'INDIVIDUAL')));

  RETURN QUERY SELECT v_identity_id, v_client_id, v_norm_email, 'DRAFT'::TEXT;
END;
$fn$;

CREATE OR REPLACE FUNCTION taxguard_register_client_with_onboarding(
  p_tenant_id TEXT,
  p_email TEXT,
  p_password_hash TEXT,
  p_legal_name TEXT,
  p_phone TEXT DEFAULT NULL,
  p_taxpayer_type TEXT DEFAULT 'INDIVIDUAL',
  p_tax_year INTEGER DEFAULT 2025,
  p_consent_version TEXT DEFAULT '2026-01'
)
RETURNS TABLE(identity_id TEXT, client_id TEXT, engagement_id TEXT, case_id TEXT, tax_year INTEGER)
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_prov RECORD;
  v_eng_id TEXT;
  v_case_id TEXT;
  v_ty_id TEXT;
BEGIN
  SELECT * INTO v_prov FROM taxguard_provision_client_identity(
    p_tenant_id, p_email, p_password_hash, p_legal_name, p_phone, p_taxpayer_type
  );

  v_ty_id := 'ty_' || p_tax_year::TEXT || '_' || v_prov.client_id;
  v_eng_id := 'eng_' || p_tax_year::TEXT || '_' || v_prov.client_id;
  v_case_id := 'case_' || p_tax_year::TEXT || '_' || v_prov.client_id;

  INSERT INTO taxguard_tax_years(id, tenant_id, client_id, tax_year, status)
  VALUES (v_ty_id, p_tenant_id, v_prov.client_id, p_tax_year, 'OPEN');

  INSERT INTO taxguard_engagements(engagement_id, tenant_id, client_id, tax_year, title, engagement_type, engagement_status)
  VALUES (v_eng_id, p_tenant_id, v_prov.client_id, p_tax_year, p_tax_year::TEXT || ' Tax Engagement (' || COALESCE(NULLIF(TRIM(p_taxpayer_type), ''), 'INDIVIDUAL') || ')', 'TAX_PREPARATION', 'active');

  INSERT INTO taxguard_workflow_cases(case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, case_status, stage_statuses, preparer_uid, reviewer_uid)
  VALUES (
    v_case_id,
    p_tenant_id,
    v_prov.client_id,
    v_eng_id,
    p_tax_year,
    1,
    'ACTIVE',
    '{"1":"IN_PROGRESS"}'::jsonb,
    NULL,
    NULL
  );

  UPDATE taxguard_onboarding_dossiers
  SET consent_version = p_consent_version
  WHERE taxguard_onboarding_dossiers.client_id = v_prov.client_id;

  RETURN QUERY SELECT v_prov.identity_id, v_prov.client_id, v_eng_id, v_case_id, p_tax_year;
END;
$fn$;

CREATE OR REPLACE FUNCTION taxguard_create_session(
  p_session_id TEXT,
  p_token_hash TEXT,
  p_identity_id TEXT,
  p_idle_minutes INTEGER DEFAULT 30,
  p_absolute_minutes INTEGER DEFAULT 480,
  p_ip_hash TEXT DEFAULT NULL,
  p_user_agent TEXT DEFAULT NULL
)
RETURNS TABLE(session_id TEXT, identity_id TEXT, tenant_id TEXT, role TEXT, client_id TEXT, idle_expires_at TIMESTAMPTZ, absolute_expires_at TIMESTAMPTZ)
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_ident RECORD;
  v_client_id TEXT;
  v_idle TIMESTAMPTZ;
  v_abs TIMESTAMPTZ;
BEGIN
  SELECT i.id, i.tenant_id, i.role, i.email, i.status
  INTO v_ident
  FROM taxguard_identities i
  WHERE i.id = p_identity_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'IDENTITY_NOT_FOUND';
  END IF;
  IF v_ident.status <> 'active' THEN
    RAISE EXCEPTION 'IDENTITY_NOT_ACTIVE';
  END IF;

  SELECT c.client_id INTO v_client_id
  FROM taxguard_clients c
  WHERE c.identity_id = v_ident.id
  LIMIT 1;

  v_idle := NOW() + make_interval(mins => GREATEST(5, p_idle_minutes));
  v_abs := NOW() + make_interval(mins => GREATEST(15, p_absolute_minutes));

  INSERT INTO taxguard_sessions(
    session_id, token_hash, identity_id, tenant_id, role, client_id, email,
    idle_expires_at, absolute_expires_at, ip_hash, user_agent
  )
  VALUES (
    p_session_id, p_token_hash, v_ident.id, v_ident.tenant_id, v_ident.role, v_client_id, v_ident.email,
    v_idle, v_abs, p_ip_hash, p_user_agent
  );

  RETURN QUERY SELECT p_session_id, v_ident.id, v_ident.tenant_id, v_ident.role, v_client_id, v_idle, v_abs;
END;
$fn$;

CREATE OR REPLACE FUNCTION taxguard_revoke_session(
  p_session_id TEXT,
  p_reason TEXT DEFAULT 'USER_LOGOUT'
)
RETURNS TABLE(revoked BOOLEAN, session_id TEXT, revoked_at TIMESTAMPTZ)
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_now TIMESTAMPTZ := NOW();
BEGIN
  UPDATE taxguard_sessions
  SET revoked_at = COALESCE(taxguard_sessions.revoked_at, v_now),
      revoked_reason = COALESCE(taxguard_sessions.revoked_reason, p_reason)
  WHERE taxguard_sessions.session_id = p_session_id;

  RETURN QUERY SELECT FOUND, p_session_id, v_now;
END;
$fn$;

CREATE OR REPLACE FUNCTION taxguard_schema_readiness()
RETURNS TABLE(authority_table_count INTEGER, rpc_count INTEGER, ready BOOLEAN)
LANGUAGE plpgsql
AS $fn$
DECLARE
  v_tables INTEGER;
  v_rpcs INTEGER;
BEGIN
  SELECT COUNT(*)::INTEGER INTO v_tables
  FROM information_schema.tables
  WHERE table_schema = 'public'
    AND table_name IN (
      'taxguard_identities','taxguard_tenants','taxguard_clients','taxguard_engagements',
      'taxguard_tax_years','taxguard_workflow_cases','taxguard_documents','taxguard_evidence_extractions',
      'taxguard_reviewed_facts','taxguard_journal_entries','taxguard_reconciliations','taxguard_tax_calculations',
      'taxguard_professional_reviews','taxguard_approvals','taxguard_filing_packages','taxguard_monitoring_items',
      'taxguard_renewals','taxguard_annual_rollovers','taxguard_ai_executions','taxguard_notifications',
      'taxguard_audit_log','taxguard_sessions'
    );

  SELECT COUNT(*)::INTEGER INTO v_rpcs
  FROM (VALUES
    ('public.taxguard_provision_client_identity(text,text,text,text,text,text)'),
    ('public.taxguard_register_client_with_onboarding(text,text,text,text,text,text,integer,text)'),
    ('public.taxguard_create_session(text,text,text,integer,integer,text,text)'),
    ('public.taxguard_revoke_session(text,text)')
  ) AS expected(signature)
  JOIN pg_catalog.pg_proc p ON p.oid = pg_catalog.to_regprocedure(expected.signature)
  WHERE p.prokind = 'f' AND pg_catalog.has_function_privilege(p.oid, 'EXECUTE');

  RETURN QUERY SELECT v_tables, v_rpcs, (v_tables = 22 AND v_rpcs = 4);
END;
$fn$;
`;

let schemaApplications = new WeakMap<DbClient, Promise<void>>();

export async function ensureSchema(db: DbClient, force = false): Promise<void> {
  // Production schema changes only arrive through reviewed migrations; 30 of these table names also exist there.
  if (process.env.NODE_ENV === 'production' && db.engine === 'pg') {
    throw Object.assign(new Error('Automatic schema changes are refused in production.'), { code: 'PRODUCTION_SCHEMA_CHANGE_REFUSED' });
  }
  const pending = schemaApplications.get(db);
  if (pending && !force) return pending;
  const apply = (pending ?? Promise.resolve()).then(() => db.exec(SCHEMA_SQL));
  schemaApplications.set(db, apply);
  try {
    await apply;
  } catch (error) {
    if (schemaApplications.get(db) === apply) schemaApplications.delete(db);
    throw error;
  }
}

export function resetSchemaAppliedFlag(): void {
  schemaApplications = new WeakMap();
}
