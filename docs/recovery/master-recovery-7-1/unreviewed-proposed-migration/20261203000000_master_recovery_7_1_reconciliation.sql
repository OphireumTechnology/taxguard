-- TaxGuard AI — Master Recovery 7.1 Additive Reconciliation Migration
-- Version: 20261203000000
-- Strictly additive & idempotent. Does NOT alter or rewrite any historical
-- supabase/migrations/* (14 files) or docs/proposed-migrations/* (108 files) checksums.
-- DO NOT APPLY TO PRODUCTION WITHOUT OWNER CHANGE-CONTROL SIGN-OFF.

BEGIN;

CREATE TABLE IF NOT EXISTS taxguard_registration_provisions (
  provision_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL UNIQUE REFERENCES taxguard_users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL UNIQUE,
  dossier_id TEXT,
  case_id TEXT,
  idempotency_key TEXT UNIQUE,
  state TEXT NOT NULL DEFAULT 'IDENTITY_CREATED'
    CHECK (state IN ('IDENTITY_CREATED', 'CLIENT_CREATED', 'DOSSIER_CREATED', 'COMPLETED')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_dispatch_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (email_dispatch_status IN ('PENDING', 'VERIFIED_LOCAL_DEV', 'DISPATCH_UNAVAILABLE', 'SENT')),
  consent_version TEXT NOT NULL DEFAULT 'v2026.1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS taxguard_identity_verifications (
  verification_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL
    CHECK (document_type IN ('DRIVERS_LICENSE', 'PASSPORT', 'STATE_ID', 'MILITARY_ID')),
  document_last4 VARCHAR(4) NOT NULL,
  issuing_jurisdiction TEXT NOT NULL,
  ssn_itin_last4 VARCHAR(4),
  selfie_attestation BOOLEAN NOT NULL DEFAULT FALSE,
  evidence_sha256 CHAR(64) NOT NULL,
  status TEXT NOT NULL DEFAULT 'SUBMITTED'
    CHECK (status IN ('SUBMITTED', 'VERIFIED', 'REQUIRES_RESUBMISSION', 'REJECTED')),
  reviewed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id)
);

CREATE TABLE IF NOT EXISTS taxguard_accounting_sync_receipts (
  receipt_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  entry_id TEXT NOT NULL REFERENCES taxguard_ledger_entries(entry_id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('QUICKBOOKS', 'XERO', 'GENERIC_ERP')),
  idempotency_key TEXT NOT NULL,
  evidence_sha256 CHAR(64) NOT NULL,
  prepared_by TEXT NOT NULL,
  authorized_by TEXT NOT NULL,
  authorized_role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'AUTHORIZED'
    CHECK (status IN ('AUTHORIZED', 'DISPATCH_BLOCKED_PROVIDER_UNCONFIGURED', 'PENDING_UNKNOWN', 'CONFIRMED', 'RECONCILED_FAILED')),
  provider_receipt_id TEXT,
  ambiguous_outcome_locked BOOLEAN NOT NULL DEFAULT FALSE,
  reconciled_by TEXT,
  reconciliation_notes TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (authorized_by <> prepared_by),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE OR REPLACE FUNCTION taxguard_prevent_posted_journal_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.status = 'POSTED' THEN
    RAISE EXCEPTION 'POSTED_JOURNAL_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION taxguard_prevent_posted_line_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
BEGIN
  SELECT status INTO parent_status FROM taxguard_ledger_entries WHERE entry_id = OLD.entry_id;
  IF parent_status = 'POSTED' THEN
    RAISE EXCEPTION 'POSTED_JOURNAL_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_taxguard_posted_journal_immutable ON taxguard_ledger_entries;
CREATE TRIGGER trg_taxguard_posted_journal_immutable
BEFORE UPDATE OR DELETE ON taxguard_ledger_entries
FOR EACH ROW EXECUTE FUNCTION taxguard_prevent_posted_journal_mutation();

DROP TRIGGER IF EXISTS trg_taxguard_posted_line_immutable ON taxguard_ledger_lines;
CREATE TRIGGER trg_taxguard_posted_line_immutable
BEFORE UPDATE OR DELETE ON taxguard_ledger_lines
FOR EACH ROW EXECUTE FUNCTION taxguard_prevent_posted_line_mutation();

ALTER TABLE taxguard_registration_provisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxguard_identity_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE taxguard_accounting_sync_receipts ENABLE ROW LEVEL SECURITY;

INSERT INTO taxguard_schema_migrations (version, description, checksum)
VALUES (
  '20261203000000_master_recovery_7_1_reconciliation',
  'Additive client registration provisioning, identity verification, posted journal immutability triggers, and external accounting sync receipts',
  'master_recovery_7_1_additive'
)
ON CONFLICT (version) DO NOTHING;

COMMIT;
