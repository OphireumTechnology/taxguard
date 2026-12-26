-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261018070000 (ledger year scope), 20261018150000 (tax research) and 20261019100000 (tax conclusions).
-- A bank reconciliation, a research memo or a tax conclusion that was sent again, because its answer was lost, was stored
-- twice, and each open one keeps the case from going on. The second reconciliation could not even be finished, because
-- its transactions belong to the first. An identical request now gives the open one again and writes nothing. A
-- reconciliation that is already finalized cannot be opened again with the same figures. Nothing else changes; the
-- rights of the functions stay as they are.

-- Current definition: 20261018070000. Added: the lock and the check for an identical one.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_start_reconciliation(p_tenant text, p_client text, p_actor text, p_account text, p_tax_year integer,
  p_start date, p_end date, p_beginning bigint, p_ending bigint, p_tolerance bigint) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; id uuid; state text;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  PERFORM public.taxguard_ledger_year_guard(p_tenant, p_client, p_actor, r, p_tax_year);
  PERFORM 1 FROM public.taxguard_ledger_accounts WHERE tenant_id = p_tenant AND client_id = p_client AND account_id = p_account AND account_type IN ('ASSET','LIABILITY');
  IF NOT FOUND THEN RAISE EXCEPTION 'BANK_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  -- One start per account at a time: an identical request must see the one before it.
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard.ledger.reconcile|' || p_tenant || '|' || p_client || '|' || p_account, 0));
  SELECT x.reconciliation_id, x.status INTO id, state FROM public.taxguard_ledger_reconciliations x WHERE x.tenant_id = p_tenant AND x.client_id = p_client AND x.account_id = p_account
    AND x.tax_year = p_tax_year AND x.statement_start = p_start AND x.statement_end = p_end AND x.beginning_cents = p_beginning AND x.ending_cents = p_ending
    AND x.tolerance_cents = COALESCE(p_tolerance, 0) ORDER BY (x.status = 'CLOSED') DESC, x.created_at LIMIT 1;
  IF state = 'CLOSED' THEN RAISE EXCEPTION 'RECONCILIATION_ALREADY_CLOSED' USING ERRCODE = 'P0001'; END IF;
  IF id IS NOT NULL THEN RETURN jsonb_build_object('reconciliationId', id); END IF;
  BEGIN
    INSERT INTO public.taxguard_ledger_reconciliations(tenant_id, client_id, account_id, tax_year, statement_start, statement_end, beginning_cents, ending_cents, tolerance_cents, created_by)
      VALUES (p_tenant, p_client, p_account, p_tax_year, p_start, p_end, p_beginning, p_ending, COALESCE(p_tolerance, 0), p_actor) RETURNING reconciliation_id INTO id;
  EXCEPTION WHEN check_violation OR not_null_violation THEN RAISE EXCEPTION 'LEDGER_INPUT_INVALID' USING ERRCODE = 'P0001';
  END;
  PERFORM public.taxguard_ledger_audit(p_tenant, p_client, p_actor, r, 'LEDGER_RECONCILIATION_STARTED', jsonb_build_object('reconciliationId', id, 'accountId', p_account));
  RETURN jsonb_build_object('reconciliationId', id);
END $$;

-- Current definition: 20261018150000. Added: the lock and the check for an identical draft of the same person.
CREATE OR REPLACE FUNCTION public.taxguard_tax_research_open(p_tenant text, p_actor text, p_case text, p_question text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; r text; c public.taxguard_cases; id uuid;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  r := a.actor_role; c := a.c;
  IF p_question IS NULL OR length(btrim(p_question)) NOT BETWEEN 10 AND 2000 THEN RAISE EXCEPTION 'RESEARCH_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard.tax.research|' || p_tenant || '|' || p_case || '|' || p_actor, 0));
  SELECT x.memo_id INTO id FROM public.taxguard_tax_research_memos x WHERE x.tenant_id = p_tenant AND x.case_id = p_case AND x.prepared_by = p_actor
    AND x.status = 'DRAFT' AND x.question = btrim(p_question) ORDER BY x.created_at LIMIT 1;
  IF id IS NOT NULL THEN RETURN public.taxguard_tax_research_json(p_tenant, id); END IF;
  INSERT INTO public.taxguard_tax_research_memos(tenant_id, case_id, client_id, tax_year, question, prepared_by)
    VALUES (p_tenant, c.case_id, c.client_id, c.tax_year, btrim(p_question), p_actor) RETURNING memo_id INTO id;
  PERFORM public.taxguard_tax_audit(p_tenant, c.client_id, p_actor, r, 'TAX_RESEARCH_OPENED', jsonb_build_object('memoId', id, 'caseId', c.case_id));
  RETURN public.taxguard_tax_research_json(p_tenant, id);
END $$;

-- Current definition: 20261019100000. Added: the lock and the check for an identical draft of the same person.
CREATE OR REPLACE FUNCTION public.taxguard_tax_conclusion_propose(p_tenant text, p_actor text, p_case text, p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; id uuid := gen_random_uuid(); amt numeric; open_id uuid;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  IF p_actor IS DISTINCT FROM c.preparer_uid THEN RAISE EXCEPTION 'TAX_CONCLUSION_PREPARER_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF p_body IS NULL OR jsonb_typeof(p_body) <> 'object' OR (p_body ? 'amount' AND p_body->'amount' <> 'null'::jsonb
      AND (jsonb_typeof(p_body->'amount') <> 'string' OR (p_body->>'amount') !~ '^-?[0-9]{1,13}(\.[0-9]{1,2})?$')) THEN
    RAISE EXCEPTION 'TAX_CONCLUSION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  amt := NULLIF(p_body->>'amount', '')::numeric;
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard.tax.conclusion|' || p_tenant || '|' || p_case || '|' || p_actor, 0));
  IF jsonb_typeof(p_body->'links') = 'array' THEN
    SELECT x.conclusion_id INTO open_id FROM public.taxguard_tax_conclusions x WHERE x.tenant_id = p_tenant AND x.case_id = p_case AND x.prepared_by = p_actor
      AND x.status = 'DRAFT' AND x.version = 1 AND x.conclusion_type = p_body->>'type' AND x.statement = btrim(p_body->>'statement') AND x.amount IS NOT DISTINCT FROM amt
      AND (SELECT array_agg(k.link_type || '|' || k.ref ORDER BY k.link_type || '|' || k.ref) FROM public.taxguard_tax_conclusion_links k WHERE k.tenant_id = p_tenant AND k.conclusion_id = x.conclusion_id)
        = (SELECT array_agg((l->>'type') || '|' || (l->>'ref') ORDER BY (l->>'type') || '|' || (l->>'ref')) FROM jsonb_array_elements(p_body->'links') l)
      ORDER BY x.created_at LIMIT 1;
    IF open_id IS NOT NULL THEN RETURN public.taxguard_tax_conclusion_json(p_tenant, open_id); END IF;
  END IF;
  BEGIN
    INSERT INTO public.taxguard_tax_conclusions(tenant_id, conclusion_id, case_id, client_id, engagement_id, tax_year, lineage_id, version, conclusion_type, statement, amount, prepared_by)
      VALUES (p_tenant, id, c.case_id, c.client_id, c.engagement_id, c.tax_year, id, 1, p_body->>'type', btrim(COALESCE(p_body->>'statement', '')), amt, p_actor);
  EXCEPTION WHEN check_violation OR not_null_violation OR string_data_right_truncation THEN RAISE EXCEPTION 'TAX_CONCLUSION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END;
  PERFORM public.taxguard_tax_conclusion_link_all(c, id, p_body->'links');
  PERFORM public.taxguard_case_audit(p_tenant, c.client_id, c.case_id, p_actor, a.actor_role, 'TAX_CONCLUSION_PROPOSED',
    jsonb_build_object('conclusionId', id, 'version', 1, 'type', p_body->>'type', 'links', jsonb_array_length(p_body->'links')));
  RETURN public.taxguard_tax_conclusion_json(p_tenant, id);
END $$;
