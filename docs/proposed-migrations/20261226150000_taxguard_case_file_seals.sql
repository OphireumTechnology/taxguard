-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012260000 (case workflow), 20261012290000 (book-to-tax), 20261018090000 (case access) and 20261019120000 (returns).
-- A seal of the case file (stage 16): a dated list of every checked document, workpaper and return version of a case with
-- its checksum. Later it shows which file was changed, is missing or was added. A seal is never changed or deleted.
-- It is not a backup, it archives and deletes nothing, and it sets no retention period: those need the owner's policy.
CREATE TABLE IF NOT EXISTS public.taxguard_case_file_seals (
  tenant_id VARCHAR(128) NOT NULL, case_id VARCHAR(128) NOT NULL, seal_id UUID NOT NULL DEFAULT gen_random_uuid(), seal_no INTEGER NOT NULL CHECK (seal_no > 0),
  contents JSONB NOT NULL CHECK (jsonb_typeof(contents) = 'array'), contents_sha256 CHAR(64) NOT NULL, item_count INTEGER NOT NULL CHECK (item_count > 0),
  sealed_by VARCHAR(128) NOT NULL, sealed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, case_id, seal_id), CONSTRAINT uq_taxguard_case_file_seal_no UNIQUE (tenant_id, case_id, seal_no),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT
);
ALTER TABLE public.taxguard_case_file_seals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_file_seals FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.taxguard_case_file_seals_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN RAISE EXCEPTION 'CASE_FILE_SEAL_IMMUTABLE' USING ERRCODE = 'P0001'; END $$;
DROP TRIGGER IF EXISTS trg_taxguard_case_file_seals_guard ON public.taxguard_case_file_seals;
CREATE TRIGGER trg_taxguard_case_file_seals_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_file_seals FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_file_seals_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_file_seals_truncate ON public.taxguard_case_file_seals;
CREATE TRIGGER trg_taxguard_case_file_seals_truncate BEFORE TRUNCATE ON public.taxguard_case_file_seals FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_file_seals_guard();

-- Internal: what is in the case file now. Files that still wait for their scan are not part of it.
CREATE OR REPLACE FUNCTION public.taxguard_case_file_contents(p_tenant text, p_client text, p_case text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'id', id, 'version', version, 'sha256', sha) ORDER BY kind, id COLLATE "C", version), '[]'::jsonb) FROM (
    SELECT 'DOCUMENT' AS kind, document_id::text AS id, version, hash::text AS sha FROM public.taxguard_documents
      WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case AND quarantine_status = 'CLEAN'
    UNION ALL SELECT 'WORKPAPER', workpaper_id::text, 1, snapshot_sha256::text FROM public.taxguard_b2t_workpapers WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case
    UNION ALL SELECT 'RETURN_VERSION', return_version_id::text, version, forms_sha256::text FROM public.taxguard_tax_return_versions WHERE tenant_id = p_tenant AND case_id = p_case) f $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_file_seal(p_tenant text, p_case text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; now_in jsonb; sha text; s public.taxguard_case_file_seals; fresh boolean := false;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF NOT (public.taxguard_practice_is_manager(a.actor_role) OR (a.c).reviewer_uid = p_actor) THEN RAISE EXCEPTION 'CASE_FILE_SEAL_DENIED' USING ERRCODE = 'P0001'; END IF;
  PERFORM 1 FROM public.taxguard_cases WHERE tenant_id = p_tenant AND case_id = p_case FOR UPDATE;
  now_in := public.taxguard_case_file_contents(p_tenant, (a.c).client_id, p_case);
  IF jsonb_array_length(now_in) = 0 THEN RAISE EXCEPTION 'CASE_FILE_EMPTY' USING ERRCODE = 'P0001'; END IF;
  sha := encode(sha256(convert_to(now_in::text, 'UTF8')), 'hex');
  SELECT * INTO s FROM public.taxguard_case_file_seals WHERE tenant_id = p_tenant AND case_id = p_case ORDER BY seal_no DESC LIMIT 1;
  -- The same contents need no second seal: a request that was sent again gives the last one.
  IF s.contents_sha256 IS DISTINCT FROM sha THEN
    INSERT INTO public.taxguard_case_file_seals(tenant_id, case_id, seal_no, contents, contents_sha256, item_count, sealed_by)
      VALUES (p_tenant, p_case, COALESCE(s.seal_no, 0) + 1, now_in, sha, jsonb_array_length(now_in), p_actor) RETURNING * INTO s;
    fresh := true;
    PERFORM public.taxguard_case_audit(p_tenant, (a.c).client_id, p_case, p_actor, a.actor_role, 'CASE_FILE_SEALED', jsonb_build_object('sealId', s.seal_id, 'items', s.item_count, 'sha256', sha));
  END IF;
  RETURN jsonb_build_object('sealId', s.seal_id, 'sha256', s.contents_sha256, 'itemCount', s.item_count, 'sealedBy', s.sealed_by, 'sealedAt', s.sealed_at, 'created', fresh);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_file_seals_list(p_tenant text, p_case text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('sealId', seal_id, 'sha256', contents_sha256, 'itemCount', item_count, 'sealedBy', sealed_by, 'sealedAt', sealed_at) ORDER BY seal_no DESC)
    FROM public.taxguard_case_file_seals WHERE tenant_id = p_tenant AND case_id = p_case), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_file_check(p_tenant text, p_case text, p_actor text, p_seal uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; s public.taxguard_case_file_seals; now_in jsonb; r jsonb;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  SELECT * INTO s FROM public.taxguard_case_file_seals WHERE tenant_id = p_tenant AND case_id = p_case AND seal_id = p_seal;
  IF NOT FOUND THEN RAISE EXCEPTION 'CASE_FILE_SEAL_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  now_in := public.taxguard_case_file_contents(p_tenant, (a.c).client_id, p_case);
  WITH old AS (SELECT x, x->>'kind' AS k, x->>'id' AS i, x->>'version' AS v, x->>'sha256' AS h FROM jsonb_array_elements(s.contents) x),
       cur AS (SELECT x, x->>'kind' AS k, x->>'id' AS i, x->>'version' AS v, x->>'sha256' AS h FROM jsonb_array_elements(now_in) x)
  SELECT jsonb_build_object(
    'changed', COALESCE((SELECT jsonb_agg(cur.x ORDER BY k, i, v) FROM cur JOIN old USING (k, i, v) WHERE cur.h <> old.h), '[]'::jsonb),
    'missing', COALESCE((SELECT jsonb_agg(old.x ORDER BY k, i, v) FROM old LEFT JOIN cur USING (k, i, v) WHERE cur.x IS NULL), '[]'::jsonb),
    'added', COALESCE((SELECT jsonb_agg(cur.x ORDER BY k, i, v) FROM cur LEFT JOIN old USING (k, i, v) WHERE old.x IS NULL), '[]'::jsonb)) INTO r;
  RETURN r || jsonb_build_object('sealId', s.seal_id, 'intact', r->'changed' = '[]'::jsonb AND r->'missing' = '[]'::jsonb
    AND s.contents_sha256 = encode(sha256(convert_to(s.contents::text, 'UTF8')), 'hex'));
END $$;

REVOKE ALL ON FUNCTION public.taxguard_case_file_seals_guard(), public.taxguard_case_file_contents(text, text, text), public.taxguard_case_file_seal(text, text, text),
  public.taxguard_case_file_seals_list(text, text, text), public.taxguard_case_file_check(text, text, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_case_file_seal(text, text, text), public.taxguard_case_file_seals_list(text, text, text), public.taxguard_case_file_check(text, text, text, uuid) TO service_role;
