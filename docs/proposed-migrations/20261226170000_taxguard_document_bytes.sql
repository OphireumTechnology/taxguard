-- ============================================================================
-- TaxGuard MR49 (phase 6: verification of the bytes of a document)
-- The stored file is compared with the checksum of its upload before a download
-- ============================================================================
-- Proposal only: requires owner review before staging. No table or row changes.
--   The checksum is recorded when a file is uploaded, but until now nobody compared the stored file with it again.
--   The server reads the file, computes its checksum and asks this function. The database decides and, when the file is
--   not the one that was uploaded, writes DOCUMENT_INTEGRITY_FAILED to taxguard_audit_log. It answers instead of raising,
--   because an error would take the audit entry back. Whether the person may download at all is decided before, by
--   taxguard_doc_authorize_download; this function repeats its engagement check and gives no path, name or checksum.
-- Rollback: docs/proposed-migrations/rollback/20261226170000_taxguard_document_bytes.rollback.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.taxguard_doc_confirm_bytes(p_tenant text, p_client text, p_actor text, p_document_id text, p_version integer, p_observed text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; d public.taxguard_documents;
BEGIN
  r := public.taxguard_doc_actor(p_tenant, p_client, p_actor);
  IF (p_observed ~ '^[0-9a-f]{64}$') IS NOT TRUE THEN RAISE EXCEPTION 'DOCUMENT_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.taxguard_documents WHERE tenant_id = p_tenant AND client_id = p_client AND document_id = p_document_id AND version = p_version;
  IF NOT FOUND OR (r <> 'client' AND NOT public.taxguard_staff_scope(p_tenant, p_client, p_actor, r, d.engagement_id, d.tax_year)) THEN RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  -- A document without a recorded checksum cannot be confirmed: it counts as different.
  IF d.hash IS NOT DISTINCT FROM p_observed THEN RETURN jsonb_build_object('matches', true); END IF;
  PERFORM public.taxguard_doc_audit(p_tenant, p_client, p_actor, r, 'DOCUMENT_INTEGRITY_FAILED', jsonb_build_object('documentId', p_document_id, 'version', p_version));
  RETURN jsonb_build_object('matches', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_doc_confirm_bytes(text, text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_doc_confirm_bytes(text, text, text, text, integer, text) TO service_role;
