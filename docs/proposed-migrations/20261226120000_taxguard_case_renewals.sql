-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012250000 (practice management), 20261012260000 (case workflow) and 20261018090000 (case access).
-- The yearly renewal (stages 17 and 18). Until now it existed only in the local development application.
--   * One next year for each case. It is a DRAFT engagement: new terms, a new team and a new case follow the usual steps.
--     Nothing of the old year counts as confirmed in the new one.
--   * An item worth carrying over (an unused loss, a credit) is a proposal of one person. The case reviewer or a manager,
--     never the same person, confirms or rejects it. A confirmed item is a note for the preparer, not a figure in a return.
-- The older table taxguard_renewal_records has no function and stays as it is: decision D13 is not touched.
CREATE TABLE IF NOT EXISTS public.taxguard_case_renewals (
  tenant_id VARCHAR(128) NOT NULL, case_id VARCHAR(128) NOT NULL, renewal_id UUID NOT NULL DEFAULT gen_random_uuid(),
  client_id VARCHAR(64) NOT NULL, from_year INTEGER NOT NULL, to_year INTEGER NOT NULL, engagement_id VARCHAR(128) NOT NULL,
  created_by VARCHAR(128) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, case_id), CONSTRAINT chk_taxguard_case_renewal_years CHECK (to_year = from_year + 1),
  CONSTRAINT uq_taxguard_case_renewal_engagement UNIQUE (tenant_id, client_id, engagement_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, client_id, engagement_id) REFERENCES public.taxguard_engagements(tenant_id, client_id, engagement_id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS public.taxguard_case_renewal_items (
  tenant_id VARCHAR(128) NOT NULL, case_id VARCHAR(128) NOT NULL, item_id UUID NOT NULL,
  category VARCHAR(24) NOT NULL CHECK (category IN ('CAPITAL_LOSS','NET_OPERATING_LOSS','CREDIT','DEPRECIATION','BASIS','CONTRIBUTION','ESTIMATED_PAYMENT','OTHER')),
  description VARCHAR(500) NOT NULL, amount_cents BIGINT,
  status VARCHAR(12) NOT NULL DEFAULT 'PROPOSED' CHECK (status IN ('PROPOSED','CONFIRMED','REJECTED')),
  proposed_by VARCHAR(128) NOT NULL, decided_by VARCHAR(128), decision_reason VARCHAR(500), decided_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, case_id, item_id),
  CONSTRAINT chk_taxguard_case_renewal_item_decision CHECK ((status = 'PROPOSED') = (decided_by IS NULL) AND (decided_by IS NULL OR decided_by <> proposed_by)),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_case_renewals(tenant_id, case_id) ON DELETE RESTRICT
);
ALTER TABLE public.taxguard_case_renewals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_case_renewal_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_renewals, public.taxguard_case_renewal_items FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_case_renew(p_tenant text, p_case text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; done public.taxguard_case_renewals; prior record; next_id text;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  PERFORM public.taxguard_practice_client_access(p_tenant, (a.c).client_id, p_actor, true);
  SELECT * INTO c FROM public.taxguard_cases WHERE tenant_id = p_tenant AND case_id = p_case FOR UPDATE;
  SELECT * INTO done FROM public.taxguard_case_renewals WHERE tenant_id = p_tenant AND case_id = p_case;
  IF NOT FOUND THEN
    IF c.tax_year + 1 > extract(year FROM now())::integer THEN RAISE EXCEPTION 'RENEWAL_YEAR_NOT_STARTED' USING ERRCODE = 'P0001'; END IF;
    SELECT title, type INTO prior FROM public.taxguard_engagements WHERE tenant_id = p_tenant AND client_id = c.client_id AND engagement_id = c.engagement_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'ENGAGEMENT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
    next_id := 'eng_' || left(encode(sha256(convert_to(concat_ws('|', p_tenant, p_case, c.tax_year + 1), 'UTF8')), 'hex'), 32);
    PERFORM public.taxguard_practice_create_engagement(p_tenant, c.client_id, p_actor, next_id,
      left(COALESCE(NULLIF(btrim(prior.title), ''), 'Engagement'), 230) || ' (renewal ' || (c.tax_year + 1) || ')', prior.type, 'Renewal of tax year ' || c.tax_year || '. New terms are needed.', ARRAY[c.tax_year + 1]);
    INSERT INTO public.taxguard_case_renewals(tenant_id, case_id, client_id, from_year, to_year, engagement_id, created_by)
      VALUES (p_tenant, p_case, c.client_id, c.tax_year, c.tax_year + 1, next_id, p_actor) RETURNING * INTO done;
    PERFORM public.taxguard_case_audit(p_tenant, c.client_id, p_case, p_actor, a.actor_role, 'CASE_YEAR_RENEWED',
      jsonb_build_object('renewalId', done.renewal_id, 'engagementId', next_id, 'fromYear', done.from_year, 'toYear', done.to_year));
    RETURN jsonb_build_object('renewalId', done.renewal_id, 'engagementId', next_id, 'fromYear', done.from_year, 'toYear', done.to_year, 'created', true);
  END IF;
  RETURN jsonb_build_object('renewalId', done.renewal_id, 'engagementId', done.engagement_id, 'fromYear', done.from_year, 'toYear', done.to_year, 'created', false);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_renewal_item_propose(p_tenant text, p_case text, p_actor text, p_item uuid, p_category text, p_description text, p_amount_cents bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; content text; added integer;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_item IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  content := public.taxguard_practice_text(p_description, 5, 500, 'RENEWAL_INPUT_INVALID');
  IF (p_category IN ('CAPITAL_LOSS','NET_OPERATING_LOSS','CREDIT','DEPRECIATION','BASIS','CONTRIBUTION','ESTIMATED_PAYMENT','OTHER')) IS NOT TRUE OR content ~ '\d{3}-?\d{2}-?\d{4}'
     OR p_amount_cents < 0 THEN
    RAISE EXCEPTION 'RENEWAL_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.taxguard_case_renewals WHERE tenant_id = p_tenant AND case_id = p_case;
  IF NOT FOUND THEN RAISE EXCEPTION 'RENEWAL_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.taxguard_case_renewal_items(tenant_id, case_id, item_id, category, description, amount_cents, proposed_by)
    VALUES (p_tenant, p_case, p_item, p_category, content, p_amount_cents, p_actor) ON CONFLICT (tenant_id, case_id, item_id) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  IF added = 0 THEN
    PERFORM 1 FROM public.taxguard_case_renewal_items WHERE tenant_id = p_tenant AND case_id = p_case AND item_id = p_item AND proposed_by = p_actor
      AND category = p_category AND description = content AND amount_cents IS NOT DISTINCT FROM p_amount_cents;
    IF NOT FOUND THEN RAISE EXCEPTION 'RENEWAL_ITEM_CONFLICT' USING ERRCODE = 'P0001'; END IF;
    RETURN jsonb_build_object('itemId', p_item, 'created', false);
  END IF;
  PERFORM public.taxguard_case_audit(p_tenant, (a.c).client_id, p_case, p_actor, a.actor_role, 'CASE_RENEWAL_ITEM_PROPOSED', jsonb_build_object('itemId', p_item, 'category', p_category));
  RETURN jsonb_build_object('itemId', p_item, 'created', true);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_renewal_item_decide(p_tenant text, p_case text, p_actor text, p_item uuid, p_decision text, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; i public.taxguard_case_renewal_items; reason text;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF (p_decision IN ('CONFIRMED','REJECTED')) IS NOT TRUE THEN RAISE EXCEPTION 'RENEWAL_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  reason := public.taxguard_practice_text(p_reason, 5, 500, 'RENEWAL_REASON_REQUIRED');
  SELECT * INTO i FROM public.taxguard_case_renewal_items WHERE tenant_id = p_tenant AND case_id = p_case AND item_id = p_item FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RENEWAL_ITEM_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF p_actor = i.proposed_by OR NOT (public.taxguard_practice_is_manager(a.actor_role) OR (a.c).reviewer_uid = p_actor) THEN
    RAISE EXCEPTION 'RENEWAL_REVIEWER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF i.status <> 'PROPOSED' THEN RAISE EXCEPTION 'RENEWAL_ITEM_DECIDED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_case_renewal_items SET status = p_decision, decided_by = p_actor, decision_reason = reason, decided_at = now()
    WHERE tenant_id = p_tenant AND case_id = p_case AND item_id = p_item;
  PERFORM public.taxguard_case_audit(p_tenant, (a.c).client_id, p_case, p_actor, a.actor_role, 'CASE_RENEWAL_ITEM_DECIDED', jsonb_build_object('itemId', p_item, 'decision', p_decision, 'reason', reason));
  RETURN jsonb_build_object('itemId', p_item, 'status', p_decision);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_renewal_get(p_tenant text, p_case text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN (SELECT jsonb_build_object('renewalId', r.renewal_id, 'fromYear', r.from_year, 'toYear', r.to_year, 'engagementId', r.engagement_id, 'engagementStatus', e.status, 'createdBy', r.created_by, 'createdAt', r.created_at,
      'items', COALESCE((SELECT jsonb_agg(jsonb_build_object('itemId', i.item_id, 'category', i.category, 'description', i.description, 'amountCents', i.amount_cents, 'status', i.status,
        'proposedBy', i.proposed_by, 'decidedBy', i.decided_by, 'decisionReason', i.decision_reason) ORDER BY i.created_at, i.item_id)
        FROM public.taxguard_case_renewal_items i WHERE i.tenant_id = r.tenant_id AND i.case_id = r.case_id), '[]'::jsonb))
    FROM public.taxguard_case_renewals r JOIN public.taxguard_engagements e ON e.tenant_id = r.tenant_id AND e.client_id = r.client_id AND e.engagement_id = r.engagement_id
    WHERE r.tenant_id = p_tenant AND r.case_id = p_case);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_case_renew(text, text, text), public.taxguard_renewal_item_propose(text, text, text, uuid, text, text, bigint),
  public.taxguard_renewal_item_decide(text, text, text, uuid, text, text), public.taxguard_renewal_get(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_case_renew(text, text, text), public.taxguard_renewal_item_propose(text, text, text, uuid, text, text, bigint),
  public.taxguard_renewal_item_decide(text, text, text, uuid, text, text), public.taxguard_renewal_get(text, text, text) TO service_role;
