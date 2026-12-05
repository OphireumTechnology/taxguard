-- =============================================================================
-- PROPOSAL ONLY. REVIEW BEFORE APPLYING TO ANY EXTERNAL DATABASE.
-- TaxGuard Master Recovery 16.0 — Durable Registration Lifecycle & Diagnostics
-- =============================================================================
-- Additive, idempotent, non-destructive migration.
-- Prerequisites:
--   - 20260928000000_taxguard_core_schema.sql
--   - 20261012060000_taxguard_atomic_client_identity.sql
--   - 20261012080000_taxguard_session_transactions.sql
--   - 20261018020000_taxguard_client_id_sequence_initialize.sql
--   - 20261018030000_taxguard_client_onboarding.sql
--   - 20261203000100_taxguard_registration_onboarding.sql
--   - 20261204074900_master_recovery_85_registration_foundation.sql
--   - 20261204120000_taxguard_service_role_identity_grants.sql
--   - docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql
--
-- Security & Privacy Invariants:
--   - Stores ONLY hashed identifiers (email_hash, uid_hash, idempotency_key_hash) and
--     allowlisted stage/state/SQLSTATE diagnostics. Zero plaintext PII or secrets.
--   - RLS enabled; zero grants or policies for PUBLIC, anon, or authenticated.
--   - Least-privilege service_role grants: SELECT, INSERT, UPDATE only (NO DELETE).
--   - Zero DROP TABLE, TRUNCATE, DELETE, or client ID counter resets.
--
-- Rollback:
--   docs/proposed-migrations/rollback/20261205120000_taxguard_registration_lifecycle_diagnostics.rollback.sql
-- =============================================================================

SET LOCAL search_path TO public;

CREATE TABLE IF NOT EXISTS public.taxguard_registration_attempts (
  correlation_id VARCHAR(64) PRIMARY KEY CHECK (correlation_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  tenant_id VARCHAR(128) NOT NULL,
  idempotency_key_hash VARCHAR(80),
  email_hash VARCHAR(80),
  uid_hash VARCHAR(80),
  state VARCHAR(40) NOT NULL CHECK (
    state IN (
      'RECEIVED',
      'VALIDATED',
      'AUTH_PENDING',
      'EMAIL_VERIFICATION_PENDING',
      'IDENTITY_PROVISIONING_PENDING',
      'IDENTITY_PROVISIONED',
      'ONBOARDING_CREATED',
      'COMPLETED',
      'RECOVERY_REQUIRED',
      'FAILED_RETRYABLE',
      'FAILED_TERMINAL'
    )
  ),
  stage VARCHAR(40) NOT NULL CHECK (
    stage IN (
      'VALIDATION',
      'SUPABASE_AUTH',
      'EMAIL_VERIFICATION',
      'SESSION_BRIDGE',
      'IDENTITY_PROVISIONING',
      'ONBOARDING_CREATION',
      'SESSION_CREATION',
      'RECOVERY'
    )
  ),
  provider_error_code VARCHAR(64),
  sql_state VARCHAR(5) CHECK (sql_state IS NULL OR sql_state ~ '^[0-9A-Z]{5}$'),
  failed_db_operation VARCHAR(80),
  transaction_outcome VARCHAR(24) NOT NULL DEFAULT 'NOT_STARTED' CHECK (
    transaction_outcome IN ('NOT_STARTED', 'COMMITTED', 'ROLLED_BACK', 'FAILED')
  ),
  retry_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  provisioning_outcome VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (
    provisioning_outcome IN ('PENDING', 'PROVISIONED', 'RESUMED', 'CONFLICT', 'FAILED', 'NOT_APPLICABLE')
  ),
  email_dispatch_outcome VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE' CHECK (
    email_dispatch_outcome IN ('PENDING', 'SENT', 'VERIFICATION_REQUIRED', 'DISPATCH_UNAVAILABLE', 'NOT_APPLICABLE')
  ),
  http_status INTEGER CHECK (http_status IS NULL OR (http_status BETWEEN 100 AND 599)),
  public_error_code VARCHAR(64),
  transition_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_tenant_state
  ON public.taxguard_registration_attempts (tenant_id, state, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_email_hash
  ON public.taxguard_registration_attempts (tenant_id, email_hash, updated_at DESC)
  WHERE email_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_uid_hash
  ON public.taxguard_registration_attempts (tenant_id, uid_hash, updated_at DESC)
  WHERE uid_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_idempotency
  ON public.taxguard_registration_attempts (idempotency_key_hash)
  WHERE idempotency_key_hash IS NOT NULL;

ALTER TABLE public.taxguard_registration_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.taxguard_registration_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_registration_attempts TO service_role;

DROP POLICY IF EXISTS service_role_all_taxguard_registration_attempts ON public.taxguard_registration_attempts;
CREATE POLICY service_role_all_taxguard_registration_attempts
  ON public.taxguard_registration_attempts
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);
