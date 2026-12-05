-- =============================================================================
-- ROLLBACK / FORWARD-SAFE REVOCATION
-- TaxGuard Master Recovery 16.0 — Registration Lifecycle Diagnostics
-- =============================================================================
-- Non-destructive rollback: revokes access and leaves historical diagnostic rows
-- intact for post-incident forensics. Never executes DROP TABLE or DELETE.
-- =============================================================================

BEGIN;
SET LOCAL search_path TO public;

REVOKE ALL ON TABLE public.taxguard_registration_attempts FROM PUBLIC, anon, authenticated, service_role;
DROP POLICY IF EXISTS service_role_all_taxguard_registration_attempts ON public.taxguard_registration_attempts;

COMMIT;
