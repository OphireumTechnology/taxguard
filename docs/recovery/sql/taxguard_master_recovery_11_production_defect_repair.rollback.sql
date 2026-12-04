-- =============================================================================
-- TAXGUARD MASTER RECOVERY 11.0 — NON-DESTRUCTIVE ROLLBACK SCRIPT
-- =============================================================================
-- Purpose: Reverses the function installations and service_role grants applied by
--   docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql
--   WITHOUT dropping any tables or deleting any client, user, identity, or
--   sequence data.
--
-- Safety Invariant:
--   - NEVER drops taxguard_registration_provisions, taxguard_identity_verifications,
--     taxguard_onboarding_dossiers, taxguard_client_onboarding, or
--     taxguard_staff_invitations so live records created after rollout are preserved.
--   - NEVER resets or decrements taxguard_client_id_sequence.
--   - Keeps PUBLIC, anon, and authenticated strictly revoked on all tables.
-- =============================================================================

BEGIN;

SET LOCAL search_path TO public;

-- 1. Drop the 4 canonical registration/session RPCs installed by the repair package
DROP FUNCTION IF EXISTS public.taxguard_register_client_with_onboarding(text, text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_provision_client_identity(text, text, text, text);
DROP FUNCTION IF EXISTS public.taxguard_create_session(text, text, text, bigint, bigint, text, integer);
DROP FUNCTION IF EXISTS public.taxguard_revoke_session(text, text);

-- 2. Revoke the newly added service_role table privileges on Defects 1-5 tables
REVOKE ALL ON TABLE
  public.taxguard_client_id_sequence,
  public.taxguard_users,
  public.taxguard_registration_provisions,
  public.taxguard_identity_verifications,
  public.taxguard_onboarding_dossiers
FROM service_role;

-- 3. Drop the RLS policies created on Defects 1-5 tables
DROP POLICY IF EXISTS service_role_all_taxguard_client_id_sequence ON public.taxguard_client_id_sequence;
DROP POLICY IF EXISTS service_role_all_taxguard_users ON public.taxguard_users;
DROP POLICY IF EXISTS service_role_all_taxguard_registration_provisions ON public.taxguard_registration_provisions;
DROP POLICY IF EXISTS service_role_all_taxguard_identity_verifications ON public.taxguard_identity_verifications;
DROP POLICY IF EXISTS service_role_all_taxguard_onboarding_dossiers ON public.taxguard_onboarding_dossiers;

-- 4. Keep PUBLIC, anon, and authenticated strictly revoked
REVOKE ALL ON TABLE
  public.taxguard_identities,
  public.taxguard_members,
  public.taxguard_clients,
  public.taxguard_sessions,
  public.taxguard_client_id_sequence,
  public.taxguard_users,
  public.taxguard_registration_provisions,
  public.taxguard_identity_verifications,
  public.taxguard_onboarding_dossiers,
  public.taxguard_staff_invitations
FROM PUBLIC, anon, authenticated;

COMMIT;
