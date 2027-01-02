-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Two changes to unfinished work left no audit entry: the tax category given to an account, and a bank transaction ticked
-- or unticked on a statement. Each change now writes one entry in the same
-- transaction; a repeated request that changes nothing writes none. Checks, results and rights of the functions stay as they are.
CREATE OR REPLACE FUNCTION public.taxguard_b2t_set_mapping(p_tenant text, p_client text, p_actor text, p_set uuid, p_account text, p_category text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; s public.taxguard_b2t_mapping_sets; previous text;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  SELECT * INTO s FROM public.taxguard_b2t_mapping_sets WHERE tenant_id = p_tenant AND client_id = p_client AND set_id = p_set FOR UPDATE;
  IF NOT FOUND OR NOT public.taxguard_ledger_year_scope(p_tenant, p_client, p_actor, r, s.tax_year) THEN RAISE EXCEPTION 'MAPPING_SET_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF s.status <> 'DRAFT' THEN RAISE EXCEPTION 'MAPPING_SET_NOT_EDITABLE' USING ERRCODE = 'P0001'; END IF;
  SELECT category_code INTO previous FROM public.taxguard_b2t_mappings WHERE tenant_id = p_tenant AND client_id = p_client AND set_id = p_set AND account_id = p_account;
  IF p_category IS NULL THEN
    DELETE FROM public.taxguard_b2t_mappings WHERE tenant_id = p_tenant AND client_id = p_client AND set_id = p_set AND account_id = p_account;
  ELSE
    PERFORM 1 FROM public.taxguard_b2t_categories WHERE tenant_id = p_tenant AND return_family = s.return_family AND category_code = p_category AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'CATEGORY_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
    PERFORM 1 FROM public.taxguard_ledger_accounts WHERE tenant_id = p_tenant AND client_id = p_client AND account_id = p_account;
    IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO public.taxguard_b2t_mappings(tenant_id, client_id, set_id, account_id, return_family, category_code) VALUES (p_tenant, p_client, p_set, p_account, s.return_family, p_category)
      ON CONFLICT (tenant_id, client_id, set_id, account_id) DO UPDATE SET category_code = EXCLUDED.category_code;
  END IF;
  IF previous IS DISTINCT FROM p_category THEN
    PERFORM public.taxguard_b2t_audit(p_tenant, p_client, p_actor, r, 'B2T_MAPPING_CHANGED', jsonb_build_object('setId', p_set, 'accountId', p_account, 'from', previous, 'to', p_category));
  END IF;
  RETURN public.taxguard_b2t_set_json(s);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_set_cleared(p_tenant text, p_client text, p_actor text, p_recon uuid, p_txn uuid, p_cleared boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; rec record; changed integer := 0;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  SELECT * INTO rec FROM public.taxguard_ledger_reconciliations WHERE tenant_id = p_tenant AND client_id = p_client AND reconciliation_id = p_recon FOR UPDATE;
  IF NOT FOUND OR NOT public.taxguard_ledger_year_scope(p_tenant, p_client, p_actor, r, rec.tax_year) THEN RAISE EXCEPTION 'RECONCILIATION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF rec.status = 'CLOSED' THEN RAISE EXCEPTION 'RECONCILIATION_ALREADY_CLOSED' USING ERRCODE = 'P0001'; END IF;
  PERFORM 1 FROM public.taxguard_ledger_bank_transactions WHERE tenant_id = p_tenant AND client_id = p_client AND transaction_id = p_txn AND account_id = rec.account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSACTION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF p_cleared THEN
    BEGIN
      INSERT INTO public.taxguard_ledger_reconciliation_items(tenant_id, client_id, reconciliation_id, transaction_id, cleared_by)
        VALUES (p_tenant, p_client, p_recon, p_txn, p_actor) ON CONFLICT (tenant_id, client_id, reconciliation_id, transaction_id) DO NOTHING;
      GET DIAGNOSTICS changed = ROW_COUNT;
    EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'TRANSACTION_ALREADY_RECONCILED' USING ERRCODE = 'P0001';
    END;
  ELSE
    DELETE FROM public.taxguard_ledger_reconciliation_items WHERE tenant_id = p_tenant AND client_id = p_client AND reconciliation_id = p_recon AND transaction_id = p_txn;
    GET DIAGNOSTICS changed = ROW_COUNT;
  END IF;
  IF changed > 0 THEN
    PERFORM public.taxguard_ledger_audit(p_tenant, p_client, p_actor, r, CASE WHEN p_cleared THEN 'LEDGER_TRANSACTION_CLEARED' ELSE 'LEDGER_TRANSACTION_UNCLEARED' END,
      jsonb_build_object('reconciliationId', p_recon, 'transactionId', p_txn));
  END IF;
  RETURN public.taxguard_ledger_reconciliation_json(p_tenant, p_client, p_recon);
END $$;
