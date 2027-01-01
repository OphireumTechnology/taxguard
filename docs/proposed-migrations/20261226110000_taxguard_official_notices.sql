-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012260000 (case workflow) and 20261018090000 (case access by live assignment).
-- A register of letters from tax offices for a case (stages 13 and 14). Until now such a letter could be recorded only in the
-- local development application. A record says what the office wrote, until when an answer is due and what the practice did.
-- It never sends anything to an office, never confirms a filing and never changes the stage of a case.
--   * One record for each letter: the same office, code and date on one case is refused under another request.
--   * OPEN, IN_PROGRESS, READY_FOR_REVIEW, CLOSED. The person who prepared the outcome cannot close it: closing needs the
--     case reviewer or a manager, and a reason. Each step is in the audit log.
CREATE TABLE IF NOT EXISTS public.taxguard_official_notices (
  tenant_id VARCHAR(128) NOT NULL, case_id VARCHAR(128) NOT NULL, notice_id UUID NOT NULL,
  agency VARCHAR(8) NOT NULL CHECK (agency IN ('IRS','STATE','LOCAL','FOREIGN')),
  jurisdiction VARCHAR(8) NOT NULL DEFAULT '',
  notice_code VARCHAR(40) NOT NULL, notice_date DATE NOT NULL, received_date DATE NOT NULL, response_due DATE,
  amount_cents BIGINT CHECK (amount_cents >= 0), summary VARCHAR(1000) NOT NULL, document_id VARCHAR(128),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','READY_FOR_REVIEW','CLOSED')),
  outcome VARCHAR(32) CHECK (outcome IN ('NO_CHANGE_NEEDED','RESPONSE_PREPARED','AMENDMENT_NEEDED','PAYMENT_DECISION_BY_CLIENT')),
  recorded_by VARCHAR(128) NOT NULL, prepared_by VARCHAR(128), closed_by VARCHAR(128), last_reason VARCHAR(500),
  version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, case_id, notice_id),
  CONSTRAINT uq_taxguard_official_notice UNIQUE (tenant_id, case_id, agency, jurisdiction, notice_code, notice_date),
  CONSTRAINT chk_taxguard_official_notice_closed CHECK (status <> 'CLOSED' OR (closed_by IS NOT NULL AND prepared_by IS NOT NULL AND closed_by <> prepared_by AND outcome IS NOT NULL)),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT
);
ALTER TABLE public.taxguard_official_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_official_notices FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_notice_record(p_tenant text, p_case text, p_actor text, p_notice uuid, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; n public.taxguard_official_notices; seen public.taxguard_official_notices;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_notice IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  BEGIN
    n.agency := p_input->>'agency'; n.jurisdiction := COALESCE(p_input->>'jurisdiction', ''); n.notice_code := upper(btrim(p_input->>'noticeCode'));
    n.notice_date := (p_input->>'noticeDate')::date; n.received_date := (p_input->>'receivedDate')::date; n.response_due := (p_input->>'responseDue')::date;
    n.amount_cents := (p_input->>'amountCents')::bigint; n.document_id := NULLIF(p_input->>'documentId', '');
  EXCEPTION WHEN data_exception THEN RAISE EXCEPTION 'NOTICE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END;
  n.summary := public.taxguard_practice_text(p_input->>'summary', 5, 1000, 'NOTICE_INPUT_INVALID');
  IF (n.agency IN ('IRS','STATE','LOCAL','FOREIGN')) IS NOT TRUE OR (n.notice_code ~ '^[A-Z0-9][A-Z0-9 ./-]{0,39}$') IS NOT TRUE
     OR n.jurisdiction !~ '^[A-Z]{0,8}$' OR (n.agency = 'STATE' AND n.jurisdiction !~ '^[A-Z]{2}$') OR (n.agency = 'IRS' AND n.jurisdiction <> '')
     OR n.notice_date IS NULL OR n.received_date IS NULL OR n.received_date < n.notice_date OR n.notice_date < DATE '2000-01-01'
     OR n.received_date > current_date + 1 OR n.response_due < n.notice_date OR n.amount_cents < 0
     OR n.summary ~ '\d{3}-?\d{2}-?\d{4}' THEN
    RAISE EXCEPTION 'NOTICE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  -- Requests about the same case wait for each other here, so that two of them never both see "not recorded yet".
  PERFORM 1 FROM public.taxguard_cases WHERE tenant_id = p_tenant AND case_id = p_case FOR UPDATE;
  SELECT * INTO seen FROM public.taxguard_official_notices WHERE tenant_id = p_tenant AND case_id = p_case AND notice_id = p_notice;
  IF FOUND THEN
    IF (seen.agency, seen.jurisdiction, seen.notice_code, seen.notice_date, seen.received_date, seen.summary, seen.recorded_by)
         = (n.agency, n.jurisdiction, n.notice_code, n.notice_date, n.received_date, n.summary, p_actor)
       AND seen.response_due IS NOT DISTINCT FROM n.response_due AND seen.amount_cents IS NOT DISTINCT FROM n.amount_cents AND seen.document_id IS NOT DISTINCT FROM n.document_id THEN
      RETURN jsonb_build_object('noticeId', p_notice, 'created', false);
    END IF;
    RAISE EXCEPTION 'NOTICE_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  IF n.document_id IS NOT NULL THEN
    PERFORM 1 FROM public.taxguard_documents WHERE tenant_id = p_tenant AND client_id = (a.c).client_id AND case_id = p_case AND document_id = n.document_id AND quarantine_status = 'CLEAN';
    IF NOT FOUND THEN RAISE EXCEPTION 'NOTICE_DOCUMENT_UNAVAILABLE' USING ERRCODE = 'P0001'; END IF;
  END IF;
  BEGIN
    INSERT INTO public.taxguard_official_notices(tenant_id, case_id, notice_id, agency, jurisdiction, notice_code, notice_date, received_date, response_due, amount_cents, summary, document_id, recorded_by)
      VALUES (p_tenant, p_case, p_notice, n.agency, n.jurisdiction, n.notice_code, n.notice_date, n.received_date, n.response_due, n.amount_cents, n.summary, n.document_id, p_actor);
  EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'NOTICE_ALREADY_RECORDED' USING ERRCODE = 'P0001';
  END;
  PERFORM public.taxguard_case_audit(p_tenant, (a.c).client_id, p_case, p_actor, a.actor_role, 'CASE_NOTICE_RECORDED',
    jsonb_build_object('noticeId', p_notice, 'agency', n.agency, 'noticeCode', n.notice_code, 'responseDue', n.response_due));
  RETURN jsonb_build_object('noticeId', p_notice, 'created', true);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_notice_move(p_tenant text, p_case text, p_actor text, p_notice uuid, p_to text, p_version integer, p_outcome text, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; n public.taxguard_official_notices; reason text; reviewing boolean;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  SELECT * INTO n FROM public.taxguard_official_notices WHERE tenant_id = p_tenant AND case_id = p_case AND notice_id = p_notice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOTICE_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF p_version IS NULL OR n.version <> p_version THEN RAISE EXCEPTION 'NOTICE_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  IF ((n.status, p_to) IN (('OPEN','IN_PROGRESS'), ('IN_PROGRESS','READY_FOR_REVIEW'), ('READY_FOR_REVIEW','IN_PROGRESS'), ('READY_FOR_REVIEW','CLOSED'))) IS NOT TRUE THEN
    RAISE EXCEPTION 'NOTICE_STATUS_INVALID' USING ERRCODE = 'P0001';
  END IF;
  reason := public.taxguard_practice_text(p_reason, 0, 500, 'NOTICE_REASON_REQUIRED');
  reviewing := n.status = 'READY_FOR_REVIEW';
  IF p_to = 'READY_FOR_REVIEW' AND (p_outcome IN ('NO_CHANGE_NEEDED','RESPONSE_PREPARED','AMENDMENT_NEEDED','PAYMENT_DECISION_BY_CLIENT')) IS NOT TRUE THEN
    RAISE EXCEPTION 'NOTICE_OUTCOME_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF p_to = 'CLOSED' AND (p_actor = n.prepared_by OR NOT (public.taxguard_practice_is_manager(a.actor_role) OR (a.c).reviewer_uid = p_actor)) THEN
    RAISE EXCEPTION 'NOTICE_REVIEWER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF reviewing AND length(COALESCE(reason, '')) < 5 THEN RAISE EXCEPTION 'NOTICE_REASON_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_official_notices SET status = p_to, version = version + 1, updated_at = now(), last_reason = COALESCE(reason, last_reason),
      outcome = CASE p_to WHEN 'READY_FOR_REVIEW' THEN p_outcome WHEN 'CLOSED' THEN outcome END,
      prepared_by = CASE p_to WHEN 'READY_FOR_REVIEW' THEN p_actor WHEN 'CLOSED' THEN prepared_by END,
      closed_by = CASE p_to WHEN 'CLOSED' THEN p_actor END
    WHERE tenant_id = p_tenant AND case_id = p_case AND notice_id = p_notice;
  PERFORM public.taxguard_case_audit(p_tenant, (a.c).client_id, p_case, p_actor, a.actor_role, 'CASE_NOTICE_MOVED',
    jsonb_build_object('noticeId', p_notice, 'from', n.status, 'to', p_to, 'outcome', COALESCE(p_outcome, n.outcome), 'reason', reason));
  RETURN jsonb_build_object('noticeId', p_notice, 'status', p_to, 'version', n.version + 1);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_notice_list(p_tenant text, p_case text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('noticeId', notice_id, 'agency', agency, 'jurisdiction', jurisdiction, 'noticeCode', notice_code, 'noticeDate', notice_date,
      'receivedDate', received_date, 'responseDue', response_due, 'overdue', status <> 'CLOSED' AND response_due < current_date, 'amountCents', amount_cents, 'summary', summary,
      'documentId', document_id, 'status', status, 'outcome', outcome, 'recordedBy', recorded_by, 'preparedBy', prepared_by, 'closedBy', closed_by, 'lastReason', last_reason,
      'version', version, 'sentByTaxGuard', false) ORDER BY (status = 'CLOSED'), response_due NULLS LAST, notice_date, notice_id)
    FROM public.taxguard_official_notices WHERE tenant_id = p_tenant AND case_id = p_case), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_notice_record(text, text, text, uuid, jsonb), public.taxguard_notice_move(text, text, text, uuid, text, integer, text, text), public.taxguard_notice_list(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_notice_record(text, text, text, uuid, jsonb), public.taxguard_notice_move(text, text, text, uuid, text, integer, text, text), public.taxguard_notice_list(text, text, text) TO service_role;
