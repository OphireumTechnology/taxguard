-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012270000 (documents), 20261018090000 (case access), 20261019120000 (returns), 20261019180000 (final
-- authorization), 20261019190000 (signature package) and 20261231090000 (review list).
--
-- Open points of a case: something is missing, contradictory or unclear. Until now a person could only write a loose note;
-- the records that blocked a return existed in the local development application alone.
--   * Anyone who works on the case opens a point and answers it. The live reviewer or a manager closes it, never the person
--     who wrote the answer. They can also send it back with a reason.
--   * Every text stays readable. Nothing is overwritten or deleted.
--   * While a point is not closed, a draft return of the case cannot be approved, finally authorized or released for signature.
--   * A point changes no figure, no stage and no document, and sends nothing to the client.
-- The idea of a stored exception comes from the Antigravity proposal of the same day (bbb6bf82). Letters from tax offices
-- have their own register (20261226110000) and are not repeated here.

CREATE TABLE IF NOT EXISTS public.taxguard_case_exceptions (
  tenant_id VARCHAR(128) NOT NULL,
  case_id VARCHAR(128) NOT NULL,
  exception_id UUID NOT NULL,
  kind VARCHAR(24) NOT NULL CHECK (kind IN ('MISSING_INFORMATION','CONTRADICTION','UNCLEAR_AMOUNT','OTHER')),
  summary VARCHAR(1000) NOT NULL CHECK (length(btrim(summary)) >= 5),
  document_id VARCHAR(128),
  document_version INTEGER,
  status VARCHAR(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ANSWERED','CLOSED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  opened_by VARCHAR(128) NOT NULL,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_by VARCHAR(128),
  answered_at TIMESTAMPTZ,
  closed_by VARCHAR(128),
  closed_at TIMESTAMPTZ,
  PRIMARY KEY (tenant_id, case_id, exception_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT,
  CHECK ((document_id IS NULL) = (document_version IS NULL)),
  CHECK ((status = 'OPEN') = (answered_by IS NULL) AND (answered_by IS NULL) = (answered_at IS NULL)),
  CHECK ((status = 'CLOSED') = (closed_by IS NOT NULL) AND (closed_by IS NULL) = (closed_at IS NULL)),
  CHECK (closed_by IS NULL OR closed_by <> answered_by)
);
CREATE INDEX IF NOT EXISTS taxguard_case_exceptions_waiting ON public.taxguard_case_exceptions(tenant_id, case_id) WHERE status <> 'CLOSED';
CREATE TABLE IF NOT EXISTS public.taxguard_case_exception_events (
  tenant_id VARCHAR(128) NOT NULL,
  case_id VARCHAR(128) NOT NULL,
  exception_id UUID NOT NULL,
  version INTEGER NOT NULL CHECK (version > 1),
  action VARCHAR(12) NOT NULL CHECK (action IN ('ANSWERED','RETURNED','CLOSED')),
  note VARCHAR(2000) NOT NULL,
  actor_uid VARCHAR(128) NOT NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, case_id, exception_id, version),
  FOREIGN KEY (tenant_id, case_id, exception_id) REFERENCES public.taxguard_case_exceptions(tenant_id, case_id, exception_id) ON DELETE RESTRICT
);
ALTER TABLE public.taxguard_case_exceptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_case_exception_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_exceptions, public.taxguard_case_exception_events FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_exceptions_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE state text[] := ARRAY['status','version','answered_by','answered_at','closed_by','closed_at'];
BEGIN
  IF TG_OP <> 'UPDATE' OR TG_TABLE_NAME <> 'taxguard_case_exceptions' THEN RAISE EXCEPTION 'CASE_EXCEPTION_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF (to_jsonb(NEW) - state) IS DISTINCT FROM (to_jsonb(OLD) - state) OR NEW.version <> OLD.version + 1
     OR ((OLD.status, NEW.status) IN (('OPEN','ANSWERED'), ('ANSWERED','OPEN'), ('ANSWERED','CLOSED'))) IS NOT TRUE
     OR (NEW.status = 'CLOSED' AND (NEW.answered_by, NEW.answered_at) IS DISTINCT FROM (OLD.answered_by, OLD.answered_at)) THEN
    RAISE EXCEPTION 'CASE_EXCEPTION_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_case_exceptions_guard ON public.taxguard_case_exceptions;
CREATE TRIGGER trg_taxguard_case_exceptions_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_exceptions FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_exceptions_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_exceptions_truncate ON public.taxguard_case_exceptions;
CREATE TRIGGER trg_taxguard_case_exceptions_truncate BEFORE TRUNCATE ON public.taxguard_case_exceptions FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_exceptions_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_exception_events_guard ON public.taxguard_case_exception_events;
CREATE TRIGGER trg_taxguard_case_exception_events_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_exception_events FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_exceptions_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_exception_events_truncate ON public.taxguard_case_exception_events;
CREATE TRIGGER trg_taxguard_case_exception_events_truncate BEFORE TRUNCATE ON public.taxguard_case_exception_events FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_exceptions_guard();

-- Opening a point and approving a return of the same case wait for each other, so that neither misses the other.
CREATE OR REPLACE FUNCTION public.taxguard_case_exception_lock(p_tenant text, p_case text) RETURNS void
LANGUAGE sql SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT pg_advisory_xact_lock(hashtextextended('taxguard.case.exception|' || p_tenant || '|' || p_case, 0)) $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_exception_open(p_tenant text, p_case text, p_actor text, p_exception uuid, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; seen public.taxguard_case_exceptions; kind_ text := p_input->>'kind'; summary_ text; document_ text := NULLIF(p_input->>'documentId', ''); version_ integer;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_exception IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  summary_ := public.taxguard_practice_text(p_input->>'summary', 5, 1000, 'CASE_EXCEPTION_INPUT_INVALID');
  IF (kind_ IN ('MISSING_INFORMATION','CONTRADICTION','UNCLEAR_AMOUNT','OTHER')) IS NOT TRUE OR summary_ ~ '\d{3}-?\d{2}-?\d{4}' THEN
    RAISE EXCEPTION 'CASE_EXCEPTION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.taxguard_case_exception_lock(p_tenant, p_case);
  -- Checked after the wait: the access or the case may have ended meanwhile.
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  SELECT * INTO seen FROM public.taxguard_case_exceptions WHERE tenant_id = p_tenant AND case_id = p_case AND exception_id = p_exception;
  IF FOUND THEN
    IF (seen.kind, seen.summary, seen.opened_by) = (kind_, summary_, p_actor) AND seen.document_id IS NOT DISTINCT FROM document_ THEN
      RETURN jsonb_build_object('exceptionId', p_exception, 'created', false);
    END IF;
    RAISE EXCEPTION 'CASE_EXCEPTION_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  IF c.status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  IF document_ IS NOT NULL THEN
    SELECT max(version) INTO version_ FROM public.taxguard_documents WHERE tenant_id = p_tenant AND client_id = c.client_id AND case_id = p_case AND document_id = document_ AND quarantine_status = 'CLEAN';
    IF version_ IS NULL THEN RAISE EXCEPTION 'CASE_EXCEPTION_DOCUMENT_UNAVAILABLE' USING ERRCODE = 'P0001'; END IF;
  END IF;
  INSERT INTO public.taxguard_case_exceptions(tenant_id, case_id, exception_id, kind, summary, document_id, document_version, opened_by)
    VALUES (p_tenant, p_case, p_exception, kind_, summary_, document_, version_, p_actor);
  PERFORM public.taxguard_case_audit(p_tenant, c.client_id, p_case, p_actor, a.actor_role, 'CASE_EXCEPTION_OPENED', jsonb_build_object('exceptionId', p_exception, 'kind', kind_));
  RETURN jsonb_build_object('exceptionId', p_exception, 'created', true);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_exception_move(p_tenant text, p_case text, p_actor text, p_exception uuid, p_action text, p_version integer, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; x public.taxguard_case_exceptions; note_ text; to_ text;
BEGIN
  PERFORM 1 FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  SELECT * INTO x FROM public.taxguard_case_exceptions WHERE tenant_id = p_tenant AND case_id = p_case AND exception_id = p_exception FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CASE_EXCEPTION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  note_ := public.taxguard_practice_text(p_note, 5, 2000, 'CASE_EXCEPTION_INPUT_INVALID');
  IF note_ ~ '\d{3}-?\d{2}-?\d{4}' OR (p_action IN ('answer','return','close')) IS NOT TRUE THEN RAISE EXCEPTION 'CASE_EXCEPTION_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF p_version IS NULL OR x.version <> p_version THEN RAISE EXCEPTION 'CASE_EXCEPTION_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  IF x.status <> (CASE p_action WHEN 'answer' THEN 'OPEN' ELSE 'ANSWERED' END) THEN RAISE EXCEPTION 'CASE_EXCEPTION_STATUS_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF c.status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  IF p_action <> 'answer' AND (p_actor = x.answered_by OR NOT (public.taxguard_practice_is_manager(a.actor_role) OR (p_actor IS NOT DISTINCT FROM c.reviewer_uid
      AND public.taxguard_case_slot_live(p_tenant, c.client_id, c.engagement_id, c.tax_year, NULL, c.reviewer_uid, p_actor)))) THEN
    RAISE EXCEPTION 'CASE_EXCEPTION_REVIEWER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  to_ := CASE p_action WHEN 'answer' THEN 'ANSWERED' WHEN 'return' THEN 'OPEN' ELSE 'CLOSED' END;
  UPDATE public.taxguard_case_exceptions SET status = to_, version = version + 1,
      answered_by = CASE p_action WHEN 'answer' THEN p_actor WHEN 'close' THEN answered_by END, answered_at = CASE p_action WHEN 'answer' THEN now() WHEN 'close' THEN answered_at END,
      closed_by = CASE p_action WHEN 'close' THEN p_actor END, closed_at = CASE p_action WHEN 'close' THEN now() END
    WHERE tenant_id = p_tenant AND case_id = p_case AND exception_id = p_exception;
  INSERT INTO public.taxguard_case_exception_events(tenant_id, case_id, exception_id, version, action, note, actor_uid)
    VALUES (p_tenant, p_case, p_exception, x.version + 1, CASE p_action WHEN 'answer' THEN 'ANSWERED' WHEN 'return' THEN 'RETURNED' ELSE 'CLOSED' END, note_, p_actor);
  PERFORM public.taxguard_case_audit(p_tenant, c.client_id, p_case, p_actor, a.actor_role, 'CASE_EXCEPTION_MOVED', jsonb_build_object('exceptionId', p_exception, 'from', x.status, 'to', to_));
  RETURN jsonb_build_object('exceptionId', p_exception, 'status', to_, 'version', x.version + 1);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_exception_list(p_tenant text, p_case text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; reviewing boolean;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  reviewing := public.taxguard_practice_is_manager(a.actor_role) OR (p_actor IS NOT DISTINCT FROM c.reviewer_uid
    AND public.taxguard_case_slot_live(p_tenant, c.client_id, c.engagement_id, c.tax_year, NULL, c.reviewer_uid, p_actor));
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('exceptionId', x.exception_id, 'kind', x.kind, 'summary', x.summary, 'documentId', x.document_id, 'documentVersion', x.document_version,
      'status', x.status, 'version', x.version, 'openedBy', x.opened_by, 'openedAt', x.opened_at, 'canClose', x.status = 'ANSWERED' AND reviewing AND x.answered_by <> p_actor,
      'history', COALESCE((SELECT jsonb_agg(jsonb_build_object('action', e.action, 'note', e.note, 'by', e.actor_uid, 'at', e.at) ORDER BY e.version) FROM public.taxguard_case_exception_events e
        WHERE e.tenant_id = x.tenant_id AND e.case_id = x.case_id AND e.exception_id = x.exception_id), '[]'::jsonb)) ORDER BY x.status = 'CLOSED', x.opened_at, x.exception_id)
    FROM public.taxguard_case_exceptions x WHERE x.tenant_id = p_tenant AND x.case_id = p_case), '[]'::jsonb);
END $$;

-- A return of a case with an open point is not approved, finally authorized or released for signature, whoever asks.
CREATE OR REPLACE FUNCTION public.taxguard_case_exception_gate() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.taxguard_case_exception_lock(NEW.tenant_id, NEW.case_id);
  IF EXISTS (SELECT 1 FROM public.taxguard_case_exceptions WHERE tenant_id = NEW.tenant_id AND case_id = NEW.case_id AND status <> 'CLOSED') THEN
    RAISE EXCEPTION 'CASE_EXCEPTIONS_OPEN' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_tax_return_versions_exceptions ON public.taxguard_tax_return_versions;
CREATE TRIGGER trg_taxguard_tax_return_versions_exceptions BEFORE UPDATE ON public.taxguard_tax_return_versions FOR EACH ROW
  WHEN (NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM 'APPROVED') EXECUTE FUNCTION public.taxguard_case_exception_gate();
DROP TRIGGER IF EXISTS trg_taxguard_tax_return_final_exceptions ON public.taxguard_tax_return_final_authorizations;
CREATE TRIGGER trg_taxguard_tax_return_final_exceptions BEFORE INSERT ON public.taxguard_tax_return_final_authorizations FOR EACH ROW
  WHEN (NEW.outcome = 'AUTHORIZED') EXECUTE FUNCTION public.taxguard_case_exception_gate();
DROP TRIGGER IF EXISTS trg_taxguard_tax_return_signature_exceptions ON public.taxguard_tax_return_signature_packages;
CREATE TRIGGER trg_taxguard_tax_return_signature_exceptions BEFORE INSERT ON public.taxguard_tax_return_signature_packages FOR EACH ROW
  EXECUTE FUNCTION public.taxguard_case_exception_gate();

-- Current definition: 20261231090000. Added: answered points that wait for the reviewer.
CREATE OR REPLACE FUNCTION public.taxguard_case_review_queue(p_tenant text, p_actor text, p_case text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; live boolean;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  live := p_actor IS NOT DISTINCT FROM c.reviewer_uid AND public.taxguard_case_slot_live(p_tenant, c.client_id, c.engagement_id, c.tax_year, NULL, c.reviewer_uid, p_actor);
  RETURN jsonb_build_object('caseId', c.case_id, 'reviewer', live, 'waiting', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('kind', q.kind, 'id', q.id, 'title', left(q.title, 200), 'preparedBy', q.by, 'since', q.since, 'canDecide', live AND q.by IS DISTINCT FROM p_actor)
        ORDER BY q.since, q.kind, q.id) FROM (
      SELECT 'WORKPAPER' AS kind, workpaper_id::text AS id, 'WP-' || workpaper_no || ' ' || title AS title, prepared_by AS by, COALESCE(submitted_at, created_at) AS since
        FROM public.taxguard_case_workpapers WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED'
      UNION ALL SELECT 'CALCULATION', run_id::text, 'Calculation ' || left(run_id::text, 8), requested_by, created_at
        FROM public.taxguard_tax_calc_runs WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'COMPUTED'
      UNION ALL SELECT 'RESEARCH', memo_id::text, question, prepared_by, created_at
        FROM public.taxguard_tax_research_memos WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED'
      UNION ALL SELECT 'CONCLUSION', conclusion_id::text, statement, prepared_by, COALESCE(submitted_at, created_at)
        FROM public.taxguard_tax_conclusions WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'READY_FOR_REVIEW'
      UNION ALL SELECT 'RETURN_VERSION', return_version_id::text, 'Draft return version ' || version, prepared_by, COALESCE(submitted_at, created_at)
        FROM public.taxguard_tax_return_versions WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED'
      UNION ALL SELECT 'BOOK_TO_TAX', workpaper_id::text, 'Book-to-tax figures ' || return_family, generated_by, created_at
        FROM public.taxguard_b2t_workpapers WHERE tenant_id = p_tenant AND client_id = c.client_id AND case_id = p_case AND status = 'DRAFT'
      UNION ALL SELECT 'PLAN', plan_id::text, 'PLAN-' || plan_no || ' ' || title, prepared_by, created_at
        FROM public.taxguard_case_plans WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED'
      UNION ALL SELECT 'EXCEPTION', exception_id::text, 'Answered: ' || summary, answered_by, answered_at
        FROM public.taxguard_case_exceptions WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'ANSWERED') q), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION public.taxguard_case_exceptions_guard(), public.taxguard_case_exception_lock(text, text), public.taxguard_case_exception_gate(),
  public.taxguard_case_exception_open(text, text, text, uuid, jsonb), public.taxguard_case_exception_move(text, text, text, uuid, text, integer, text),
  public.taxguard_case_exception_list(text, text, text), public.taxguard_case_review_queue(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_case_exception_open(text, text, text, uuid, jsonb), public.taxguard_case_exception_move(text, text, text, uuid, text, integer, text),
  public.taxguard_case_exception_list(text, text, text), public.taxguard_case_review_queue(text, text, text) TO service_role;
