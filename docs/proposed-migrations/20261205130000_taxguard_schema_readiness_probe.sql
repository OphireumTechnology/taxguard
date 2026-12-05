-- PROPOSAL. Review before applying to any external database.
-- Master Development 17.5, Phase 04: database-backed schema verification for the production route cutover gate
-- (src/server/routeCutover.ts) and the production practice store activation (practiceStoreConfig.ts).
--
-- Read-only: one STABLE function that reads the system catalogs and, when present, the Supabase migration history.
-- It never creates, changes or deletes a business record, takes no locks beyond catalog reads, and returns only
-- names, booleans and version strings (no row data, no definitions, no grants text).
--
-- Reports, for each requested object:
--   functions:  exists in schema public; service_role holds EXECUTE; anon/authenticated hold EXECUTE (must be false)
--   tables:     exists in schema public; row-level security enabled; service_role privileges; client access (anon any, authenticated write)
--   migrations: version recorded in supabase_migrations.schema_migrations ('history' = false when that table is absent)
--
-- Callable by service_role only. Rollback: docs/proposed-migrations/rollback/20261205130000_taxguard_schema_readiness_probe.rollback.sql
CREATE OR REPLACE FUNCTION public.taxguard_schema_readiness(
  p_functions text[], p_tables text[], p_migrations text[]
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  fns jsonb := '{}'::jsonb;
  tbls jsonb := '{}'::jsonb;
  migs jsonb := '{}'::jsonb;
  has_history boolean;
  obj text;
  rel oid;
  recorded boolean;
BEGIN
  IF coalesce(cardinality(p_functions), 0) + coalesce(cardinality(p_tables), 0) + coalesce(cardinality(p_migrations), 0) > 400 THEN
    RAISE EXCEPTION 'SCHEMA_PROBE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(coalesce(p_functions, '{}') || coalesce(p_tables, '{}')) n WHERE n IS NULL OR n !~ '^[a-z_][a-z0-9_]{0,62}$')
     OR EXISTS (SELECT 1 FROM unnest(coalesce(p_migrations, '{}')) v WHERE v IS NULL OR v !~ '^[0-9]{14}$') THEN
    RAISE EXCEPTION 'SCHEMA_PROBE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;

  FOREACH obj IN ARRAY coalesce(p_functions, '{}') LOOP
    fns := fns || jsonb_build_object(obj, (
      SELECT jsonb_build_object(
        'exists', count(*) > 0,
        'serviceRoleExecute', coalesce(bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE')), false),
        'clientExecute', coalesce(bool_or(has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')), false))
      FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
      WHERE ns.nspname = 'public' AND p.proname = obj));
  END LOOP;

  FOREACH obj IN ARRAY coalesce(p_tables, '{}') LOOP
    SELECT c.oid INTO rel FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'public' AND c.relname = obj AND c.relkind IN ('r', 'p');
    IF rel IS NULL THEN
      tbls := tbls || jsonb_build_object(obj, jsonb_build_object('exists', false));
    ELSE
      tbls := tbls || jsonb_build_object(obj, (
        SELECT jsonb_build_object('exists', true, 'rowLevelSecurity', c.relrowsecurity,
          'serviceRoleSelect', has_table_privilege('service_role', c.oid, 'SELECT'),
          'serviceRoleInsert', has_table_privilege('service_role', c.oid, 'INSERT'),
          'serviceRoleUpdate', has_table_privilege('service_role', c.oid, 'UPDATE'),
          -- The Data API lock-down rule (20261014490000): anon has no access and authenticated writes nothing. A remaining
          -- authenticated SELECT is guarded by row-level security (the vault storage policies read cases and clients).
          'clientAccess', has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
                          OR has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE'))
        FROM pg_class c WHERE c.oid = rel));
    END IF;
    rel := NULL;
  END LOOP;

  has_history := to_regclass('supabase_migrations.schema_migrations') IS NOT NULL;
  IF has_history THEN
    FOREACH obj IN ARRAY coalesce(p_migrations, '{}') LOOP
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = $1)' INTO recorded USING obj;
      migs := migs || jsonb_build_object(obj, recorded);
    END LOOP;
  END IF;

  RETURN jsonb_build_object('functions', fns, 'tables', tbls, 'migrations', migs, 'history', has_history);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_schema_readiness(text[], text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_schema_readiness(text[], text[], text[]) TO service_role;
