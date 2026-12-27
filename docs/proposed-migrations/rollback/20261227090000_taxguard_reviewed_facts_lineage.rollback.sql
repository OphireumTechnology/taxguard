-- Rollback for PROPOSED MIGRATION 20261227090000_taxguard_reviewed_facts_lineage.sql (review only).
-- Refuses to drop fact lineage rows while any authoritative record exists.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.taxguard_reviewed_fact_lineage) THEN
    RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT';
  END IF;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_doc_invalidate_fact_lineage ON public.taxguard_documents;
DROP FUNCTION IF EXISTS public.taxguard_doc_invalidate_fact_lineage();
DROP FUNCTION IF EXISTS public.taxguard_doc_list_facts(text, text, text, integer, text);
DROP FUNCTION IF EXISTS public.taxguard_doc_record_fact(text, text, text, uuid, text, text, text, text);
DROP TABLE IF EXISTS public.taxguard_reviewed_fact_lineage;
