-- Review-only rollback. Do not erase evidence, provider commissions, decisions, or filing history.
DO $rollback_guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.taxguard_external_provider_commissions) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = 'taxguard_external_provider_commissions';
  END IF;
  IF EXISTS (SELECT 1 FROM public.taxguard_return_external_signature_evidence) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = 'taxguard_return_external_signature_evidence';
  END IF;
  IF EXISTS (SELECT 1 FROM public.taxguard_return_external_signature_reviews) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = 'taxguard_return_external_signature_reviews';
  END IF;
  IF EXISTS (SELECT 1 FROM public.taxguard_return_filing_preparations) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT' USING DETAIL = 'taxguard_return_filing_preparations';
  END IF;
END $rollback_guard$;
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM public.taxguard_external_provider_commissions)
    OR EXISTS(SELECT 1 FROM public.taxguard_return_external_signature_evidence)
    OR EXISTS(SELECT 1 FROM public.taxguard_return_external_signature_reviews)
    OR EXISTS(SELECT 1 FROM public.taxguard_return_filing_preparations)
    OR EXISTS(SELECT 1 FROM public.taxguard_tax_approval_policies WHERE function_code='RETURN_EXTERNAL_EVIDENCE')
  THEN RAISE EXCEPTION 'TAX_EXTERNAL_ROLLBACK_HISTORY_PRESENT' USING ERRCODE='P0001'; END IF;
END $$;
DROP FUNCTION public.taxguard_external_return_status(text,text,uuid);
DROP FUNCTION public.taxguard_external_filing_prepare(text,text,text,uuid,jsonb);
DROP FUNCTION public.taxguard_external_signature_review(text,text,text,uuid,jsonb);
DROP FUNCTION public.taxguard_external_signature_record(text,text,text,uuid,jsonb);
DROP FUNCTION public.taxguard_external_attested_ids(text,uuid,text,integer);
DROP FUNCTION public.taxguard_external_actor(text,text,text,uuid);
DROP FUNCTION public.taxguard_external_current_package(text,uuid);
DROP FUNCTION public.taxguard_external_commission(text,text);
DROP TABLE public.taxguard_return_filing_preparations;
DROP TABLE public.taxguard_return_external_signature_reviews;
DROP TABLE public.taxguard_return_external_signature_evidence;
DROP TABLE public.taxguard_external_provider_commissions;
DROP FUNCTION public.taxguard_external_evidence_immutable();
ALTER TABLE public.taxguard_tax_approval_policies DROP CONSTRAINT taxguard_tax_approval_policies_external_evidence;
ALTER TABLE public.taxguard_tax_approval_policies DROP CONSTRAINT taxguard_tax_approval_policies_function_code_v4;
ALTER TABLE public.taxguard_tax_approval_policies ADD CONSTRAINT taxguard_tax_approval_policies_function_code_v3
 CHECK (function_code IN ('RETURN_TEMPLATE_APPROVAL','FORM_RULE_APPROVAL','RETURN_DRAFT_REVIEW','RETURN_QC_REVIEW','RETURN_FINAL_AUTHORIZATION','RETURN_SIGNATURE_RELEASE'));
