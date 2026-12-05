-- ============================================================================
-- TaxGuard Master Development 18.0 — Read-Only Production Commissioning Verification
-- Target Supabase Project: yialkjanoxqrlcsbykzc
-- Mode: STRICTLY READ-ONLY (zero writes, zero DDL, zero destructive statements)
-- ============================================================================

-- 1. Verify required core & registration tables exist with RLS enabled & forced
SELECT
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
  AND c.relname IN (
    'taxguard_identities',
    'taxguard_members',
    'taxguard_sessions',
    'taxguard_clients',
    'taxguard_client_onboarding',
    'taxguard_registration_attempts'
  )
ORDER BY c.relname;

-- 2. Verify permanent registration attempt authority columns, trigger & indexes
SELECT
  column_name,
  data_type,
  is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'taxguard_registration_attempts'
  AND column_name IN ('correlation_id', 'tenant_id', 'idempotency_key_hash', 'email_hash', 'uid_hash', 'state', 'retention_until', 'created_at', 'updated_at')
ORDER BY column_name;

SELECT
  t.tgname AS trigger_name,
  c.relname AS table_name,
  p.proname AS function_name,
  p.prosecdef AS security_definer
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_proc p ON p.oid = t.tgfoid
WHERE c.relname = 'taxguard_registration_attempts'
  AND NOT t.tgisinternal;

SELECT
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename = 'taxguard_registration_attempts'
ORDER BY indexname;

-- 3. Verify canonical registration & session RPCs exist with SECURITY DEFINER
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'taxguard_next_client_id',
    'taxguard_provision_client_identity',
    'taxguard_create_session',
    'taxguard_revoke_session',
    'taxguard_registration_attempts_guard_transition'
  )
ORDER BY p.proname;

-- 4. Verify least-privilege grants (zero anon/authenticated; zero service_role DELETE/TRUNCATE on attempts)
SELECT
  table_name,
  grantee,
  string_agg(privilege_type, ', ' ORDER BY privilege_type) AS privileges
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND table_name IN (
    'taxguard_identities',
    'taxguard_members',
    'taxguard_sessions',
    'taxguard_clients',
    'taxguard_client_onboarding',
    'taxguard_registration_attempts'
  )
  AND grantee IN ('PUBLIC', 'anon', 'authenticated', 'service_role')
GROUP BY table_name, grantee
ORDER BY table_name, grantee;

-- 5. Verify existing client records & permanent client IDs are intact (counts only — zero PII)
SELECT
  COUNT(*) AS total_clients,
  COUNT(DISTINCT client_id) AS distinct_client_ids
FROM public.taxguard_clients;
