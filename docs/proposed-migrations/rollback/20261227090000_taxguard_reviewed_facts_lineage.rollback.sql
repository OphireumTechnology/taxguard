-- Rollback for PROPOSED MIGRATION 20261227090000_taxguard_reviewed_facts_lineage.sql (review only).
-- Refuses to drop fact lineage rows silently in production; operator must archive/export before dropping.
DROP TRIGGER IF EXISTS trg_taxguard_doc_invalidate_fact_lineage ON public.taxguard_documents;
DROP FUNCTION IF EXISTS public.taxguard_doc_invalidate_fact_lineage();
DROP FUNCTION IF EXISTS public.taxguard_doc_list_facts(text, text, text, integer, text);
DROP FUNCTION IF EXISTS public.taxguard_doc_record_fact(text, text, text, uuid, text, text, text, text);
DROP TABLE IF EXISTS public.taxguard_reviewed_fact_lineage;
