-- PROPOSAL ONLY. REVIEW ONLY; NOT APPLIED anywhere external.
-- Depends on 20261012260000 (taxguard_cases), 20261018090000 (taxguard_case_actor),
-- and 20270101130000 (preceding proposal order).
--
-- Durable Stage 15 monitoring items (replaces process-local case-authority-monitoring routes:
-- GET /monitoring, POST /monitoring, PATCH /monitoring/:id).
--   * Every operation verifies live case assignment or manager access via taxguard_case_actor.
--   * DELETE/TRUNCATE refused; status moves strictly forward (OPEN -> ACKNOWLEDGED -> IN_PROGRESS -> RESOLVED | DISMISSED)
--     with optimistic version checks and append-only audit rows.
--   * Zero client-role policies; trigger/helper functions revoked from all roles; 3 RPCs granted to service_role.

CREATE TABLE IF NOT EXISTS public.taxguard_case_monitoring_items (
  tenant_id VARCHAR(128) NOT NULL,
  item_id UUID NOT NULL DEFAULT gen_random_uuid(),
  case_id VARCHAR(128) NOT NULL,
  request_key VARCHAR(128) NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  kind VARCHAR(48) NOT NULL CHECK (kind IN ('DEADLINE','PAYMENT_WATCH','NOTICE_FOLLOWUP','TRANSCRIPT_CHECK','STATUS_POLL','OTHER')),
  title VARCHAR(240) NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 240),
  due_date DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACKNOWLEDGED','IN_PROGRESS','RESOLVED','DISMISSED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by VARCHAR(128),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, item_id),
  CONSTRAINT uq_taxguard_case_mon_key UNIQUE (tenant_id, case_id, request_key),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_taxguard_case_mon_case ON public.taxguard_case_monitoring_items (tenant_id, case_id, status, due_date);
ALTER TABLE public.taxguard_case_monitoring_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_monitoring_items FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_monitoring_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','version','updated_by','updated_at'];
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'MONITORING_ITEM_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable)
     OR NEW.version <> OLD.version + 1
     OR OLD.status IN ('RESOLVED','DISMISSED') THEN
    RAISE EXCEPTION 'MONITORING_ITEM_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_monitoring_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_taxguard_case_mon_guard ON public.taxguard_case_monitoring_items;
CREATE TRIGGER trg_taxguard_case_mon_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_monitoring_items
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_monitoring_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_mon_trunc ON public.taxguard_case_monitoring_items;
CREATE TRIGGER trg_taxguard_case_mon_trunc BEFORE TRUNCATE ON public.taxguard_case_monitoring_items
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_monitoring_guard();

CREATE OR REPLACE FUNCTION public.taxguard_case_monitoring_json(m public.taxguard_case_monitoring_items)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object(
    'itemId', m.item_id, 'caseId', m.case_id, 'kind', m.kind, 'title', m.title,
    'dueDate', m.due_date, 'status', m.status, 'version', m.version,
    'createdBy', m.created_by, 'createdAt', m.created_at, 'updatedBy', m.updated_by, 'updatedAt', m.updated_at
  )
$$;
REVOKE ALL ON FUNCTION public.taxguard_case_monitoring_json(public.taxguard_case_monitoring_items) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_monitoring_list(p_tenant text, p_case text, p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN COALESCE(
    (SELECT jsonb_agg(public.taxguard_case_monitoring_json(m) ORDER BY m.due_date NULLS LAST, m.created_at DESC)
     FROM public.taxguard_case_monitoring_items m WHERE m.tenant_id = p_tenant AND m.case_id = p_case),
    '[]'::jsonb
  );
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_monitoring_list(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_monitoring_list(text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_monitoring_create(
  p_tenant text, p_case text, p_actor text, p_kind text, p_title text, p_due_date date, p_request_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; existing public.taxguard_case_monitoring_items%ROWTYPE; inserted public.taxguard_case_monitoring_items%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_kind IS NULL OR p_kind NOT IN ('DEADLINE','PAYMENT_WATCH','NOTICE_FOLLOWUP','TRANSCRIPT_CHECK','STATUS_POLL','OTHER')
     OR p_title IS NULL OR length(btrim(p_title)) NOT BETWEEN 3 AND 240
     OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_.:-]{8,128}$' THEN
    RAISE EXCEPTION 'MONITORING_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array('taxguard.case.monitoring', p_tenant, p_case, p_request_key)::text, 0));
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  SELECT * INTO existing FROM public.taxguard_case_monitoring_items
    WHERE tenant_id = p_tenant AND case_id = p_case AND request_key = p_request_key;
  IF FOUND THEN
    IF existing.kind = p_kind AND existing.title = btrim(p_title) AND existing.created_by = p_actor
       AND existing.due_date IS NOT DISTINCT FROM p_due_date THEN
      RETURN jsonb_build_object('item', public.taxguard_case_monitoring_json(existing), 'replayed', true);
    END IF;
    RAISE EXCEPTION 'MONITORING_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  IF (a.c).status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.taxguard_case_monitoring_items(tenant_id, case_id, request_key, kind, title, due_date, created_by)
    VALUES (p_tenant, p_case, p_request_key, p_kind, btrim(p_title), p_due_date, p_actor)
    RETURNING * INTO inserted;
  INSERT INTO public.taxguard_audit_log(tenant_id, case_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, p_case, 'CASE_MONITORING_CREATED', p_actor, a.actor_role,
      jsonb_build_object('itemId', inserted.item_id, 'kind', p_kind));
  RETURN jsonb_build_object('item', public.taxguard_case_monitoring_json(inserted), 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_monitoring_create(text,text,text,text,text,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_monitoring_create(text,text,text,text,text,date,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_monitoring_update_status(
  p_tenant text, p_case text, p_item_id uuid, p_actor text, p_status text, p_expected_version integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; m public.taxguard_case_monitoring_items%ROWTYPE; updated public.taxguard_case_monitoring_items%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_item_id IS NULL OR p_status IS NULL OR p_status NOT IN ('ACKNOWLEDGED','IN_PROGRESS','RESOLVED','DISMISSED')
     OR p_expected_version IS NULL OR p_expected_version < 1 THEN
    RAISE EXCEPTION 'MONITORING_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO m FROM public.taxguard_case_monitoring_items WHERE tenant_id = p_tenant AND case_id = p_case AND item_id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'MONITORING_ITEM_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF (a.c).status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  IF m.version <> p_expected_version THEN RAISE EXCEPTION 'MONITORING_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  IF m.status IN ('RESOLVED','DISMISSED') THEN RAISE EXCEPTION 'MONITORING_ITEM_CLOSED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_case_monitoring_items SET status = p_status, version = m.version + 1, updated_by = p_actor, updated_at = now()
    WHERE tenant_id = p_tenant AND item_id = p_item_id RETURNING * INTO updated;
  INSERT INTO public.taxguard_audit_log(tenant_id, case_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, p_case, 'CASE_MONITORING_STATUS_' || p_status, p_actor, a.actor_role,
      jsonb_build_object('itemId', p_item_id, 'from', m.status, 'to', p_status));
  RETURN jsonb_build_object('item', public.taxguard_case_monitoring_json(updated));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_case_monitoring_update_status(text,text,uuid,text,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_case_monitoring_update_status(text,text,uuid,text,text,integer) TO service_role;
