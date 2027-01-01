-- ============================================================================
-- TaxGuard MR50 (results and decisions of the agents cannot be changed afterwards)
-- ============================================================================
-- Proposal only: requires owner review before staging. No row changes.
--   The other AI records (runs, security events, governance decisions) refuse every UPDATE and DELETE since migration
--   20261008000000. The results of the agents and the decisions of people about them did not. The server only ever adds
--   rows to both tables; jobs change their state and stay as they are.
-- Rollback: docs/proposed-migrations/rollback/20261227110000_taxguard_ai_workforce_history.rollback.sql
-- ============================================================================

CREATE OR REPLACE TRIGGER ai_workforce_advisories_history BEFORE UPDATE OR DELETE ON public.ai_workforce_advisories
  FOR EACH ROW EXECUTE FUNCTION public.ai_reject_history_mutation();
CREATE OR REPLACE TRIGGER ai_workforce_decisions_history BEFORE UPDATE OR DELETE ON public.ai_workforce_decisions
  FOR EACH ROW EXECUTE FUNCTION public.ai_reject_history_mutation();
