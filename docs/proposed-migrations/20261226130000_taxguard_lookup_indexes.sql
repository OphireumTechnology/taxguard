-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Indexes for links that functions search by and that had none that helps. The clearest case: the lines of an invoice were
-- searched by invoice number without an index, so opening one invoice read the lines of every invoice of every practice.
-- Only columns that are really searched on tables that grow are listed. The other links without an index of their own point
-- to short fixed lists or are served by an index that starts with the practice; one more index for them would only slow
-- down every write. No data and no rule changes.
-- Building an index stops writes to that table for its duration. On a large live table, build it beforehand with
-- CREATE INDEX CONCURRENTLY under the same name; IF NOT EXISTS then skips it here.
CREATE INDEX IF NOT EXISTS idx_taxguard_invoice_lines_invoice ON public.taxguard_invoice_lines (invoice_id, line_no);
CREATE INDEX IF NOT EXISTS idx_taxguard_invoice_payments_invoice ON public.taxguard_invoice_payments (invoice_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_invoice_credits_invoice ON public.taxguard_invoice_credits (invoice_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_ledger_entries_period ON public.taxguard_ledger_entries (tenant_id, client_id, period_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_ledger_bank_assigned ON public.taxguard_ledger_bank_transactions (tenant_id, client_id, assigned_account_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_ledger_recon_account ON public.taxguard_ledger_reconciliations (tenant_id, client_id, account_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_conclusions_supersedes ON public.taxguard_tax_conclusions (tenant_id, supersedes_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_line_sources_conclusion ON public.taxguard_tax_form_line_sources (tenant_id, conclusion_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_rule_test_runs_set ON public.taxguard_tax_rule_set_test_runs (tenant_id, rule_set_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_calc_runs_set ON public.taxguard_tax_calc_runs (tenant_id, rule_set_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_citations_source ON public.taxguard_tax_research_citations (tenant_id, source_id);
CREATE INDEX IF NOT EXISTS idx_ai_human_reviews_run ON public.ai_human_reviews (run_id);
CREATE INDEX IF NOT EXISTS idx_ai_gateway_attempts_decision ON public.ai_gateway_attempts (decision_id);
CREATE INDEX IF NOT EXISTS idx_ai_gateway_outcomes_decision ON public.ai_gateway_outcomes (decision_id);
