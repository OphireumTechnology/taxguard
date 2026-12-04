-- TaxGuard Master Recovery 10.0: Least-privilege service_role identity & registration grants.
-- REVIEW ONLY; additive, idempotent, transactional.
--
-- Root cause addressed (Section 5 — Identity Store Permission Remediation):
--   1. Core schema (20260928000000) enabled RLS and defined service_role RLS policies on
--      taxguard_identities, taxguard_members, taxguard_clients, taxguard_sessions,
--      taxguard_client_id_sequence, and taxguard_audit_log, but did not emit explicit
--      table/sequence GRANTs to service_role. When executed under custom migration roles
--      or after REVOKE ALL FROM PUBLIC, PostgREST / service_role queries can fail with
--      SQLSTATE 42501 ("permission denied for table taxguard_identities").
--   2. Master Recovery 8.5 registration foundation (20261204074900) created taxguard_users,
--      taxguard_registration_provisions, taxguard_identity_verifications, and
--      taxguard_onboarding_dossiers with RLS enabled and client roles revoked, but omitted
--      explicit service_role table grants and service_role RLS policies.
--
-- Security invariants preserved:
--   - Zero grants to PUBLIC, anon, or authenticated.
--   - Preserves existing Data API lockdown (20261014490000): authenticated keeps SELECT-only
--     on taxguard_clients and taxguard_cases for private storage policies; anon has zero access.
--   - Does NOT grant EXECUTE on internal-only helper functions (e.g. taxguard_session_actor).
--   - Does NOT reset or decrement taxguard_client_id_sequence; only ensures the 'primary' row exists.
--
-- Rollback: docs/proposed-migrations/rollback/20261204120000_taxguard_service_role_identity_grants.rollback.sql

GRANT USAGE ON SCHEMA public TO service_role;

DO $$
DECLARE
  r record;
BEGIN
  -- Grant least-privilege DML on all TaxGuard and AI tables/views to service_role only.
  FOR r IN
    SELECT c.oid::regclass AS rel
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm')
      AND (c.relname LIKE 'taxguard\_%' OR c.relname LIKE 'ai\_%')
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO service_role', r.rel);
  END LOOP;

  -- Grant sequence usage/select on all TaxGuard and AI sequences to service_role only.
  FOR r IN
    SELECT c.oid::regclass AS rel
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind = 'S'
      AND (c.relname LIKE 'taxguard\_%' OR c.relname LIKE 'ai\_%')
  LOOP
    EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %s TO service_role', r.rel);
  END LOOP;
END $$;

-- Explicit RLS policies for service_role on Master Recovery 8.5 registration foundation tables.
DROP POLICY IF EXISTS service_role_all_taxguard_users ON public.taxguard_users;
CREATE POLICY service_role_all_taxguard_users
  ON public.taxguard_users
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_registration_provisions ON public.taxguard_registration_provisions;
CREATE POLICY service_role_all_taxguard_registration_provisions
  ON public.taxguard_registration_provisions
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_identity_verifications ON public.taxguard_identity_verifications;
CREATE POLICY service_role_all_taxguard_identity_verifications
  ON public.taxguard_identity_verifications
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_onboarding_dossiers ON public.taxguard_onboarding_dossiers;
CREATE POLICY service_role_all_taxguard_onboarding_dossiers
  ON public.taxguard_onboarding_dossiers
  FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- Re-assert strict revocation from client-facing roles on sensitive identity & registration tables.
REVOKE ALL ON TABLE
  public.taxguard_identities,
  public.taxguard_members,
  public.taxguard_sessions,
  public.taxguard_client_id_sequence,
  public.taxguard_users,
  public.taxguard_registration_provisions,
  public.taxguard_identity_verifications,
  public.taxguard_onboarding_dossiers
FROM PUBLIC, anon, authenticated;

-- Ensure canonical identity, registration, and session entrypoint RPCs are executable by service_role only.
GRANT EXECUTE ON FUNCTION public.taxguard_provision_client_identity(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_register_client_with_onboarding(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_create_session(text, text, text, bigint, bigint, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_revoke_session(text, text) TO service_role;

-- Ensure the primary client ID sequence counter row exists without altering any existing issued value.
INSERT INTO public.taxguard_client_id_sequence(id, current_sequence, last_issued_client_id)
  VALUES ('primary', 0, NULL)
  ON CONFLICT (id) DO NOTHING;
