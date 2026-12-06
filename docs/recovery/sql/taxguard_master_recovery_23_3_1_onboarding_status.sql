-- Master Recovery 23.3.1: narrow, permanent Stage 01 status projection.
-- No new business tables, synthetic stage progression, approval changes or client ID writes.
-- The caller is verified by the Railway session; SQL independently verifies ownership.
CREATE OR REPLACE FUNCTION public.taxguard_portal_onboarding_status(
  p_tenant text, p_client text, p_actor text
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE current_status record;
BEGIN
  IF p_tenant IS NULL OR p_client IS NULL OR p_actor IS NULL
     OR p_tenant !~ '^[A-Za-z0-9_-]{1,128}$'
     OR p_client !~ '^[A-Za-z0-9_-]{1,64}$'
     OR p_actor !~ '^[A-Za-z0-9_-]{1,128}$'
     OR NOT public.taxguard_onb_client_owner(p_tenant, p_client, p_actor)
     OR NOT EXISTS (
       SELECT 1 FROM public.taxguard_identities i
       WHERE i.tenant_id = p_tenant AND i.uid = p_actor
         AND i.user_data->>'clientId' = p_client
     )
  THEN
    RAISE EXCEPTION 'ONBOARDING_ACCESS_DENIED' USING ERRCODE = 'P0001';
  END IF;
  SELECT status, revision, updated_at INTO current_status
  FROM public.taxguard_client_onboarding
  WHERE tenant_id = p_tenant AND client_id = p_client AND owner_uid = p_actor;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ONBOARDING_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object(
    'clientId', p_client,
    'status', current_status.status,
    'revision', current_status.revision,
    'updatedAt', current_status.updated_at
  );
END $$;
REVOKE ALL ON FUNCTION public.taxguard_portal_onboarding_status(text,text,text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_portal_onboarding_status(text,text,text)
  TO service_role;
