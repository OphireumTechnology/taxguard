-- ============================================================================
-- TaxGuard Master Recovery 34.0 (Phase 4)
-- Shared rate limits for every server instance
-- ============================================================================
-- Proposal only: requires owner review before staging. Additive and idempotent.
--   1. One counter row per (policy, key hash, fixed window). The server sends an
--      HMAC of the IP, account, tenant or user, never the raw value.
--   2. taxguard_rate_limit_hit counts and decides in one statement. Concurrent
--      callers on any number of servers serialize on the counter row, so exactly
--      `limit` requests are admitted per window.
--   3. A refused request does not grow the counter past limit + 1.
--   4. taxguard_rate_limit_purge deletes expired windows in bounded batches.
--   5. No access for PUBLIC, anon or authenticated; service_role may only
--      execute the two functions. The table has RLS on and no policies.
-- Known limit: fixed windows admit up to 2 x limit across a window boundary.
-- Rollback: docs/proposed-migrations/rollback/20261221090000_taxguard_shared_rate_limits.rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.taxguard_rate_limit_counters (
  policy TEXT NOT NULL CHECK (policy ~ '^[a-z][a-z0-9_.:-]{1,63}$'),
  key_hash TEXT NOT NULL CHECK (key_hash ~ '^[0-9a-f]{64}$'),
  window_start TIMESTAMPTZ NOT NULL,
  hits INTEGER NOT NULL CHECK (hits > 0),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (policy, key_hash, window_start)
);

CREATE INDEX IF NOT EXISTS idx_tg_rate_limit_counters_expires_at
  ON public.taxguard_rate_limit_counters (expires_at);

ALTER TABLE public.taxguard_rate_limit_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.taxguard_rate_limit_counters FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_rate_limit_hit(p_policy text, p_key_hash text, p_limit integer, p_window_seconds integer)
RETURNS TABLE (allowed boolean, remaining integer, retry_after_seconds integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET statement_timeout = '2s' AS $$
DECLARE
  v_now timestamptz := clock_timestamp();
  v_start timestamptz;
  v_hits integer;
BEGIN
  IF p_policy IS NULL OR p_policy !~ '^[a-z][a-z0-9_.:-]{1,63}$' OR p_key_hash IS NULL OR p_key_hash !~ '^[0-9a-f]{64}$'
    OR p_limit IS NULL OR p_limit < 1 OR p_limit > 100000 OR p_window_seconds IS NULL OR p_window_seconds < 1 OR p_window_seconds > 86400 THEN
    RAISE EXCEPTION 'RATE_LIMIT_INVALID_ARGUMENT' USING ERRCODE = '22023';
  END IF;
  v_start := to_timestamp(floor(extract(epoch FROM v_now) / p_window_seconds) * p_window_seconds);
  INSERT INTO public.taxguard_rate_limit_counters AS c (policy, key_hash, window_start, hits, expires_at)
  VALUES (p_policy, p_key_hash, v_start, 1, v_start + make_interval(secs => p_window_seconds * 2))
  ON CONFLICT (policy, key_hash, window_start) DO UPDATE SET hits = c.hits + 1 WHERE c.hits <= p_limit
  RETURNING c.hits INTO v_hits;
  IF v_hits IS NULL OR v_hits > p_limit THEN
    RETURN QUERY SELECT false, 0,
      GREATEST(1, ceil(extract(epoch FROM (v_start + make_interval(secs => p_window_seconds) - v_now)))::integer);
  ELSE
    RETURN QUERY SELECT true, p_limit - v_hits, 0;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_rate_limit_purge(p_max_rows integer DEFAULT 10000)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp SET statement_timeout = '10s' AS $$
DECLARE v_deleted integer;
BEGIN
  IF p_max_rows IS NULL OR p_max_rows < 1 OR p_max_rows > 100000 THEN
    RAISE EXCEPTION 'RATE_LIMIT_INVALID_ARGUMENT' USING ERRCODE = '22023';
  END IF;
  DELETE FROM public.taxguard_rate_limit_counters
  WHERE ctid IN (SELECT ctid FROM public.taxguard_rate_limit_counters WHERE expires_at < clock_timestamp() LIMIT p_max_rows);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END $$;

DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname IN ('taxguard_rate_limit_hit', 'taxguard_rate_limit_purge') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;
