-- PROPOSAL ONLY. REVIEW ONLY; NOT APPLIED anywhere external.
-- Depends on 20261012260000 (taxguard_cases), 20261018090000 (taxguard_case_actor),
-- and 20270101090000 (preceding proposal order).
--
-- Durable case exceptions and resolution cases (replaces process-local case-authority-exceptions
-- routes: POST /exceptions, POST /exceptions/:id/resolve, POST /resolutions, GET /resolutions/:id,
-- POST /resolutions/:id/resolve, plus GET /exceptions list).
--   * Every operation verifies live case assignment or manager access via taxguard_case_actor.
--   * Records are immutable (DELETE/TRUNCATE refused); status transitions are strictly forward.
--   * Resolution cases enforce maker-checker in SQL: resolved_by <> created_by.
--   * All tables enable RLS with zero client-role policies; trigger/helper functions revoke
--     PUBLIC, anon, authenticated, and service_role; only the 6 RPCs grant EXECUTE to service_role.

CREATE TABLE IF NOT EXISTS public.taxguard_case_exceptions (
  tenant_id VARCHAR(128) NOT NULL,
  exception_id UUID NOT NULL DEFAULT gen_random_uuid(),
  case_id VARCHAR(128) NOT NULL,
  request_key VARCHAR(128) NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  code VARCHAR(64) NOT NULL CHECK (code ~ '^[A-Z0-9_]{3,64}$'),
  note VARCHAR(2000) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')),
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by VARCHAR(128),
  resolved_at TIMESTAMPTZ,
  resolution_note VARCHAR(2000),
  PRIMARY KEY (tenant_id, exception_id),
  CONSTRAINT uq_taxguard_case_exc_key UNIQUE (tenant_id, case_id, request_key),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT,
  CHECK ((status = 'OPEN') = (resolved_by IS NULL)),
  CHECK ((resolved_by IS NULL) = (resolved_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_taxguard_case_exc_case ON public.taxguard_case_exceptions (tenant_id, case_id, status, created_at DESC);
ALTER TABLE public.taxguard_case_exceptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_exceptions FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.taxguard_case_resolutions (
  tenant_id VARCHAR(128) NOT NULL,
  resolution_id UUID NOT NULL DEFAULT gen_random_uuid(),
  case_id VARCHAR(128) NOT NULL,
  request_key VARCHAR(128) NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  kind VARCHAR(48) NOT NULL CHECK (kind IN ('IRS_NOTICE','AUDIT_INQUIRY','AMENDED_POSITION','PENALTY_ABATEMENT','DOCUMENT_DISCREPANCY','OTHER')),
  summary VARCHAR(2000) NOT NULL CHECK (length(btrim(summary)) >= 5),
  evidence_ids JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_ids) = 'array' AND jsonb_array_length(evidence_ids) <= 30),
  content_sha256 CHAR(64) NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED','REJECTED')),
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_by VARCHAR(128),
  resolved_at TIMESTAMPTZ,
  resolution_note VARCHAR(2000),
  PRIMARY KEY (tenant_id, resolution_id),
  CONSTRAINT uq_taxguard_case_res_key UNIQUE (tenant_id, case_id, request_key),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT,
  CHECK (resolved_by IS NULL OR resolved_by <> created_by),
  CHECK ((status = 'OPEN') = (resolved_by IS NULL)),
  CHECK ((resolved_by IS NULL) = (resolved_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_taxguard_case_res_case ON public.taxguard_case_resolutions (tenant_id, case_id, status, created_at DESC);
ALTER TABLE public.taxguard_case_resolutions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_resolutions FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_exc_res_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','resolved_by','resolved_at','resolution_note'];
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'CASE_EXCEPTION_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable)
     OR OLD.status <> 'OPEN' OR NEW.status = 'OPEN' THEN
    RAISE EXCEPTION 'CASE_EXCEPTION_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_exc_res_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_taxguard_case_exc_guard ON public.taxguard_case_exceptions;
CREATE TRIGGER trg_taxguard_case_exc_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_exceptions
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_exc_res_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_exc_trunc ON public.taxguard_case_exceptions;
CREATE TRIGGER trg_taxguard_case_exc_trunc BEFORE TRUNCATE ON public.taxguard_case_exceptions
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_exc_res_guard();

DROP TRIGGER IF EXISTS trg_taxguard_case_res_guard ON public.taxguard_case_resolutions;
CREATE TRIGGER trg_taxguard_case_res_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_resolutions
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_exc_res_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_res_trunc ON public.taxguard_case_resolutions;
CREATE TRIGGER trg_taxguard_case_res_trunc BEFORE TRUNCATE ON public.taxguard_case_resolutions
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_exc_res_guard();

CREATE OR REPLACE FUNCTION public.taxguard_case_exception_json(e public.taxguard_case_exceptions)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'exceptionId', e.exception_id, 'caseId', e.case_id, 'code', e.code, 'note', e.note,
    'status', e.status, 'createdBy', e.created_by, 'createdAt', e.created_at,
    'resolvedBy', e.resolved_by, 'resolvedAt', e.resolved_at, 'resolutionNote', e.resolution_note
  )
$$;
REVOKE ALL ON FUNCTION public.taxguard_case_exception_json(public.taxguard_case_exceptions) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_resolution_json(r public.taxguard_case_resolutions)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'resolutionId', r.resolution_id, 'caseId', r.case_id, 'kind', r.kind, 'summary', r.summary,
    'evidenceIds', r.evidence_ids, 'contentSha256', r.content_sha256, 'status', r.status,
    'createdBy', r.created_by, 'createdAt', r.created_at,
    'resolvedBy', r.resolved_by, 'resolvedAt', r.resolved_at, 'resolutionNote', r.resolution_note
  )
$$;
REVOKE ALL ON FUNCTION public.taxguard_case_resolution_json(public.taxguard_case_resolutions) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_exception_list(p_tenant text, p_case text, p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN COALESCE(
    (SELECT jsonb_agg(public.taxguard_case_exception_json(e) ORDER BY e.created_at DESC, e.exception_id DESC)
     FROM public.taxguard_case_exceptions e WHERE e.tenant_id = p_tenant AND e.case_id = p_case),
    '[]'::jsonb
  );
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_exception_list(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_exception_list(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_exception_record(
  p_tenant text, p_case text, p_actor text, p_code text, p_note text, p_request_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; existing public.taxguard_case_exceptions%ROWTYPE; inserted public.taxguard_case_exceptions%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_code IS NULL OR p_code !~ '^[A-Z0-9_]{3,64}$'
     OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_.:-]{8,128}$'
     OR (p_note IS NOT NULL AND length(p_note) > 2000) THEN
    RAISE EXCEPTION 'CASE_EXCEPTION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO existing FROM public.taxguard_case_exceptions
    WHERE tenant_id = p_tenant AND case_id = p_case AND request_key = p_request_key;
  IF FOUND THEN
    IF existing.code = p_code AND existing.created_by = p_actor THEN
      RETURN jsonb_build_object('exception', public.taxguard_case_exception_json(existing), 'replayed', true);
    END IF;
    RAISE EXCEPTION 'CASE_EXCEPTION_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_case_exceptions(tenant_id, case_id, request_key, code, note, created_by)
    VALUES (p_tenant, p_case, p_request_key, p_code, COALESCE(btrim(p_note), ''), p_actor)
    RETURNING * INTO inserted;
  INSERT INTO public.taxguard_audit_log(tenant_id, case_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, p_case, 'CASE_EXCEPTION_RECORDED', p_actor, a.actor_role,
      jsonb_build_object('exceptionId', inserted.exception_id, 'code', p_code));
  RETURN jsonb_build_object('exception', public.taxguard_case_exception_json(inserted), 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_exception_record(text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_exception_record(text,text,text,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_exception_resolve(
  p_tenant text, p_case text, p_exception_id uuid, p_actor text, p_note text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; e public.taxguard_case_exceptions%ROWTYPE; updated public.taxguard_case_exceptions%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_exception_id IS NULL OR (p_note IS NOT NULL AND length(p_note) > 2000) THEN
    RAISE EXCEPTION 'CASE_EXCEPTION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO e FROM public.taxguard_case_exceptions WHERE tenant_id = p_tenant AND case_id = p_case AND exception_id = p_exception_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CASE_EXCEPTION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF e.status <> 'OPEN' THEN RAISE EXCEPTION 'CASE_EXCEPTION_ALREADY_RESOLVED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_case_exceptions SET status = 'RESOLVED', resolved_by = p_actor, resolved_at = now(), resolution_note = NULLIF(btrim(COALESCE(p_note, '')), '')
    WHERE tenant_id = p_tenant AND exception_id = p_exception_id RETURNING * INTO updated;
  INSERT INTO public.taxguard_audit_log(tenant_id, case_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, p_case, 'CASE_EXCEPTION_RESOLVED', p_actor, a.actor_role,
      jsonb_build_object('exceptionId', p_exception_id, 'code', e.code));
  RETURN jsonb_build_object('exception', public.taxguard_case_exception_json(updated));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_exception_resolve(text,text,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_exception_resolve(text,text,uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_resolution_create(
  p_tenant text, p_case text, p_actor text, p_kind text, p_summary text, p_evidence_ids jsonb, p_request_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; ev jsonb; digest char(64); existing public.taxguard_case_resolutions%ROWTYPE; inserted public.taxguard_case_resolutions%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  ev := CASE WHEN p_evidence_ids IS NULL THEN '[]'::jsonb
             WHEN jsonb_typeof(p_evidence_ids) = 'object' AND p_evidence_ids ? 'items' THEN p_evidence_ids->'items'
             ELSE p_evidence_ids END;
  IF p_kind IS NULL OR p_kind NOT IN ('IRS_NOTICE','AUDIT_INQUIRY','AMENDED_POSITION','PENALTY_ABATEMENT','DOCUMENT_DISCREPANCY','OTHER')
     OR p_summary IS NULL OR length(btrim(p_summary)) NOT BETWEEN 5 AND 2000
     OR jsonb_typeof(ev) <> 'array' OR jsonb_array_length(ev) > 30
     OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_.:-]{8,128}$' THEN
    RAISE EXCEPTION 'CASE_RESOLUTION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  digest := encode(sha256(convert_to(p_kind || '|' || btrim(p_summary) || '|' || ev::text, 'UTF8')), 'hex');
  SELECT * INTO existing FROM public.taxguard_case_resolutions
    WHERE tenant_id = p_tenant AND case_id = p_case AND request_key = p_request_key;
  IF FOUND THEN
    IF existing.content_sha256 = digest AND existing.created_by = p_actor THEN
      RETURN jsonb_build_object('resolution', public.taxguard_case_resolution_json(existing), 'replayed', true);
    END IF;
    RAISE EXCEPTION 'CASE_RESOLUTION_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_case_resolutions(tenant_id, case_id, request_key, kind, summary, evidence_ids, content_sha256, created_by)
    VALUES (p_tenant, p_case, p_request_key, p_kind, btrim(p_summary), ev, digest, p_actor)
    RETURNING * INTO inserted;
  INSERT INTO public.taxguard_audit_log(tenant_id, case_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, p_case, 'CASE_RESOLUTION_CREATED', p_actor, a.actor_role,
      jsonb_build_object('resolutionId', inserted.resolution_id, 'kind', p_kind, 'contentSha256', digest));
  RETURN jsonb_build_object('resolution', public.taxguard_case_resolution_json(inserted), 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_resolution_create(text,text,text,text,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_resolution_create(text,text,text,text,text,jsonb,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_resolution_get(p_tenant text, p_case text, p_resolution_id uuid, p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; r public.taxguard_case_resolutions%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  SELECT * INTO r FROM public.taxguard_case_resolutions WHERE tenant_id = p_tenant AND case_id = p_case AND resolution_id = p_resolution_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'CASE_RESOLUTION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  RETURN jsonb_build_object('resolution', public.taxguard_case_resolution_json(r));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_resolution_get(text,text,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_resolution_get(text,text,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_resolution_resolve(
  p_tenant text, p_case text, p_resolution_id uuid, p_actor text, p_disposition text, p_note text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; r public.taxguard_case_resolutions%ROWTYPE; updated public.taxguard_case_resolutions%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_resolution_id IS NULL OR p_disposition IS NULL OR p_disposition NOT IN ('RESOLVED','REJECTED')
     OR (p_note IS NOT NULL AND length(p_note) > 2000) THEN
    RAISE EXCEPTION 'CASE_RESOLUTION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO r FROM public.taxguard_case_resolutions WHERE tenant_id = p_tenant AND case_id = p_case AND resolution_id = p_resolution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CASE_RESOLUTION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF r.created_by = p_actor THEN RAISE EXCEPTION 'CASE_RESOLUTION_MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001'; END IF;
  IF r.status <> 'OPEN' THEN RAISE EXCEPTION 'CASE_RESOLUTION_ALREADY_DECIDED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_case_resolutions SET status = p_disposition, resolved_by = p_actor, resolved_at = now(), resolution_note = NULLIF(btrim(COALESCE(p_note, '')), '')
    WHERE tenant_id = p_tenant AND resolution_id = p_resolution_id RETURNING * INTO updated;
  INSERT INTO public.taxguard_audit_log(tenant_id, case_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, p_case, 'CASE_RESOLUTION_' || p_disposition, p_actor, a.actor_role,
      jsonb_build_object('resolutionId', p_resolution_id, 'kind', r.kind));
  RETURN jsonb_build_object('resolution', public.taxguard_case_resolution_json(updated));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_resolution_resolve(text,text,uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_resolution_resolve(text,text,uuid,text,text,text) TO service_role;
