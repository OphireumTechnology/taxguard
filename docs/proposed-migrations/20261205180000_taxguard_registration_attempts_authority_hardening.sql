-- ============================================================================
-- TaxGuard Master Development 18.0 (Phase 04)
-- Permanent Registration Attempt Authority Hardening
-- ============================================================================
-- Additive, idempotent, non-destructive hardening over
-- 20261205120000_taxguard_registration_lifecycle_diagnostics.sql:
--   1. Explicit 90-day retention governance (`retention_until` + index).
--   2. Database-level duplicate-request protection via unique partial index
--      on (tenant_id, idempotency_key_hash).
--   3. BEFORE UPDATE transition & immutability guard trigger enforcing
--      canonical 11-state transitions, terminal-state lock, immutable
--      correlation_id/tenant_id/created_at, and monotonic updated_at —
--      enforced even against service_role (defense in depth beyond RLS).
--   4. Re-asserts zero PUBLIC/anon/authenticated privileges and least-privilege
--      service_role grants (SELECT, INSERT, UPDATE only; zero DELETE/TRUNCATE).
-- Rollback: docs/proposed-migrations/rollback/20261205180000_taxguard_registration_attempts_authority_hardening.rollback.sql
-- ============================================================================

ALTER TABLE public.taxguard_registration_attempts
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days');

CREATE INDEX IF NOT EXISTS idx_tg_reg_attempts_retention_until
  ON public.taxguard_registration_attempts (retention_until);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tg_reg_attempts_tenant_idempotency_uniq
  ON public.taxguard_registration_attempts (tenant_id, idempotency_key_hash)
  WHERE idempotency_key_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION public.taxguard_registration_attempts_guard_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  allowed BOOLEAN := FALSE;
BEGIN
  -- Immutable identity & audit timestamp fields
  IF NEW.correlation_id IS DISTINCT FROM OLD.correlation_id THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_CORRELATION_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_TENANT_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_CREATED_AT_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;

  IF NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_UPDATED_AT_REGRESSION' USING ERRCODE = 'P0001';
  END IF;

  -- Idempotent same-state update allowed only for non-terminal states
  IF NEW.state = OLD.state THEN
    IF OLD.state IN ('COMPLETED', 'FAILED_TERMINAL') THEN
      RAISE EXCEPTION 'REGISTRATION_ATTEMPT_TERMINAL_IMMUTABLE' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;

  -- Terminal states cannot transition to any other state
  IF OLD.state IN ('COMPLETED', 'FAILED_TERMINAL') THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_TERMINAL_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;

  allowed := CASE OLD.state
    WHEN 'RECEIVED' THEN NEW.state IN ('VALIDATED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'VALIDATED' THEN NEW.state IN ('AUTH_PENDING', 'IDENTITY_PROVISIONING_PENDING', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'AUTH_PENDING' THEN NEW.state IN ('EMAIL_VERIFICATION_PENDING', 'IDENTITY_PROVISIONING_PENDING', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'EMAIL_VERIFICATION_PENDING' THEN NEW.state IN ('IDENTITY_PROVISIONING_PENDING', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'IDENTITY_PROVISIONING_PENDING' THEN NEW.state IN ('IDENTITY_PROVISIONED', 'ONBOARDING_CREATED', 'COMPLETED', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'IDENTITY_PROVISIONED' THEN NEW.state IN ('ONBOARDING_CREATED', 'COMPLETED', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'ONBOARDING_CREATED' THEN NEW.state IN ('COMPLETED', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'RECOVERY_REQUIRED' THEN NEW.state IN ('IDENTITY_PROVISIONING_PENDING', 'IDENTITY_PROVISIONED', 'ONBOARDING_CREATED', 'COMPLETED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'FAILED_RETRYABLE' THEN NEW.state IN ('VALIDATED', 'AUTH_PENDING', 'EMAIL_VERIFICATION_PENDING', 'IDENTITY_PROVISIONING_PENDING', 'RECOVERY_REQUIRED', 'FAILED_TERMINAL')
    ELSE FALSE
  END;

  IF NOT allowed THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_INVALID_TRANSITION:%->%', OLD.state, NEW.state USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tg_reg_attempts_guard_transition ON public.taxguard_registration_attempts;
CREATE TRIGGER trg_tg_reg_attempts_guard_transition
  BEFORE UPDATE ON public.taxguard_registration_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.taxguard_registration_attempts_guard_transition();

REVOKE ALL ON FUNCTION public.taxguard_registration_attempts_guard_transition() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.taxguard_registration_attempts_guard_transition() FROM anon;
    REVOKE ALL ON TABLE public.taxguard_registration_attempts FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON FUNCTION public.taxguard_registration_attempts_guard_transition() FROM authenticated;
    REVOKE ALL ON TABLE public.taxguard_registration_attempts FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    REVOKE DELETE, TRUNCATE ON TABLE public.taxguard_registration_attempts FROM service_role;
    GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_registration_attempts TO service_role;
  END IF;
END
$$;
