-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261018070000 (ledger year scope) and 20261018150000 (tax research).
-- A citation or a book-to-tax workpaper that was sent again, because its answer was lost, was stored twice. An identical
-- request now gives the one that exists. Two people's citations at the same moment also no longer want the same number.
-- Nothing else changes; the rights of the functions stay as they are.

-- Current definition: 20261018150000. Added: the lock and the check for an identical one.
CREATE OR REPLACE FUNCTION public.taxguard_tax_research_cite(p_tenant text, p_actor text, p_memo uuid, p_citation jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE s record; level text; src text; ref text; note_text text; n integer; src_row public.taxguard_tax_sources;
BEGIN
  SELECT * INTO s FROM public.taxguard_tax_research_scope(p_tenant, p_actor, p_memo);
  IF (s.m).status <> 'DRAFT' OR p_actor IS DISTINCT FROM (s.m).prepared_by THEN RAISE EXCEPTION 'RESEARCH_MEMO_NOT_EDITABLE' USING ERRCODE = 'P0001'; END IF;
  level := p_citation->>'authorityLevel'; src := NULLIF(btrim(p_citation->>'sourceId'), ''); ref := NULLIF(btrim(p_citation->>'reference'), ''); note_text := btrim(COALESCE(p_citation->>'note', ''));
  IF level NOT IN ('AUTHORITATIVE','SECONDARY','INTERNAL_GUIDANCE','AI_INFERENCE') OR length(note_text) NOT BETWEEN 5 AND 2000 THEN RAISE EXCEPTION 'RESEARCH_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  -- Nothing supplied is silently dropped: AI inference cites nothing, only authoritative support names a registered source,
  -- and secondary or internal support names a reference.
  IF (level = 'AI_INFERENCE' AND (src IS NOT NULL OR ref IS NOT NULL)) OR (level <> 'AUTHORITATIVE' AND src IS NOT NULL)
     OR (level IN ('SECONDARY','INTERNAL_GUIDANCE') AND ref IS NULL) OR (level = 'AUTHORITATIVE' AND src IS NULL) THEN
    RAISE EXCEPTION 'RESEARCH_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  IF level = 'AUTHORITATIVE' THEN
    SELECT * INTO src_row FROM public.taxguard_tax_sources WHERE tenant_id = p_tenant AND source_id = src;
    -- Authoritative support must be a VERIFIED source that covers the case year. Synthetic test sources are not excluded
    -- here (only synthetic sources exist in development); whether they may support research is a point for SQL review.
    IF NOT FOUND OR src_row.status <> 'VERIFIED' OR NOT ((s.m).tax_year = ANY (src_row.tax_years)) THEN
      RAISE EXCEPTION 'RESEARCH_SOURCE_NOT_VERIFIED' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  -- One citation of a memo at a time: an identical one is stored once, and two different ones never want the same number.
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|', 'taxguard.research.cite', p_tenant, p_memo), 0));
  PERFORM 1 FROM public.taxguard_tax_research_citations x WHERE x.tenant_id = p_tenant AND x.memo_id = p_memo AND x.authority_level = level AND x.source_id IS NOT DISTINCT FROM src
    AND x.reference IS NOT DISTINCT FROM (CASE WHEN level IN ('SECONDARY','INTERNAL_GUIDANCE') THEN ref END) AND x.note = note_text AND x.added_by = p_actor;
  IF FOUND THEN RETURN public.taxguard_tax_research_json(p_tenant, p_memo); END IF;
  SELECT COALESCE(max(citation_no), 0) + 1 INTO n FROM public.taxguard_tax_research_citations WHERE tenant_id = p_tenant AND memo_id = p_memo;
  INSERT INTO public.taxguard_tax_research_citations(tenant_id, memo_id, citation_no, authority_level, source_id, reference, note, added_by)
    VALUES (p_tenant, p_memo, n, level, CASE WHEN level = 'AUTHORITATIVE' THEN src END, CASE WHEN level IN ('SECONDARY','INTERNAL_GUIDANCE') THEN ref END, note_text, p_actor);
  RETURN public.taxguard_tax_research_json(p_tenant, p_memo);
END $$;

-- Current definition: 20261018070000. Added: the lock and the check for an identical open one.
CREATE OR REPLACE FUNCTION public.taxguard_b2t_generate_workpaper(p_tenant text, p_client text, p_actor text, p_year integer, p_family text, p_case text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; s public.taxguard_b2t_mapping_sets; snap jsonb; total bigint; mapped bigint; unmapped_amt bigint; unmapped_n integer; id uuid; recon boolean; sha text;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  PERFORM public.taxguard_ledger_year_guard(p_tenant, p_client, p_actor, r, p_year);
  PERFORM public.taxguard_b2t_family(p_family);
  SELECT * INTO s FROM public.taxguard_b2t_mapping_sets WHERE tenant_id = p_tenant AND client_id = p_client AND tax_year = p_year AND return_family = p_family AND status = 'APPROVED';
  IF NOT FOUND THEN RAISE EXCEPTION 'APPROVED_MAPPING_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF p_case IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.taxguard_cases WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case AND tax_year = p_year) THEN
    RAISE EXCEPTION 'CASE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  WITH activity AS (
    SELECT l.account_id, sum(l.debit_cents - l.credit_cents) AS net FROM public.taxguard_ledger_lines l
      JOIN public.taxguard_ledger_entries e ON e.tenant_id = l.tenant_id AND e.client_id = l.client_id AND e.entry_id = l.entry_id
      WHERE l.tenant_id = p_tenant AND l.client_id = p_client AND e.status = 'POSTED' AND e.posting_date BETWEEN make_date(p_year, 1, 1) AND make_date(p_year, 12, 31)
      GROUP BY l.account_id),
  mapped_rows AS (SELECT m.category_code, a.account_id, a.net FROM activity a JOIN public.taxguard_b2t_mappings m ON m.tenant_id = p_tenant AND m.client_id = p_client AND m.set_id = s.set_id AND m.account_id = a.account_id),
  adj AS (SELECT category_code, sum(amount_cents) AS amt FROM public.taxguard_b2t_adjustments WHERE tenant_id = p_tenant AND client_id = p_client AND tax_year = p_year
      AND return_family = p_family AND status = 'APPROVED' GROUP BY category_code),
  cats AS (SELECT c.category_code, c.label, c.reference_text, COALESCE((SELECT sum(net) FROM mapped_rows mr WHERE mr.category_code = c.category_code), 0) AS book,
      COALESCE((SELECT amt FROM adj WHERE adj.category_code = c.category_code), 0) AS adjustments
    FROM public.taxguard_b2t_categories c WHERE c.tenant_id = p_tenant AND c.return_family = p_family)
  SELECT jsonb_build_object('categories', COALESCE((SELECT jsonb_agg(jsonb_build_object('categoryCode', category_code, 'label', label, 'referenceText', reference_text,
        'bookCents', book, 'adjustmentCents', adjustments, 'taxBasisCents', book + adjustments) ORDER BY category_code) FROM cats WHERE book <> 0 OR adjustments <> 0), '[]'::jsonb),
      'unmapped', COALESCE((SELECT jsonb_agg(jsonb_build_object('accountId', a.account_id, 'accountNumber', la.account_number, 'accountName', la.account_name, 'netCents', a.net) ORDER BY la.account_number)
        FROM activity a JOIN public.taxguard_ledger_accounts la ON la.tenant_id = p_tenant AND la.client_id = p_client AND la.account_id = a.account_id
        WHERE a.net <> 0 AND NOT EXISTS (SELECT 1 FROM mapped_rows mr WHERE mr.account_id = a.account_id)), '[]'::jsonb)),
    COALESCE((SELECT sum(net) FROM activity), 0), COALESCE((SELECT sum(net) FROM mapped_rows), 0)
    INTO snap, total, mapped;
  SELECT COALESCE(sum((u->>'netCents')::bigint), 0), count(*) INTO unmapped_amt, unmapped_n FROM jsonb_array_elements(snap->'unmapped') u;
  recon := mapped + unmapped_amt = total;
  snap := snap || jsonb_build_object('taxYear', p_year, 'returnFamily', p_family, 'mappingSetId', s.set_id, 'mappingVersion', s.version,
    'reconciliation', jsonb_build_object('ledgerActivityCents', total, 'mappedCents', mapped, 'unmappedCents', unmapped_amt, 'differenceCents', total - mapped - unmapped_amt),
    'notice', 'Workpaper groupings and adjustments for professional review. TaxGuard computes no tax and asserts no form line or rule.');
  sha := encode(sha256(convert_to(snap::text, 'UTF8')), 'hex');
  -- An open workpaper of this person with exactly these figures is the answer to a request that was sent again.
  PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|', 'taxguard.b2t.workpaper', p_tenant, p_client, p_year, p_family), 0));
  SELECT x.workpaper_id INTO id FROM public.taxguard_b2t_workpapers x WHERE x.tenant_id = p_tenant AND x.client_id = p_client AND x.tax_year = p_year AND x.return_family = p_family
    AND x.set_id = s.set_id AND x.case_id IS NOT DISTINCT FROM p_case AND x.snapshot_sha256 = sha AND x.generated_by = p_actor AND x.status = 'DRAFT' ORDER BY x.created_at LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('workpaperId', id, 'reconciled', recon, 'unmappedAccounts', unmapped_n, 'snapshot', snap); END IF;
  INSERT INTO public.taxguard_b2t_workpapers(tenant_id, client_id, tax_year, return_family, set_id, case_id, snapshot, snapshot_sha256, reconciled, unmapped_accounts, generated_by)
    VALUES (p_tenant, p_client, p_year, p_family, s.set_id, p_case, snap, sha, recon, unmapped_n, p_actor) RETURNING workpaper_id INTO id;
  PERFORM public.taxguard_b2t_audit(p_tenant, p_client, p_actor, r, 'B2T_WORKPAPER_GENERATED', jsonb_build_object('workpaperId', id, 'taxYear', p_year, 'caseId', p_case));
  RETURN jsonb_build_object('workpaperId', id, 'reconciled', recon, 'unmappedAccounts', unmapped_n, 'snapshot', snap);
END $$;
