-- ============================================================================
-- Rollback: 20261221090000_taxguard_shared_rate_limits
-- The counters are short-lived abuse windows, not business or audit records, so
-- dropping them loses no client, tax, ledger or audit data. Servers return to
-- their per-process limiters (TAXGUARD_RATE_LIMIT_STORE unset) before this runs.
-- ============================================================================

DROP FUNCTION IF EXISTS public.taxguard_rate_limit_purge(integer);
DROP FUNCTION IF EXISTS public.taxguard_rate_limit_hit(text, text, integer, integer);
DROP TABLE IF EXISTS public.taxguard_rate_limit_counters;
