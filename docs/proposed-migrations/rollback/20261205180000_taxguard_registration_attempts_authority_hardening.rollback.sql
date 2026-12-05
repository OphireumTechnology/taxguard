-- ============================================================================
-- Non-Destructive Rollback: 20261205180000_taxguard_registration_attempts_authority_hardening
-- Preserves all diagnostic rows and retention data; removes only the Phase 04
-- transition guard trigger, helper function, and unique idempotency index.
-- ============================================================================

DROP TRIGGER IF EXISTS trg_tg_reg_attempts_guard_transition ON public.taxguard_registration_attempts;
DROP FUNCTION IF EXISTS public.taxguard_registration_attempts_guard_transition();
DROP INDEX IF EXISTS public.idx_tg_reg_attempts_tenant_idempotency_uniq;
DROP INDEX IF EXISTS public.idx_tg_reg_attempts_retention_until;
