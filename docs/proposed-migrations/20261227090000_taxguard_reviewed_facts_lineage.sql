-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012270000 (document vault), 20261018060000 (engagement-scoped access), and 20261012250000 (practice).
-- Adds durable R12 reviewed-fact promotion with exact document-version and checksum lineage (AG-D025).
-- Every fact links to its exact (tenant_id, client_id, document_id, document_version) and source extraction id.
-- No historical fact resolves its source by selecting the latest document version.

CREATE TABLE IF NOT EXISTS public.taxguard_reviewed_fact_lineage (
  tenant_id VARCHAR(128) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  record_id TEXT NOT NULL,
  engagement_id VARCHAR(128),
  tax_year INTEGER NOT NULL,
  category VARCHAR(50) NOT NULL,
  subcategory VARCHAR(80) NOT NULL,
  description VARCHAR(240) NOT NULL,
  source_document_id VARCHAR(128) NOT NULL,
  source_document_name VARCHAR(255) NOT NULL,
  source_document_version INTEGER NOT NULL CHECK (source_document_version > 0),
  source_document_sha256 VARCHAR(128),
  source_extraction_id UUID NOT NULL,
  supersedes_record_id TEXT,
  normalized_value NUMERIC(14,2) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'RECORDED' CHECK (status IN ('RECORDED','DISPUTED','SUPERSEDED')),
  invalidation_reason VARCHAR(120),
  invalidated_at TIMESTAMPTZ,
  invalidated_by VARCHAR(128),
  certified_by VARCHAR(128) NOT NULL,
  certified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  row_version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (tenant_id, client_id, record_id),
  CONSTRAINT uq_taxguard_reviewed_fact_extraction UNIQUE (tenant_id, source_extraction_id),
  FOREIGN KEY (tenant_id, client_id, source_document_id, source_document_version)
    REFERENCES public.taxguard_documents(tenant_id, client_id, document_id, version) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_taxguard_reviewed_fact_lineage_scope
  ON public.taxguard_reviewed_fact_lineage(tenant_id, client_id, tax_year, status, certified_at DESC);
CREATE INDEX IF NOT EXISTS idx_taxguard_reviewed_fact_lineage_doc
  ON public.taxguard_reviewed_fact_lineage(tenant_id, client_id, source_document_id, source_document_version);

ALTER TABLE public.taxguard_reviewed_fact_lineage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_reviewed_fact_lineage FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_doc_record_fact(
  p_tenant text,
  p_client text,
  p_actor text,
  p_field uuid,
  p_category text,
  p_subcategory text,
  p_description text,
  p_supersedes text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_role text;
  v_ext record;
  v_doc record;
  v_val text;
  v_amount numeric(14,2);
  v_record_id text;
  v_prior record;
  v_cat text := btrim(COALESCE(p_category, ''));
  v_sub text := btrim(COALESCE(p_subcategory, ''));
  v_desc text := btrim(COALESCE(p_description, ''));
BEGIN
  v_role := public.taxguard_doc_actor(p_tenant, p_client, p_actor);
  IF v_role = 'client' OR public.taxguard_practice_is_manager(v_role) THEN
    RAISE EXCEPTION 'FACT_PROMOTION_FORBIDDEN' USING ERRCODE = 'P0001';
  END IF;
  IF length(v_cat) < 1 OR length(v_cat) > 50 OR length(v_sub) < 1 OR length(v_sub) > 80 OR length(v_desc) < 1 OR length(v_desc) > 240 THEN
    RAISE EXCEPTION 'DOCUMENT_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;

  -- Non-locking lookup to establish canonical lock order: document -> extraction -> fact.
  SELECT document_id, document_version INTO v_ext
    FROM public.taxguard_extracted_data
    WHERE id = p_field AND tenant_id = p_tenant AND client_id = p_client;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'EXTRACTION_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;

  SELECT document_id, version, engagement_id, tax_year, file_name, hash, status, quarantine_status
    INTO v_doc
    FROM public.taxguard_documents
    WHERE tenant_id = p_tenant AND client_id = p_client
      AND document_id = v_ext.document_id AND version = v_ext.document_version
    FOR UPDATE;
  IF NOT FOUND OR NOT public.taxguard_staff_scope(p_tenant, p_client, p_actor, v_role, v_doc.engagement_id, v_doc.tax_year) THEN
    RAISE EXCEPTION 'DOCUMENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF v_doc.status <> 'VERIFIED' OR v_doc.quarantine_status <> 'CLEAN' OR length(btrim(COALESCE(v_doc.hash, ''))) < 16 THEN
    RAISE EXCEPTION 'SOURCE_DOCUMENT_NOT_ACCEPTED' USING ERRCODE = 'P0001';
  END IF;

  SELECT id, document_id, document_version, decision, verified_value
    INTO v_ext
    FROM public.taxguard_extracted_data
    WHERE id = p_field AND tenant_id = p_tenant AND client_id = p_client
    FOR UPDATE;
  IF NOT FOUND OR v_ext.document_id <> v_doc.document_id OR v_ext.document_version <> v_doc.version THEN
    RAISE EXCEPTION 'EXTRACTION_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF v_ext.decision IS NULL OR v_ext.decision NOT IN ('ACCEPTED', 'CORRECTED') THEN
    RAISE EXCEPTION 'EXTRACTION_NOT_VERIFIED' USING ERRCODE = 'P0001';
  END IF;

  v_val := btrim(COALESCE(v_ext.verified_value #>> '{}', ''));
  IF v_val !~ '^-?[0-9]+(\.[0-9]{1,2})?$' THEN
    RAISE EXCEPTION 'EXTRACTION_NOT_AN_AMOUNT' USING ERRCODE = 'P0001';
  END IF;
  v_amount := v_val::numeric(14,2);
  IF abs(v_amount) >= 1000000000000 THEN
    RAISE EXCEPTION 'EXTRACTION_NOT_AN_AMOUNT' USING ERRCODE = 'P0001';
  END IF;

  v_record_id := 'fact_ext_' || substr(encode(sha256(convert_to(p_tenant || ':' || p_field::text, 'UTF8')), 'hex'), 1, 32);
  IF EXISTS (SELECT 1 FROM public.taxguard_reviewed_fact_lineage WHERE tenant_id = p_tenant AND (source_extraction_id = p_field OR record_id = v_record_id)) THEN
    RAISE EXCEPTION 'EXTRACTION_ALREADY_RECORDED' USING ERRCODE = 'P0001';
  END IF;

  IF p_supersedes IS NOT NULL AND length(btrim(p_supersedes)) > 0 THEN
    SELECT record_id, status, engagement_id, category INTO v_prior
      FROM public.taxguard_reviewed_fact_lineage
      WHERE tenant_id = p_tenant AND client_id = p_client AND tax_year = v_doc.tax_year AND record_id = btrim(p_supersedes)
      FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'SUPERSEDED_FACT_NOT_FOUND' USING ERRCODE = 'P0001';
    END IF;
    IF v_prior.engagement_id IS DISTINCT FROM v_doc.engagement_id OR v_prior.category IS DISTINCT FROM v_cat THEN
      RAISE EXCEPTION 'SUPERSEDED_FACT_SCOPE_MISMATCH' USING ERRCODE = 'P0001';
    END IF;
    IF v_prior.status <> 'DISPUTED' THEN
      RAISE EXCEPTION 'FACT_NOT_DISPUTED' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.taxguard_reviewed_fact_lineage
      SET status = 'SUPERSEDED', invalidated_at = COALESCE(invalidated_at, now()),
          invalidated_by = COALESCE(invalidated_by, p_actor), row_version = row_version + 1
      WHERE tenant_id = p_tenant AND client_id = p_client AND record_id = v_prior.record_id;
  END IF;

  INSERT INTO public.taxguard_reviewed_fact_lineage (
    tenant_id, client_id, record_id, engagement_id, tax_year, category, subcategory, description,
    source_document_id, source_document_name, source_document_version, source_document_sha256,
    source_extraction_id, supersedes_record_id, normalized_value, status, certified_by, certified_at
  ) VALUES (
    p_tenant, p_client, v_record_id, v_doc.engagement_id, v_doc.tax_year, v_cat, v_sub, v_desc,
    v_doc.document_id, v_doc.file_name, v_doc.version, v_doc.hash,
    p_field, NULLIF(btrim(COALESCE(p_supersedes, '')), ''), v_amount, 'RECORDED', p_actor, clock_timestamp()
  );

  PERFORM public.taxguard_doc_audit(
    p_tenant, p_client, p_actor, v_role,
    CASE WHEN p_supersedes IS NOT NULL AND length(btrim(p_supersedes)) > 0 THEN 'TAX_FACT_SUPERSEDED' ELSE 'TAX_FACT_CERTIFIED' END,
    jsonb_build_object(
      'recordId', v_record_id,
      'documentId', v_doc.document_id,
      'documentVersion', v_doc.version,
      'extractionId', p_field,
      'category', v_cat,
      'amount', v_amount::text
    )
  );

  RETURN jsonb_build_object(
    'recordId', v_record_id,
    'category', v_cat,
    'subcategory', v_sub,
    'description', v_desc,
    'normalizedValue', v_amount::float8,
    'status', 'RECORDED',
    'sourceDocumentId', v_doc.document_id,
    'sourceDocumentName', v_doc.file_name,
    'sourceDocumentVersion', v_doc.version,
    'sourceDocumentSha256', v_doc.hash,
    'extractionId', p_field,
    'supersedesRecordId', NULLIF(btrim(COALESCE(p_supersedes, '')), '')
  );
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_doc_list_facts(
  p_tenant text,
  p_client text,
  p_actor text,
  p_tax_year integer DEFAULT NULL,
  p_status text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_role text;
BEGIN
  v_role := public.taxguard_doc_actor(p_tenant, p_client, p_actor);
  IF v_role = 'client' THEN
    RAISE EXCEPTION 'DOCUMENT_REVIEW_REQUIRES_STAFF' USING ERRCODE = 'P0001';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('RECORDED','DISPUTED','SUPERSEDED') THEN
    RAISE EXCEPTION 'DOCUMENT_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  RETURN (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'recordId', f.record_id,
      'taxYear', f.tax_year,
      'category', f.category,
      'subcategory', f.subcategory,
      'description', f.description,
      'sourceDocumentId', f.source_document_id,
      'sourceDocumentName', f.source_document_name,
      'sourceDocumentVersion', f.source_document_version,
      'sourceDocumentSha256', f.source_document_sha256,
      'sourceExtractionId', f.source_extraction_id,
      'supersedesRecordId', f.supersedes_record_id,
      'invalidationReason', f.invalidation_reason,
      'invalidatedAt', f.invalidated_at,
      'invalidatedBy', f.invalidated_by,
      'normalizedValue', f.normalized_value::float8,
      'status', f.status,
      'certifiedBy', f.certified_by,
      'certifiedAt', f.certified_at,
      'rowVersion', f.row_version
    ) ORDER BY f.certified_at DESC, f.record_id DESC), '[]'::jsonb)
    FROM public.taxguard_reviewed_fact_lineage f
    WHERE f.tenant_id = p_tenant AND f.client_id = p_client
      AND (p_tax_year IS NULL OR f.tax_year = p_tax_year)
      AND (p_status IS NULL OR f.status = p_status)
      AND public.taxguard_staff_scope(p_tenant, p_client, p_actor, v_role, f.engagement_id, f.tax_year)
  );
END $$;

REVOKE ALL ON FUNCTION public.taxguard_doc_record_fact(text, text, text, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.taxguard_doc_list_facts(text, text, text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_doc_record_fact(text, text, text, uuid, text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_doc_list_facts(text, text, text, integer, text) TO service_role;

-- Atomically mark exact-version RECORDED facts DISPUTED whenever their source document version
-- leaves VERIFIED+CLEAN (SUPERSEDED, REJECTED, REPLACEMENT_REQUESTED, REJECTED_MALWARE, or quarantined).
CREATE OR REPLACE FUNCTION public.taxguard_doc_invalidate_fact_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_reason text;
  v_count integer;
BEGIN
  IF (OLD.status = 'VERIFIED' AND OLD.quarantine_status = 'CLEAN')
     AND (NEW.status <> 'VERIFIED' OR NEW.quarantine_status <> 'CLEAN') THEN
    v_reason := CASE
      WHEN NEW.quarantine_status <> 'CLEAN' THEN 'DOCUMENT_QUARANTINED'
      ELSE 'DOCUMENT_' || NEW.status
    END;
    UPDATE public.taxguard_reviewed_fact_lineage
      SET status = 'DISPUTED',
          invalidation_reason = v_reason,
          invalidated_at = now(),
          invalidated_by = COALESCE(NEW.reviewed_by, 'system'),
          row_version = row_version + 1
      WHERE tenant_id = NEW.tenant_id
        AND client_id = NEW.client_id
        AND source_document_id = NEW.document_id
        AND source_document_version = NEW.version
        AND status = 'RECORDED';
    GET DIAGNOSTICS v_count = ROW_COUNT;
    IF v_count > 0 THEN
      PERFORM public.taxguard_doc_audit(
        NEW.tenant_id,
        NEW.client_id,
        COALESCE(NEW.reviewed_by, 'system'),
        'system',
        'DOCUMENT_INVALIDATED_FACTS',
        jsonb_build_object(
          'documentId', NEW.document_id,
          'version', NEW.version,
          'reason', v_reason,
          'invalidatedFactCount', v_count
        )
      );
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_taxguard_doc_invalidate_fact_lineage ON public.taxguard_documents;
CREATE TRIGGER trg_taxguard_doc_invalidate_fact_lineage
  AFTER UPDATE OF status, quarantine_status ON public.taxguard_documents
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_doc_invalidate_fact_lineage();
REVOKE ALL ON FUNCTION public.taxguard_doc_invalidate_fact_lineage() FROM PUBLIC, anon, authenticated, service_role;
