-- PROPOSAL ONLY. REVIEW ONLY; NOT APPLIED anywhere external.
-- Depends on 20261012250000 (taxguard_practice_client_access), and 20270101140000 (preceding proposal order).
--
-- Durable operations client requests (replaces process-local operations-requests routes:
-- GET /requests, POST /requests, PATCH /requests/:id/respond, PATCH /requests/:id/resolve).
-- Separate from document-vault upload requests (20261012310000).
--   * Client owner sees and responds only to their own client's requests.
--   * Active authorized staff creates/lists/resolves requests scoped by taxguard_practice_client_access.
--   * DELETE/TRUNCATE refused; status strictly forward (OPEN -> RESPONDED -> RESOLVED | CANCELLED).
--   * Zero client-role policies; trigger/helper functions revoked from all roles; 4 RPCs granted to service_role.

CREATE TABLE IF NOT EXISTS public.taxguard_operations_requests (
  tenant_id VARCHAR(128) NOT NULL,
  request_id UUID NOT NULL DEFAULT gen_random_uuid(),
  client_id VARCHAR(64) NOT NULL,
  request_key VARCHAR(128) NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  request_type VARCHAR(32) NOT NULL CHECK (request_type IN ('DOCUMENT','CLARIFICATION','RECEIPT','SIGNATURE','PAYMENT')),
  title VARCHAR(240) NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 240),
  description VARCHAR(2000) NOT NULL DEFAULT '',
  priority VARCHAR(16) NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','URGENT')),
  due_date DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESPONDED','RESOLVED','CANCELLED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  response_text VARCHAR(2000),
  responded_by VARCHAR(128),
  responded_at TIMESTAMPTZ,
  resolved_by VARCHAR(128),
  resolved_at TIMESTAMPTZ,
  PRIMARY KEY (tenant_id, request_id),
  CONSTRAINT uq_taxguard_ops_req_key UNIQUE (tenant_id, client_id, request_key),
  FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_clients(tenant_id, client_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_taxguard_ops_req_client ON public.taxguard_operations_requests (tenant_id, client_id, status, created_at DESC);
ALTER TABLE public.taxguard_operations_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_operations_requests FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ops_requests_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','version','response_text','responded_by','responded_at','resolved_by','resolved_at'];
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'OPS_REQUEST_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable)
     OR NEW.version <> OLD.version + 1
     OR OLD.status IN ('RESOLVED','CANCELLED') THEN
    RAISE EXCEPTION 'OPS_REQUEST_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_ops_requests_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_taxguard_ops_req_guard ON public.taxguard_operations_requests;
CREATE TRIGGER trg_taxguard_ops_req_guard BEFORE UPDATE OR DELETE ON public.taxguard_operations_requests
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_ops_requests_guard();
DROP TRIGGER IF EXISTS trg_taxguard_ops_req_trunc ON public.taxguard_operations_requests;
CREATE TRIGGER trg_taxguard_ops_req_trunc BEFORE TRUNCATE ON public.taxguard_operations_requests
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_ops_requests_guard();

CREATE OR REPLACE FUNCTION public.taxguard_ops_request_json(r public.taxguard_operations_requests)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'requestId', r.request_id, 'clientId', r.client_id, 'requestType', r.request_type,
    'title', r.title, 'description', r.description, 'priority', r.priority, 'dueDate', r.due_date,
    'status', r.status, 'version', r.version, 'createdBy', r.created_by, 'createdAt', r.created_at,
    'responseText', r.response_text, 'respondedBy', r.responded_by, 'respondedAt', r.responded_at,
    'resolvedBy', r.resolved_by, 'resolvedAt', r.resolved_at
  )
$$;
REVOKE ALL ON FUNCTION public.taxguard_ops_request_json(public.taxguard_operations_requests) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ops_request_actor(p_tenant text, p_client text, p_actor text, p_require_staff boolean)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE m public.taxguard_members%ROWTYPE;
BEGIN
  PERFORM 1 FROM public.taxguard_tenants WHERE id = p_tenant AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'OPS_REQUEST_ACCESS_DENIED' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO m FROM public.taxguard_members WHERE tenant_id = p_tenant AND uid = p_actor AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'OPS_REQUEST_ACCESS_DENIED' USING ERRCODE = 'P0001'; END IF;
  IF m.role IN ('client','prospective_client') THEN
    IF p_require_staff OR m.client_id IS DISTINCT FROM p_client THEN
      RAISE EXCEPTION 'OPS_REQUEST_ACCESS_DENIED' USING ERRCODE = 'P0001';
    END IF;
    RETURN m.role;
  END IF;
  PERFORM public.taxguard_practice_client_access(p_tenant, p_client, p_actor, false);
  RETURN m.role;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_ops_request_actor(text,text,text,boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ops_request_list(p_tenant text, p_client text, p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.taxguard_ops_request_actor(p_tenant, p_client, p_actor, false);
  RETURN COALESCE(
    (SELECT jsonb_agg(public.taxguard_ops_request_json(r) ORDER BY r.created_at DESC, r.request_id DESC)
     FROM public.taxguard_operations_requests r WHERE r.tenant_id = p_tenant AND r.client_id = p_client),
    '[]'::jsonb
  );
END $$;
REVOKE ALL ON FUNCTION public.taxguard_ops_request_list(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_ops_request_list(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ops_request_create(
  p_tenant text, p_client text, p_actor text, p_request_type text, p_title text, p_description text, p_priority text, p_due_date date, p_request_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text := public.taxguard_ops_request_actor(p_tenant, p_client, p_actor, true);
  existing public.taxguard_operations_requests%ROWTYPE; inserted public.taxguard_operations_requests%ROWTYPE;
BEGIN
  IF p_request_type IS NULL OR p_request_type NOT IN ('DOCUMENT','CLARIFICATION','RECEIPT','SIGNATURE','PAYMENT')
     OR p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 3 AND 240
     OR COALESCE(p_priority, 'MEDIUM') NOT IN ('LOW','MEDIUM','HIGH','URGENT')
     OR (p_description IS NOT NULL AND length(p_description) > 2000)
     OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_.:-]{8,128}$' THEN
    RAISE EXCEPTION 'OPS_REQUEST_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('taxguard.operations.request', p_tenant, p_client, p_request_key)::text, 0));
  r := public.taxguard_ops_request_actor(p_tenant, p_client, p_actor, true);
  SELECT * INTO existing FROM public.taxguard_operations_requests
    WHERE tenant_id = p_tenant AND client_id = p_client AND request_key = p_request_key;
  IF FOUND THEN
    IF existing.request_type = p_request_type AND existing.title = btrim(p_title) AND existing.created_by = p_actor
       AND existing.description = COALESCE(btrim(p_description), '')
       AND existing.priority = COALESCE(p_priority, 'MEDIUM')
       AND existing.due_date IS NOT DISTINCT FROM p_due_date THEN
      RETURN jsonb_build_object('request', public.taxguard_ops_request_json(existing), 'replayed', true);
    END IF;
    RAISE EXCEPTION 'OPS_REQUEST_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_operations_requests(tenant_id, client_id, request_key, request_type, title, description, priority, due_date, created_by)
    VALUES (p_tenant, p_client, p_request_key, p_request_type, btrim(p_title), COALESCE(btrim(p_description), ''), COALESCE(p_priority, 'MEDIUM'), p_due_date, p_actor)
    RETURNING * INTO inserted;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'OPS_REQUEST_CREATED', p_actor, r, jsonb_build_object('clientId', p_client, 'requestId', inserted.request_id, 'requestType', p_request_type));
  RETURN jsonb_build_object('request', public.taxguard_ops_request_json(inserted), 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_ops_request_create(text,text,text,text,text,text,text,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_ops_request_create(text,text,text,text,text,text,text,date,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ops_request_respond(
  p_tenant text, p_request_id uuid, p_actor text, p_response_text text, p_expected_version integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE req public.taxguard_operations_requests%ROWTYPE; updated public.taxguard_operations_requests%ROWTYPE; r text;
BEGIN
  IF p_request_id IS NULL OR p_response_text IS NULL OR length(btrim(p_response_text)) NOT BETWEEN 2 AND 2000
     OR p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION 'OPS_REQUEST_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO req FROM public.taxguard_operations_requests WHERE tenant_id = p_tenant AND request_id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPS_REQUEST_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  r := public.taxguard_ops_request_actor(p_tenant, req.client_id, p_actor, false);
  IF r NOT IN ('client','prospective_client') THEN RAISE EXCEPTION 'OPS_REQUEST_CLIENT_ONLY' USING ERRCODE = 'P0001'; END IF;
  IF req.version <> p_expected_version THEN RAISE EXCEPTION 'OPS_REQUEST_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  IF req.status IN ('RESOLVED','CANCELLED') THEN RAISE EXCEPTION 'OPS_REQUEST_CLOSED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_operations_requests SET status = 'RESPONDED', version = req.version + 1, response_text = btrim(p_response_text), responded_by = p_actor, responded_at = now()
    WHERE tenant_id = p_tenant AND request_id = p_request_id RETURNING * INTO updated;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'OPS_REQUEST_RESPONDED', p_actor, r, jsonb_build_object('clientId', req.client_id, 'requestId', p_request_id));
  RETURN jsonb_build_object('request', public.taxguard_ops_request_json(updated));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_ops_request_respond(text,uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_ops_request_respond(text,uuid,text,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ops_request_resolve(
  p_tenant text, p_request_id uuid, p_actor text, p_status text, p_expected_version integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE req public.taxguard_operations_requests%ROWTYPE; updated public.taxguard_operations_requests%ROWTYPE; r text;
BEGIN
  IF p_request_id IS NULL OR p_status IS NULL OR p_status NOT IN ('RESOLVED','CANCELLED')
     OR p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION 'OPS_REQUEST_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO req FROM public.taxguard_operations_requests WHERE tenant_id = p_tenant AND request_id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'OPS_REQUEST_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  r := public.taxguard_ops_request_actor(p_tenant, req.client_id, p_actor, true);
  IF req.version <> p_expected_version THEN RAISE EXCEPTION 'OPS_REQUEST_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  IF req.status IN ('RESOLVED','CANCELLED') THEN RAISE EXCEPTION 'OPS_REQUEST_CLOSED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_operations_requests SET status = p_status, version = req.version + 1, resolved_by = p_actor, resolved_at = now()
    WHERE tenant_id = p_tenant AND request_id = p_request_id RETURNING * INTO updated;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'OPS_REQUEST_' || p_status, p_actor, r, jsonb_build_object('clientId', req.client_id, 'requestId', p_request_id));
  RETURN jsonb_build_object('request', public.taxguard_ops_request_json(updated));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_ops_request_resolve(text,uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_ops_request_resolve(text,uuid,text,text,integer) TO service_role;
