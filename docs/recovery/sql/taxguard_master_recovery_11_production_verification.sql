-- =============================================================================
-- TAXGUARD MASTER RECOVERY 11.0 — POST-REPAIR PRODUCTION VERIFICATION SQL
-- =============================================================================
-- Read-only verification queries for Supabase production ref yialkjanoxqrlcsbykzc.
-- Safe to run repeatedly; performs zero writes and exposes zero PII or secrets.
-- =============================================================================

-- 1. Verify all 9 identity/registration/session tables exist, have RLS enabled,
--    have least-privilege service_role grants (zero DELETE), and zero anon/authenticated access.
SELECT
  t.table_name,
  c.relrowsecurity AS rls_enabled,
  has_table_privilege('service_role', 'public.' || t.table_name, 'SELECT') AS sr_select,
  has_table_privilege('service_role', 'public.' || t.table_name, 'INSERT') AS sr_insert,
  has_table_privilege('service_role', 'public.' || t.table_name, 'UPDATE') AS sr_update,
  has_table_privilege('service_role', 'public.' || t.table_name, 'DELETE') AS sr_delete_must_be_false,
  has_table_privilege('anon', 'public.' || t.table_name, 'SELECT') AS anon_select_must_be_false,
  has_table_privilege('authenticated', 'public.' || t.table_name, 'SELECT') AS auth_select_must_be_false
FROM unnest(ARRAY[
  'taxguard_identities',
  'taxguard_members',
  'taxguard_clients',
  'taxguard_sessions',
  'taxguard_client_id_sequence',
  'taxguard_users',
  'taxguard_registration_provisions',
  'taxguard_identity_verifications',
  'taxguard_onboarding_dossiers'
]) AS t(table_name)
LEFT JOIN pg_class c
  ON c.relname = t.table_name
 AND c.relnamespace = 'public'::regnamespace
ORDER BY t.table_name;

-- 2. Verify all 4 canonical RPC functions exist, are SECURITY DEFINER with pinned search_path,
--    and are executable ONLY by service_role.
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config_must_pin_search_path,
  has_function_privilege('service_role', p.oid, 'EXECUTE') AS sr_exec,
  has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec_must_be_false,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec_must_be_false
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

-- 3. Verify primary client ID sequence counter is monotonic and >= max issued numeric ID.
WITH issued AS (
  SELECT client_id::bigint AS n FROM public.taxguard_clients WHERE client_id ~ '^[0-9]{3,9}$'
  UNION ALL
  SELECT client_id::bigint AS n FROM public.taxguard_members WHERE client_id ~ '^[0-9]{3,9}$'
  UNION ALL
  SELECT (user_data->>'clientId')::bigint AS n FROM public.taxguard_identities WHERE user_data->>'clientId' ~ '^[0-9]{3,9}$'
  UNION ALL
  SELECT client_id::bigint AS n FROM public.taxguard_registration_provisions WHERE client_id ~ '^[0-9]{3,9}$'
)
SELECT
  s.id,
  s.current_sequence,
  s.last_issued_client_id,
  COALESCE((SELECT max(n) FROM issued), 0) AS max_existing_numeric_client_id,
  (s.current_sequence >= COALESCE((SELECT max(n) FROM issued), 0)) AS counter_is_safe
FROM public.taxguard_client_id_sequence s
WHERE s.id = 'primary';

-- 4. Verify zero duplicate (tenant_id, owner_uid) client ownership rows exist.
SELECT count(*) AS duplicate_client_owner_groups_must_be_zero
FROM (
  SELECT tenant_id, owner_uid
  FROM public.taxguard_clients
  GROUP BY tenant_id, owner_uid
  HAVING count(*) > 1
) dup;
