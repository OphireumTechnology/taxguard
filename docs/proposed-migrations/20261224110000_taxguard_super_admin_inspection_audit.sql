-- ============================================================================
-- TaxGuard MC34 (gap R8): durable audit of super administrator inspections
-- ============================================================================
-- Proposal only: requires owner review before staging. No table or row changes.
-- Opening a dashboard in the super administrator console writes one entry to
-- taxguard_audit_log. Until now that entry lived in server memory and was lost
-- on restart. The person must be an active super administrator with a live MFA
-- session, proven by the hash of the session token. It grants nothing.
-- Rollback: docs/proposed-migrations/rollback/20261224110000_taxguard_super_admin_inspection_audit.rollback.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.taxguard_super_admin_record_view(p_tenant text, p_actor text, p_hash text, p_dashboard text, p_mode text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE actor record; entry uuid;
BEGIN
  SELECT * INTO actor FROM public.taxguard_session_actor(p_tenant, p_actor, p_hash);
  IF actor.actor_role NOT IN ('super_admin','super_administrator') THEN RAISE EXCEPTION 'SUPER_ADMIN_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF p_dashboard IS NULL OR p_dashboard !~ '^[a-z][a-z_]{1,63}$' OR p_mode IS NULL OR p_mode !~ '^[a-z][a-z_]{1,31}$' THEN
    RAISE EXCEPTION 'SUPER_ADMIN_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'DASHBOARD_INSPECTION_VIEW', p_actor, actor.actor_role, jsonb_build_object('dashboard', p_dashboard, 'mode', p_mode, 'sessionId', actor.actor_session))
    RETURNING id INTO entry;
  RETURN jsonb_build_object('auditId', entry);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_super_admin_record_view(text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_super_admin_record_view(text,text,text,text,text) TO service_role;
