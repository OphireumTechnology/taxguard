-- ============================================================================
-- TaxGuard MR50 (a document without a usable checksum is no evidence for a tax figure)
-- ============================================================================
-- Proposal only: requires owner review before staging. No row changes.
--   The download, the agents and the collected documents already refuse a document whose recorded checksum is missing or
--   damaged. A calculation, a conclusion and the approval of either did not look at it. Otherwise identical to the
--   function of 20261019100000.
-- Rollback: docs/proposed-migrations/rollback/20261227130000_taxguard_evidence_checksum.rollback.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.taxguard_tax_evidence_resolve(p_case public.taxguard_cases, p_ref text, p_value text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE c public.taxguard_cases := p_case; e public.taxguard_extracted_data; d public.taxguard_documents; decided text; current_version integer;
BEGIN
  IF p_ref ~ '^extraction:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT * INTO e FROM public.taxguard_extracted_data WHERE tenant_id = c.tenant_id AND client_id = c.client_id AND id = substr(p_ref, 12)::uuid;
    IF NOT FOUND THEN RETURN jsonb_build_object('unresolved', 'NOT_FOUND'); END IF;
    SELECT * INTO d FROM public.taxguard_documents WHERE tenant_id = c.tenant_id AND client_id = c.client_id AND document_id = e.document_id AND version = e.document_version;
    IF NOT FOUND OR d.engagement_id IS DISTINCT FROM c.engagement_id OR d.tax_year IS DISTINCT FROM c.tax_year THEN RETURN jsonb_build_object('unresolved', 'OUT_OF_SCOPE'); END IF;
    IF e.decision IS NULL THEN RETURN jsonb_build_object('unresolved', 'NOT_DECIDED'); END IF;
    IF e.decision = 'REJECTED' THEN RETURN jsonb_build_object('unresolved', 'VALUE_REJECTED'); END IF;
  ELSIF p_ref ~ '^document:[A-Za-z0-9_-]{1,119}$' THEN
    SELECT * INTO d FROM public.taxguard_documents WHERE tenant_id = c.tenant_id AND client_id = c.client_id AND document_id = substr(p_ref, 10)
      ORDER BY version DESC LIMIT 1;
    IF NOT FOUND THEN RETURN jsonb_build_object('unresolved', 'NOT_FOUND'); END IF;
    IF d.engagement_id IS DISTINCT FROM c.engagement_id OR d.tax_year IS DISTINCT FROM c.tax_year THEN RETURN jsonb_build_object('unresolved', 'OUT_OF_SCOPE'); END IF;
  ELSE
    RETURN jsonb_build_object('unresolved', 'UNRECOGNISED_REFERENCE');
  END IF;
  SELECT max(version) INTO current_version FROM public.taxguard_documents WHERE tenant_id = d.tenant_id AND client_id = d.client_id AND document_id = d.document_id;
  IF d.version <> current_version THEN RETURN jsonb_build_object('unresolved', 'DOCUMENT_SUPERSEDED'); END IF;
  IF d.status <> 'VERIFIED' OR d.quarantine_status <> 'CLEAN' THEN RETURN jsonb_build_object('unresolved', 'DOCUMENT_NOT_REVIEWED'); END IF;
  -- Without the checksum of its upload nobody can say that this is still the reviewed file.
  IF COALESCE(d.hash, '') !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('unresolved', 'DOCUMENT_CHECKSUM_MISSING'); END IF;
  IF e.id IS NULL THEN
    RETURN jsonb_build_object('kind', 'DOCUMENT', 'documentId', d.document_id, 'documentVersion', d.version, 'documentSha256', d.hash);
  END IF;
  decided := e.verified_value #>> '{}';
  IF p_value IS NOT NULL AND (decided IS NULL OR decided !~ '^-?[0-9]{1,15}(\.[0-9]{1,10})?$' OR p_value !~ '^-?[0-9]{1,15}(\.[0-9]{1,10})?$'
      OR decided::numeric <> p_value::numeric) THEN
    RETURN jsonb_build_object('unresolved', 'VALUE_MISMATCH');
  END IF;
  RETURN jsonb_build_object('kind', 'EXTRACTION', 'fieldId', e.id, 'fieldKey', e.field_key, 'decision', e.decision, 'decidedValue', decided,
    'decidedBy', e.verified_by, 'documentId', d.document_id, 'documentVersion', d.version, 'documentSha256', d.hash);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_tax_evidence_resolve(public.taxguard_cases, text, text) FROM PUBLIC, anon, authenticated, service_role;
