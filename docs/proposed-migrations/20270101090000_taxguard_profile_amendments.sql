-- PROPOSAL ONLY. REVIEW ONLY; NOT APPLIED anywhere external.
-- Depends on core schema (taxguard_tenants, taxguard_members, taxguard_clients, taxguard_audit_log)
-- and 20261012250000 (taxguard_practice_client_access).
--
-- Durable versioned profile amendments (replaces process-local profile-amendment store for
-- GET /api/profile/authoritative, GET /api/profile/amendments, POST /api/profile/amendments,
-- POST /api/profile/amendments/:id/review).
--   * Original certified Stage 01 dossier is NEVER mutated by this table or its RPCs.
--   * Every request is immutable once submitted; only status/review columns transition, and
--     APPROVED / REJECTED decisions are final.
--   * Maker-checker enforced in SQL: reviewer must be active authorized staff and NEVER the requestor.
--   * Approved amendments receive a monotonically increasing per-client resulting_version and
--     form a non-destructive overlay read by taxguard_profile_amendment_effective.
--   * Idempotent: IF NOT EXISTS / CREATE OR REPLACE / DROP TRIGGER IF EXISTS.
--   * All tables enable RLS with zero client-role policies; all helper/trigger functions revoke
--     PUBLIC, anon, authenticated, and service_role; only the 4 RPCs grant EXECUTE to service_role.

CREATE TABLE IF NOT EXISTS public.taxguard_profile_amendments (
  tenant_id VARCHAR(128) NOT NULL,
  amendment_id UUID NOT NULL DEFAULT gen_random_uuid(),
  client_id VARCHAR(64) NOT NULL,
  request_key VARCHAR(128) NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  field_name VARCHAR(64) NOT NULL CHECK (field_name IN (
    'legalName','tin','taxpayerType','entityClassification','dateOfBirth',
    'residentialAddress','mailingAddress','authorizedRep','dbaName','phone','communicationPreferences'
  )),
  previous_value JSONB,
  proposed_value JSONB NOT NULL CHECK (octet_length(proposed_value::text) <= 16384),
  reason VARCHAR(2000) NOT NULL CHECK (length(btrim(reason)) >= 5),
  supporting_doc_ids JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(supporting_doc_ids) = 'array' AND jsonb_array_length(supporting_doc_ids) <= 20),
  content_sha256 CHAR(64) NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','INFO_REQUESTED','APPROVED','REJECTED')),
  requested_by VARCHAR(128) NOT NULL,
  requested_by_role VARCHAR(40) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by VARCHAR(128),
  reviewed_by_role VARCHAR(40),
  reviewed_at TIMESTAMPTZ,
  review_notes VARCHAR(2000),
  resulting_version INTEGER CHECK (resulting_version IS NULL OR resulting_version > 0),
  PRIMARY KEY (tenant_id, amendment_id),
  CONSTRAINT uq_taxguard_profile_amend_req UNIQUE (tenant_id, client_id, request_key),
  CONSTRAINT uq_taxguard_profile_amend_ver UNIQUE (tenant_id, client_id, resulting_version),
  FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_clients(tenant_id, client_id) ON DELETE RESTRICT,
  CHECK (reviewed_by IS NULL OR reviewed_by <> requested_by),
  CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL)),
  CHECK ((status = 'PENDING') = (reviewed_by IS NULL)),
  CHECK ((status = 'APPROVED') = (resulting_version IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_taxguard_profile_amend_client_status
  ON public.taxguard_profile_amendments (tenant_id, client_id, status, created_at DESC);
ALTER TABLE public.taxguard_profile_amendments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_profile_amendments FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_profile_amendments_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','reviewed_by','reviewed_by_role','reviewed_at','review_notes','resulting_version'];
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'PROFILE_AMENDMENT_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable)
     OR OLD.status IN ('APPROVED','REJECTED')
     OR NEW.status = 'PENDING' THEN
    RAISE EXCEPTION 'PROFILE_AMENDMENT_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_profile_amendments_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_taxguard_profile_amendments_guard ON public.taxguard_profile_amendments;
CREATE TRIGGER trg_taxguard_profile_amendments_guard
  BEFORE UPDATE OR DELETE ON public.taxguard_profile_amendments
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_profile_amendments_guard();
DROP TRIGGER IF EXISTS trg_taxguard_profile_amendments_truncate ON public.taxguard_profile_amendments;
CREATE TRIGGER trg_taxguard_profile_amendments_truncate
  BEFORE TRUNCATE ON public.taxguard_profile_amendments
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_profile_amendments_guard();

-- Internal: JSON projection without leaking internal keys or raw metadata.
CREATE OR REPLACE FUNCTION public.taxguard_profile_amendment_json(a public.taxguard_profile_amendments)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'amendmentId', a.amendment_id,
    'clientId', a.client_id,
    'fieldName', a.field_name,
    'previousValue', a.previous_value,
    'proposedValue', a.proposed_value,
    'reason', a.reason,
    'supportingDocIds', a.supporting_doc_ids,
    'contentSha256', a.content_sha256,
    'status', a.status,
    'requestedBy', a.requested_by,
    'requestedByRole', a.requested_by_role,
    'createdAt', a.created_at,
    'reviewedBy', a.reviewed_by,
    'reviewedByRole', a.reviewed_by_role,
    'reviewedAt', a.reviewed_at,
    'reviewNotes', a.review_notes,
    'resultingVersion', a.resulting_version
  )
$$;
REVOKE ALL ON FUNCTION public.taxguard_profile_amendment_json(public.taxguard_profile_amendments) FROM PUBLIC, anon, authenticated, service_role;

-- Internal: authorize client owner OR active authorized staff for this tenant/client.
CREATE OR REPLACE FUNCTION public.taxguard_profile_amend_actor(p_tenant text, p_client text, p_actor text, p_require_reviewer boolean)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE m public.taxguard_members%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.taxguard_tenants WHERE id = p_tenant AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_ACCESS_DENIED' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO m FROM public.taxguard_members WHERE tenant_id = p_tenant AND uid = p_actor AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_ACCESS_DENIED' USING ERRCODE = 'P0001'; END IF;
  IF m.role IN ('client','prospective_client') THEN
    IF p_require_reviewer OR m.client_id IS DISTINCT FROM p_client THEN
      RAISE EXCEPTION 'PROFILE_REVIEWER_REQUIRED' USING ERRCODE = 'P0001';
    END IF;
    RETURN m.role;
  END IF;
  IF p_require_reviewer AND m.role NOT IN ('reviewer','senior_reviewer','practice_manager','admin','administrator','super_admin','super_administrator') THEN
    RAISE EXCEPTION 'PROFILE_REVIEWER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.taxguard_practice_client_access(p_tenant, p_client, p_actor, false);
  RETURN m.role;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_profile_amend_actor(text,text,text,boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_profile_amendment_list(p_tenant text, p_client text, p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.taxguard_profile_amend_actor(p_tenant, p_client, p_actor, false);
  RETURN COALESCE(
    (SELECT jsonb_agg(public.taxguard_profile_amendment_json(a) ORDER BY a.created_at DESC, a.amendment_id DESC)
     FROM public.taxguard_profile_amendments a
     WHERE a.tenant_id = p_tenant AND a.client_id = p_client),
    '[]'::jsonb
  );
END $$;
REVOKE ALL ON FUNCTION public.taxguard_profile_amendment_list(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_profile_amendment_list(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_profile_amendment_create(
  p_tenant text, p_client text, p_actor text, p_field_name text,
  p_proposed_value jsonb, p_previous_value jsonb, p_reason text,
  p_supporting_doc_ids jsonb, p_request_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  r text := public.taxguard_profile_amend_actor(p_tenant, p_client, p_actor, false);
  existing public.taxguard_profile_amendments%ROWTYPE;
  inserted public.taxguard_profile_amendments%ROWTYPE;
  docs jsonb;
  proposed_val jsonb;
  prev_val jsonb;
  digest char(64);
BEGIN
  docs := CASE WHEN p_supporting_doc_ids IS NULL THEN '[]'::jsonb
               WHEN jsonb_typeof(p_supporting_doc_ids) = 'object' AND p_supporting_doc_ids ? 'items' THEN p_supporting_doc_ids->'items'
               ELSE p_supporting_doc_ids END;
  proposed_val := CASE WHEN jsonb_typeof(p_proposed_value) = 'object' AND p_proposed_value ? 'value' THEN p_proposed_value->'value' ELSE p_proposed_value END;
  prev_val := CASE WHEN p_previous_value IS NOT NULL AND jsonb_typeof(p_previous_value) = 'object' AND p_previous_value ? 'value' THEN p_previous_value->'value' ELSE p_previous_value END;
  IF p_field_name IS NULL OR p_field_name NOT IN (
    'legalName','tin','taxpayerType','entityClassification','dateOfBirth',
    'residentialAddress','mailingAddress','authorizedRep','dbaName','phone','communicationPreferences'
  ) OR proposed_val IS NULL OR proposed_val = 'null'::jsonb OR octet_length(proposed_val::text) > 16384
    OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 2000
    OR jsonb_typeof(docs) <> 'array' OR jsonb_array_length(docs) > 20
    OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_.:-]{8,128}$' THEN
    RAISE EXCEPTION 'PROFILE_AMENDMENT_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  digest := encode(sha256(convert_to(p_field_name || '|' || proposed_val::text || '|' || btrim(p_reason), 'UTF8')), 'hex');
  SELECT * INTO existing FROM public.taxguard_profile_amendments
    WHERE tenant_id = p_tenant AND client_id = p_client AND request_key = p_request_key;
  IF FOUND THEN
    IF existing.content_sha256 = digest AND existing.requested_by = p_actor THEN
      RETURN jsonb_build_object('amendment', public.taxguard_profile_amendment_json(existing), 'replayed', true);
    END IF;
    RAISE EXCEPTION 'PROFILE_AMENDMENT_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_profile_amendments(
    tenant_id, client_id, request_key, field_name, previous_value, proposed_value,
    reason, supporting_doc_ids, content_sha256, requested_by, requested_by_role
  ) VALUES (
    p_tenant, p_client, p_request_key, p_field_name, prev_val, proposed_val,
    btrim(p_reason), docs, digest, p_actor, r
  ) RETURNING * INTO inserted;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'PROFILE_AMENDMENT_REQUESTED', p_actor, r,
      jsonb_build_object('clientId', p_client, 'amendmentId', inserted.amendment_id, 'fieldName', p_field_name, 'contentSha256', digest));
  RETURN jsonb_build_object('amendment', public.taxguard_profile_amendment_json(inserted), 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_profile_amendment_create(text,text,text,text,jsonb,jsonb,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_profile_amendment_create(text,text,text,text,jsonb,jsonb,text,jsonb,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_profile_amendment_review(
  p_tenant text, p_amendment_id uuid, p_actor text, p_disposition text, p_review_notes text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  a public.taxguard_profile_amendments%ROWTYPE;
  r text;
  next_ver integer;
  updated public.taxguard_profile_amendments%ROWTYPE;
BEGIN
  IF p_amendment_id IS NULL OR p_disposition IS NULL OR p_disposition NOT IN ('APPROVED','REJECTED','INFO_REQUESTED')
     OR (p_review_notes IS NOT NULL AND length(p_review_notes) > 2000) THEN
    RAISE EXCEPTION 'PROFILE_AMENDMENT_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO a FROM public.taxguard_profile_amendments WHERE tenant_id = p_tenant AND amendment_id = p_amendment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_AMENDMENT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  r := public.taxguard_profile_amend_actor(p_tenant, a.client_id, p_actor, true);
  IF a.requested_by = p_actor THEN
    RAISE EXCEPTION 'PROFILE_MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001';
  END IF;
  IF a.status IN ('APPROVED','REJECTED') THEN
    RAISE EXCEPTION 'PROFILE_AMENDMENT_ALREADY_DECIDED' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant || '|profile_ver|' || a.client_id, 0));
  IF p_disposition = 'APPROVED' THEN
    SELECT COALESCE(max(resulting_version), 0) + 1 INTO next_ver
      FROM public.taxguard_profile_amendments WHERE tenant_id = p_tenant AND client_id = a.client_id;
  END IF;
  UPDATE public.taxguard_profile_amendments SET
    status = p_disposition,
    reviewed_by = p_actor,
    reviewed_by_role = r,
    reviewed_at = now(),
    review_notes = NULLIF(btrim(COALESCE(p_review_notes, '')), ''),
    resulting_version = next_ver
  WHERE tenant_id = p_tenant AND amendment_id = p_amendment_id
  RETURNING * INTO updated;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'PROFILE_AMENDMENT_' || p_disposition, p_actor, r,
      jsonb_build_object('clientId', a.client_id, 'amendmentId', a.amendment_id, 'fieldName', a.field_name, 'resultingVersion', next_ver));
  RETURN jsonb_build_object('amendment', public.taxguard_profile_amendment_json(updated));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_profile_amendment_review(text,uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_profile_amendment_review(text,uuid,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_profile_amendment_effective(p_tenant text, p_client text, p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE overlay jsonb; max_ver integer;
BEGIN
  PERFORM public.taxguard_profile_amend_actor(p_tenant, p_client, p_actor, false);
  SELECT COALESCE(jsonb_object_agg(field_name, proposed_value), '{}'::jsonb) INTO overlay
  FROM (
    SELECT DISTINCT ON (field_name) field_name, proposed_value
    FROM public.taxguard_profile_amendments
    WHERE tenant_id = p_tenant AND client_id = p_client AND status = 'APPROVED'
    ORDER BY field_name, resulting_version DESC
  ) latest;
  SELECT COALESCE(max(resulting_version), 0) INTO max_ver
    FROM public.taxguard_profile_amendments
    WHERE tenant_id = p_tenant AND client_id = p_client AND status = 'APPROVED';
  RETURN jsonb_build_object(
    'clientId', p_client,
    'version', max_ver,
    'amendedFields', overlay,
    'amendments', public.taxguard_profile_amendment_list(p_tenant, p_client, p_actor)
  );
END $$;
REVOKE ALL ON FUNCTION public.taxguard_profile_amendment_effective(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_profile_amendment_effective(text,text,text) TO service_role;
