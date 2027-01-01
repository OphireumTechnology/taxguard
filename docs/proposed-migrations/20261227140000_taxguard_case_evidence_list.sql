-- ============================================================================
-- TaxGuard MR50 (what a calculation of this case may rest on)
-- ============================================================================
-- Proposal only: requires owner review before staging. Read only; no row changes.
--   The preparer had to type an accepted value again and to know the internal number of its proof. This lists the
--   reviewed documents and the values that a person accepted. The same question that later judges a calculation decides
--   what is listed, so nothing is offered that would be refused. Nothing becomes a fact by being listed or chosen.
-- Access: as every read of a case (taxguard_case_actor): assigned staff and managers. Clients have none.
-- Rollback: docs/proposed-migrations/rollback/20261227140000_taxguard_case_evidence_list.rollback.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.taxguard_tax_case_evidence(p_tenant text, p_actor text, p_case text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('ref', q.ref, 'kind', q.r->>'kind', 'documentId', q.document_id, 'fileName', q.file_name,
      'category', q.category, 'fieldKey', q.r->>'fieldKey', 'value', q.r->>'decidedValue', 'decidedBy', q.r->>'decidedBy')) ORDER BY q.file_name, q.document_id, q.r->>'kind', q.r->>'fieldKey', q.ref), '[]'::jsonb)
    FROM (SELECT x.ref, x.document_id, x.file_name, x.category, public.taxguard_tax_evidence_resolve(a.c, x.ref, NULL) AS r
      FROM (SELECT 'document:' || d.document_id AS ref, d.document_id, d.file_name, d.category FROM public.taxguard_documents d
          WHERE d.tenant_id = p_tenant AND d.client_id = (a.c).client_id AND d.engagement_id = (a.c).engagement_id AND d.tax_year = (a.c).tax_year AND d.status = 'VERIFIED'
        UNION ALL
        SELECT 'extraction:' || e.id, d.document_id, d.file_name, d.category FROM public.taxguard_extracted_data e JOIN public.taxguard_documents d
            ON d.tenant_id = e.tenant_id AND d.client_id = e.client_id AND d.document_id = e.document_id AND d.version = e.document_version
          WHERE e.tenant_id = p_tenant AND e.client_id = (a.c).client_id AND e.decision IN ('ACCEPTED','CORRECTED')
            AND d.engagement_id = (a.c).engagement_id AND d.tax_year = (a.c).tax_year AND d.status = 'VERIFIED') x) q
    WHERE NOT (q.r ? 'unresolved'));
END $$;
REVOKE ALL ON FUNCTION public.taxguard_tax_case_evidence(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_tax_case_evidence(text, text, text) TO service_role;
