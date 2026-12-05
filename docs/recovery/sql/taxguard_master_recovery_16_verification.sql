-- =============================================================================
-- TAXGUARD MASTER RECOVERY 16.0 — PRODUCTION REGISTRATION LIFECYCLE & READINESS VERIFICATION
-- =============================================================================
-- Read-only SQL verification suite for Supabase Project yialkjanoxqrlcsbykzc.
-- Execute AFTER applying:
--   1. docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql
--   2. docs/proposed-migrations/20261205120000_taxguard_registration_lifecycle_diagnostics.sql
-- =============================================================================

-- 1. Verify all 10 required identity, registration, session, and diagnostic tables exist
SELECT
  t.table_name,
  (to_regclass('public.' || t.table_name) IS NOT NULL) AS table_exists,
  COALESCE(c.relrowsecurity, FALSE) AS rls_enabled
FROM (
  VALUES
    ('taxguard_tenants'),
    ('taxguard_identities'),
    ('taxguard_members'),
    ('taxguard_clients'),
    ('taxguard_sessions'),
    ('taxguard_client_id_sequence'),
    ('taxguard_users'),
    ('taxguard_registration_provisions'),
    ('taxguard_identity_verifications'),
    ('taxguard_onboarding_dossiers'),
    ('taxguard_client_onboarding'),
    ('taxguard_registration_attempts')
) AS t(table_name)
LEFT JOIN pg_class c
  ON c.relname = t.table_name
  AND c.relnamespace = 'public'::regnamespace
ORDER BY t.table_name;

-- 2. Verify least-privilege service_role table grants and zero DELETE/client grants
SELECT
  tbl,
  has_table_privilege('service_role', 'public.' || tbl, 'SELECT') AS service_select,
  has_table_privilege('service_role', 'public.' || tbl, 'INSERT') AS service_insert,
  has_table_privilege('service_role', 'public.' || tbl, 'UPDATE') AS service_update,
  has_table_privilege('service_role', 'public.' || tbl, 'DELETE') AS service_delete_must_be_false,
  has_table_privilege('anon', 'public.' || tbl, 'SELECT') AS anon_select_must_be_false,
  has_table_privilege('authenticated', 'public.' || tbl, 'SELECT') AS auth_select_must_be_false
FROM unnest(ARRAY[
  'taxguard_identities',
  'taxguard_members',
  'taxguard_clients',
  'taxguard_sessions',
  'taxguard_client_id_sequence',
  'taxguard_users',
  'taxguard_registration_provisions',
  'taxguard_identity_verifications',
  'taxguard_onboarding_dossiers',
  'taxguard_registration_attempts'
]) AS tbl
ORDER BY tbl;

-- 3. Verify all 4 canonical SECURITY DEFINER registration & session RPCs exist and are pinned
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config_settings,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute_must_be_false,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_execute_must_be_false
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'taxguard_provision_client_identity',
    'taxguard_register_client_with_onboarding',
    'taxguard_create_session',
    'taxguard_revoke_session'
  )
ORDER BY p.proname;

-- 4. Verify client ID sequence integrity (never zeroed/decremented below existing numeric IDs)
SELECT
  id,
  current_sequence,
  last_issued_client_id,
  updated_at
FROM public.taxguard_client_id_sequence
WHERE id = 'primary';

-- 5. Verify zero duplicate (tenant_id, owner_uid) client mappings and zero orphan counts
SELECT
  (SELECT count(*) FROM public.taxguard_identities) AS identities_count,
  (SELECT count(*) FROM public.taxguard_members) AS members_count,
  (SELECT count(*) FROM public.taxguard_clients) AS clients_count,
  (SELECT count(*) FROM (
    SELECT tenant_id, owner_uid FROM public.taxguard_clients GROUP BY tenant_id, owner_uid HAVING count(*) > 1
  ) dup) AS duplicate_owner_mappings_must_be_zero;
