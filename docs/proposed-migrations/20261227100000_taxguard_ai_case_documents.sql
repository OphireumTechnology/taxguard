-- ============================================================================
-- TaxGuard MR50 (AI agents can reach the documents of a case)
-- ============================================================================
-- Proposal only: requires owner review before staging. No row changes.
--   Agents may read only documents listed in ai_evidence_sources. Nothing in the product ever filled that list, and its
--   check asked for a document that names its case, which uploads never do. So no agent could reach a real document.
--   1. The check also accepts a document without a case if engagement and tax year are those of the case. There is
--      exactly one such case. A document that names another case is still refused.
--   2. Each version of a document is listed once per case, also when two people open the list at the same moment.
--   The server enters only checked, clean documents, after it has checked the staff member's assignment to the case.
-- Rollback: docs/proposed-migrations/rollback/20261227100000_taxguard_ai_case_documents.rollback.sql
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ai_validate_case_scope() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE c taxguard_cases; d taxguard_documents; r ai_runs;
BEGIN
 IF NEW.case_record_id IS NOT NULL THEN
 SELECT * INTO c FROM taxguard_cases WHERE id=NEW.case_record_id;
 IF NOT FOUND OR (NEW.tenant_id,NEW.client_id,NEW.tax_case_id,NEW.tax_year) IS DISTINCT FROM (c.tenant_id,c.client_id,c.case_id,c.tax_year) THEN RAISE EXCEPTION 'AI_CASE_SCOPE_MISMATCH'; END IF;
 END IF;
 IF TG_TABLE_NAME='ai_runs' THEN
 IF NEW.audit_event_id IS NOT NULL THEN
 IF NOT EXISTS(SELECT 1 FROM taxguard_audit_log WHERE id=NEW.audit_event_id AND tenant_id=NEW.tenant_id AND case_id=NEW.tax_case_id) THEN RAISE EXCEPTION 'AI_AUDIT_SCOPE_MISMATCH'; END IF;
 END IF; END IF;
 IF TG_TABLE_NAME='ai_evidence_sources' THEN
 IF NEW.document_record_id IS NOT NULL THEN
 SELECT * INTO d FROM taxguard_documents WHERE id=NEW.document_record_id;
 -- Uploads name the engagement and the year, not the case. One engagement has one case a year (uq_taxguard_active_case).
 IF NOT FOUND OR (d.tenant_id,d.client_id,d.tax_year,d.version) IS DISTINCT FROM (NEW.tenant_id,NEW.client_id,NEW.tax_year,NEW.document_version)
 OR (d.case_id IS DISTINCT FROM NEW.tax_case_id AND (d.case_id IS NOT NULL OR c.id IS NULL OR d.engagement_id IS DISTINCT FROM c.engagement_id)) THEN RAISE EXCEPTION 'AI_DOCUMENT_SCOPE_MISMATCH'; END IF;
 END IF; END IF;
 IF TG_TABLE_NAME IN ('ai_security_events','ai_policy_events') THEN
 IF NEW.run_id IS NOT NULL THEN
 SELECT * INTO r FROM ai_runs WHERE run_id=NEW.run_id;
 IF NOT FOUND OR (NEW.tenant_id,NEW.client_id,NEW.tax_case_id,NEW.tax_year) IS DISTINCT FROM (r.tenant_id,r.client_id,r.tax_case_id,r.tax_year) THEN RAISE EXCEPTION 'AI_EVENT_SCOPE_MISMATCH'; END IF;
 END IF; END IF;
 RETURN NEW; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_evidence_case_document ON public.ai_evidence_sources(case_record_id, document_record_id, document_version) WHERE evidence_type = 'DOCUMENT';
