-- PROPOSAL. Review before applying to any external database.
-- Rollback: disable TAXGUARD_STAGE_ONE_STORE and drop the wrapper; retain dossier data.
CREATE OR REPLACE FUNCTION public.taxguard_register_client_with_onboarding(
  p_tenant text, p_uid text, p_email text, p_name text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  result jsonb;
  registered_client text;
BEGIN
  result := public.taxguard_provision_client_identity(p_tenant, p_uid, p_email, p_name);
  registered_client := result->>'clientId';
  IF NOT public.taxguard_onb_client_owner(p_tenant, registered_client, p_uid) THEN
    RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;

  IF upper(coalesce(result->'user'->>'onboardingStatus', '')) NOT IN ('COMPLETED', 'APPROVED')
     AND result->'user'->>'onboardingCompletedAt' IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.taxguard_client_onboarding o
       WHERE o.tenant_id = p_tenant AND o.client_id = registered_client) THEN
    -- Serialize first creation with a legacy client's first save. Existing dossiers are untouched.
    PERFORM pg_advisory_xact_lock(hashtext('taxguard:onboarding:' || p_tenant || ':' || registered_client));
    INSERT INTO public.taxguard_client_onboarding (tenant_id, client_id, owner_uid, status, revision)
      VALUES (p_tenant, registered_client, p_uid, 'DRAFT', 1)
      ON CONFLICT (tenant_id, client_id) DO NOTHING;
  END IF;

  IF EXISTS (SELECT 1 FROM public.taxguard_client_onboarding o
      WHERE o.tenant_id = p_tenant AND o.client_id = registered_client AND o.owner_uid <> p_uid) THEN
    RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_register_client_with_onboarding(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_register_client_with_onboarding(text,text,text,text) TO service_role;
