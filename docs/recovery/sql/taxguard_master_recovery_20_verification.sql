-- =============================================================================
-- TAXGUARD MASTER RECOVERY 20.0 — READ-ONLY POST-COMMISSIONING VERIFICATION
-- =============================================================================
-- Execute against Supabase project yialkjanoxqrlcsbykzc AFTER applying
-- docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql.
-- Strictly READ-ONLY: zero INSERT, UPDATE, DELETE, ALTER, DROP, or TRUNCATE.
-- =============================================================================

-- 1. Verify all 5 required registration, session, and readiness probe RPCs exist
--    and are executable ONLY by service_role (zero anon/authenticated EXECUTE).
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS security_definer,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_role_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_execute,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated_execute
FROM pg_proc p
JOIN pg_namespace ns ON ns.oid = p.pronamespace
WHERE ns.nspname = 'public'
  AND p.proname IN (
    'taxguard_provision_client_identity',
    'taxguard_register_client_with_onboarding',
    'taxguard_create_session',
    'taxguard_revoke_session',
    'taxguard_schema_readiness'
  )
ORDER BY p.proname;

-- 2. Verify all required registration/identity/session/diagnostics tables exist,
--    have RLS enabled, grant least-privilege service_role access (zero DELETE),
--    and grant ZERO privileges to anon or authenticated.
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  has_table_privilege('service_role', c.oid, 'SELECT') AS sr_select,
  has_table_privilege('service_role', c.oid, 'INSERT') AS sr_insert,
  has_table_privilege('service_role', c.oid, 'UPDATE') AS sr_update,
  has_table_privilege('service_role', c.oid, 'DELETE') AS sr_delete,
  has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS anon_any,
  has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE') AS authenticated_any
FROM pg_class c
JOIN pg_namespace ns ON ns.oid = c.relnamespace
WHERE ns.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND c.relname IN (
    'taxguard_tenants',
    'taxguard_identities',
    'taxguard_members',
    'taxguard_clients',
    'taxguard_client_id_sequence',
    'taxguard_sessions',
    'taxguard_staff_invitations',
    'taxguard_client_onboarding',
    'taxguard_users',
    'taxguard_registration_provisions',
    'taxguard_identity_verifications',
    'taxguard_onboarding_dossiers',
    'taxguard_registration_attempts',
    'taxguard_audit_log'
  )
ORDER BY c.relname;

-- 3. Verify read-only catalog probe output directly for the registration surface.
SELECT public.taxguard_schema_readiness(
  ARRAY[
    'taxguard_provision_client_identity',
    'taxguard_register_client_with_onboarding',
    'taxguard_create_session',
    'taxguard_revoke_session',
    'taxguard_schema_readiness'
  ],
  ARRAY[
    'taxguard_tenants',
    'taxguard_identities',
    'taxguard_members',
    'taxguard_clients',
    'taxguard_client_id_sequence',
    'taxguard_sessions',
    'taxguard_registration_attempts'
  ],
  ARRAY[]::text[]
) AS registration_readiness_probe;

-- 4. Verify active tenant record, primary client ID sequence counter (non-negative),
--    and non-PII record counts (zero emails or user PII exposed).
SELECT
  (SELECT count(*) FROM public.taxguard_tenants WHERE status = 'active') AS active_tenants,
  (SELECT current_sequence FROM public.taxguard_client_id_sequence WHERE id = 'primary') AS primary_client_id_sequence,
  (SELECT last_issued_client_id FROM public.taxguard_client_id_sequence WHERE id = 'primary') AS last_issued_client_id,
  (SELECT count(*) FROM public.taxguard_identities) AS identities_count,
  (SELECT count(*) FROM public.taxguard_clients) AS clients_count,
  (SELECT count(*) FROM public.taxguard_members) AS members_count,
  (SELECT count(*) FROM public.taxguard_sessions) AS sessions_count,
  (SELECT count(*) FROM public.taxguard_registration_attempts) AS registration_attempts_count;

-- 5. Verify transition guard trigger & unique idempotency index on taxguard_registration_attempts.
SELECT tgname AS trigger_name, tgenabled AS enabled
FROM pg_trigger
WHERE tgrelid = 'public.taxguard_registration_attempts'::regclass
  AND NOT tgisinternal;

SELECT indexname
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'taxguard_registration_attempts'
ORDER BY indexname;
