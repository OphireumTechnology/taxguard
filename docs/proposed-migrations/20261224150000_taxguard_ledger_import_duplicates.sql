-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Two identical bank imports sent at the same moment were both stored as NOT_DUPLICATE, because neither saw the rows of
-- the other. Imports of one account now run one after another, so the second is marked POSSIBLE_DUPLICATE, or skipped
-- when its rows carry the bank's own number. Nothing else changes; the rights of the function stay as they are.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_ingest_transactions(p_tenant text, p_client text, p_actor text, p_account text, p_provider text, p_batch text, p_rows jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; row_data jsonb; fp text; dup uuid; inserted integer := 0; skipped integer := 0; flagged integer := 0; amount bigint;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 1000 OR p_batch IS NULL OR p_batch !~ '^[A-Za-z0-9_.:-]{1,128}$' THEN
    RAISE EXCEPTION 'LEDGER_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.taxguard_ledger_accounts WHERE tenant_id = p_tenant AND client_id = p_client AND account_id = p_account AND is_active
    AND account_type IN ('ASSET','LIABILITY') FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BANK_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  -- One import per account at a time: an identical import must see the rows of the one before it.
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard.ledger.ingest|' || p_tenant || '|' || p_client || '|' || p_account, 0));
  BEGIN
    FOR row_data IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
      IF jsonb_typeof(row_data->'amountCents') <> 'number' OR (row_data->>'amountCents')::numeric <> trunc((row_data->>'amountCents')::numeric) THEN
        RAISE EXCEPTION 'INVALID_AMOUNT' USING ERRCODE = 'P0001';
      END IF;
      amount := (row_data->>'amountCents')::bigint;
      fp := encode(sha256(convert_to(p_account || '|' || (row_data->>'transactionDate') || '|' || amount || '|' || lower(btrim(row_data->>'description')), 'UTF8')), 'hex');
      IF NULLIF(row_data->>'externalId','') IS NOT NULL AND EXISTS (SELECT 1 FROM public.taxguard_ledger_bank_transactions WHERE tenant_id = p_tenant
          AND client_id = p_client AND account_id = p_account AND external_id = row_data->>'externalId') THEN
        skipped := skipped + 1; CONTINUE;
      END IF;
      SELECT transaction_id INTO dup FROM public.taxguard_ledger_bank_transactions WHERE tenant_id = p_tenant AND client_id = p_client AND account_id = p_account AND fingerprint = fp LIMIT 1;
      INSERT INTO public.taxguard_ledger_bank_transactions(tenant_id, client_id, account_id, external_id, fingerprint, provider, import_batch_id, transaction_date,
          posting_date, description, amount_cents, duplicate_status, duplicate_of, created_by)
        VALUES (p_tenant, p_client, p_account, NULLIF(row_data->>'externalId',''), fp, p_provider, p_batch, (row_data->>'transactionDate')::date,
          COALESCE(NULLIF(row_data->>'postingDate','')::date, (row_data->>'transactionDate')::date), left(btrim(row_data->>'description'), 500), amount,
          CASE WHEN dup IS NULL THEN 'NOT_DUPLICATE' ELSE 'POSSIBLE_DUPLICATE' END, dup, p_actor);
      inserted := inserted + 1;
      IF dup IS NOT NULL THEN flagged := flagged + 1; END IF;
    END LOOP;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN
    RAISE EXCEPTION 'LEDGER_INPUT_INVALID' USING ERRCODE = 'P0001';
  WHEN unique_violation THEN RAISE EXCEPTION 'LEDGER_CONCURRENT_UPDATE' USING ERRCODE = 'P0001';
  END;
  PERFORM public.taxguard_ledger_audit(p_tenant, p_client, p_actor, r, 'LEDGER_BANK_TRANSACTIONS_INGESTED',
    jsonb_build_object('accountId', p_account, 'batchId', p_batch, 'inserted', inserted, 'skipped', skipped, 'possibleDuplicates', flagged));
  RETURN jsonb_build_object('inserted', inserted, 'skippedExisting', skipped, 'possibleDuplicates', flagged);
END $$;
