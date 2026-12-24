-- PROPOSAL (review only, not applied to any hosted database). Depends on 20261012330000 (tax engine foundation),
-- 20261019110000 (form mapping) and 20261019120000 (tax returns).
-- Two identical drafts sent at the same moment were both stored, because each function looked for a duplicate before
-- it waited for its turn. The three functions now wait first and look afterwards. Nothing else in them changes.

-- Current definition: 20261012330000. Changed: the duplicate check follows the lock.
CREATE OR REPLACE FUNCTION public.taxguard_tax_rule_set_draft(p_tenant text, p_actor text, p_definition jsonb, p_sha256 text, p_source_ids text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; s public.taxguard_tax_rule_sets; v integer; synth boolean;
BEGIN
  r := public.taxguard_tax_actor(p_tenant, p_actor, 'maintain');
  IF p_definition IS NULL OR jsonb_typeof(p_definition) <> 'object' OR p_sha256 IS NULL OR p_sha256 !~ '^[a-f0-9]{64}$' OR cardinality(COALESCE(p_source_ids, '{}')) = 0 THEN
    RAISE EXCEPTION 'TAX_RULE_SET_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  -- Serialize versioning per rule-set key.
  PERFORM pg_advisory_xact_lock(hashtext(concat_ws('|', p_tenant, p_definition->>'jurisdiction', p_definition->>'jurisdictionCode', p_definition->>'returnFamily', p_definition->>'taxYear')));
  PERFORM 1 FROM public.taxguard_tax_rule_sets WHERE tenant_id = p_tenant AND content_sha256 = p_sha256 AND status IN ('DRAFT','PENDING_REVIEW','APPROVED');
  IF FOUND THEN RAISE EXCEPTION 'TAX_RULE_SET_DUPLICATE' USING ERRCODE = 'P0001'; END IF;
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM public.taxguard_tax_rule_sets WHERE tenant_id = p_tenant AND jurisdiction = p_definition->>'jurisdiction'
    AND jurisdiction_code = p_definition->>'jurisdictionCode' AND return_family = p_definition->>'returnFamily' AND tax_year = (p_definition->>'taxYear')::integer;
  synth := EXISTS (SELECT 1 FROM public.taxguard_tax_sources WHERE tenant_id = p_tenant AND source_id = ANY (p_source_ids) AND synthetic);
  BEGIN
    INSERT INTO public.taxguard_tax_rule_sets(tenant_id, jurisdiction, jurisdiction_code, return_family, tax_year, version, definition, content_sha256, source_ids, synthetic, prepared_by)
    VALUES (p_tenant, p_definition->>'jurisdiction', p_definition->>'jurisdictionCode', p_definition->>'returnFamily', (p_definition->>'taxYear')::integer, v,
      p_definition, p_sha256, p_source_ids, synth, p_actor) RETURNING * INTO s;
  EXCEPTION WHEN check_violation OR not_null_violation OR invalid_text_representation OR string_data_right_truncation THEN
    RAISE EXCEPTION 'TAX_RULE_SET_INPUT_INVALID' USING ERRCODE = 'P0001';
  END;
  PERFORM public.taxguard_tax_audit(p_tenant, NULL, p_actor, r, 'TAX_RULE_SET_DRAFTED', jsonb_build_object('ruleSetId', s.rule_set_id, 'version', v, 'taxYear', s.tax_year, 'sha256', p_sha256));
  RETURN public.taxguard_tax_rule_set_json(s, false);
END $$;

-- Current definition: 20261019110000. Changed: the duplicate check follows the lock.
CREATE OR REPLACE FUNCTION public.taxguard_tax_form_rule_draft(p_tenant text, p_actor text, p_definition jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE role_ text; r public.taxguard_tax_form_rules; v integer; bad text; sha text;
BEGIN
  role_ := public.taxguard_tax_actor(p_tenant, p_actor, 'maintain');
  bad := public.taxguard_tax_form_rule_invalid(p_definition);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'TAX_FORM_RULE_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = bad; END IF;
  sha := encode(sha256(convert_to(p_definition::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtext(concat_ws('|', 'form-rule', p_tenant, p_definition->>'jurisdiction', p_definition->>'jurisdictionCode',
    p_definition->>'returnFamily', p_definition->>'taxYear', p_definition->>'formId', p_definition->>'formVersion')));
  IF EXISTS (SELECT 1 FROM public.taxguard_tax_form_rules WHERE tenant_id = p_tenant AND content_sha256 = sha AND status IN ('DRAFT','PENDING_REVIEW','APPROVED')) THEN
    RAISE EXCEPTION 'TAX_FORM_RULE_DUPLICATE' USING ERRCODE = 'P0001';
  END IF;
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM public.taxguard_tax_form_rules WHERE tenant_id = p_tenant AND jurisdiction = p_definition->>'jurisdiction'
    AND jurisdiction_code = p_definition->>'jurisdictionCode' AND return_family = p_definition->>'returnFamily' AND tax_year = (p_definition->>'taxYear')::integer
    AND form_id = p_definition->>'formId' AND form_version = p_definition->>'formVersion';
  INSERT INTO public.taxguard_tax_form_rules(tenant_id, jurisdiction, jurisdiction_code, effective_from, effective_to, return_family, tax_year, form_id,
      form_version, version, definition, content_sha256, source_id, prepared_by)
    VALUES (p_tenant, p_definition->>'jurisdiction', p_definition->>'jurisdictionCode', (p_definition->>'effectiveFrom')::date,
      (p_definition->>'effectiveTo')::date, p_definition->>'returnFamily', (p_definition->>'taxYear')::integer,
      p_definition->>'formId', p_definition->>'formVersion', v, p_definition, sha, p_definition->>'sourceId', p_actor) RETURNING * INTO r;
  PERFORM public.taxguard_tax_audit(p_tenant, NULL, p_actor, role_, 'TAX_FORM_RULE_DRAFTED',
    jsonb_build_object('ruleId', r.rule_id, 'formId', r.form_id, 'formVersion', r.form_version, 'version', v, 'sha256', sha));
  RETURN public.taxguard_tax_form_rule_json(r, false);
END $$;

-- Current definition: 20261019120000. Changed: the duplicate check follows the lock.
CREATE OR REPLACE FUNCTION public.taxguard_tax_return_template_draft(p_tenant text, p_actor text, p_definition jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE role_ text; r public.taxguard_tax_return_templates; v integer; bad text; sha text;
BEGIN
  role_ := public.taxguard_tax_actor(p_tenant, p_actor, 'maintain');
  bad := public.taxguard_tax_return_template_invalid(p_definition);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'TAX_RETURN_TEMPLATE_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = bad; END IF;
  sha := encode(sha256(convert_to(p_definition::text, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtext(concat_ws('|', 'return-template', p_tenant, p_definition->>'templateId', p_definition->>'jurisdiction',
    p_definition->>'jurisdictionCode', p_definition->>'returnFamily', p_definition->>'taxYear')));
  IF EXISTS (SELECT 1 FROM public.taxguard_tax_return_templates WHERE tenant_id = p_tenant AND content_sha256 = sha AND status IN ('DRAFT','PENDING_REVIEW','APPROVED')) THEN
    RAISE EXCEPTION 'TAX_RETURN_TEMPLATE_DUPLICATE' USING ERRCODE = 'P0001';
  END IF;
  SELECT COALESCE(max(version), 0) + 1 INTO v FROM public.taxguard_tax_return_templates WHERE tenant_id = p_tenant AND template_id = p_definition->>'templateId'
    AND jurisdiction = p_definition->>'jurisdiction' AND jurisdiction_code = p_definition->>'jurisdictionCode'
    AND return_family = p_definition->>'returnFamily' AND tax_year = (p_definition->>'taxYear')::integer;
  INSERT INTO public.taxguard_tax_return_templates(tenant_id, template_id, jurisdiction, jurisdiction_code, effective_from, effective_to, return_family,
      tax_year, version, definition, content_sha256, source_id, prepared_by)
    VALUES (p_tenant, p_definition->>'templateId', p_definition->>'jurisdiction', p_definition->>'jurisdictionCode', (p_definition->>'effectiveFrom')::date,
      (p_definition->>'effectiveTo')::date, p_definition->>'returnFamily', (p_definition->>'taxYear')::integer, v, p_definition, sha,
      p_definition->>'sourceId', p_actor) RETURNING * INTO r;
  PERFORM public.taxguard_tax_audit(p_tenant, NULL, p_actor, role_, 'TAX_RETURN_TEMPLATE_DRAFTED',
    jsonb_build_object('templateRuleId', r.template_rule_id, 'templateId', r.template_id, 'version', v, 'sha256', sha));
  RETURN public.taxguard_tax_return_template_json(r, false);
END $$;

