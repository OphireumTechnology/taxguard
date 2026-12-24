-- ============================================================================
-- TaxGuard MR39: stored, versioned ledger reports
-- ============================================================================
-- Proposal only: requires owner review before staging. No existing row changes.
-- Until now the trial balance and the statements were calculated on every view,
-- so nobody could show what a report said on an earlier day.
--   1. Saving a report stores the exact trial balance in cents as a numbered
--      version. The database reads the figures itself, in one statement; the
--      caller cannot supply any.
--   2. A version can never be changed or deleted. Its checksum is verified on
--      every read. Statements are derived from the stored figures.
--   3. Access is that of the ledger: active staff assigned to the client and the
--      tax year. An unknown and a forbidden version give the same answer.
--   4. Every saved version is in the ledger audit history.
-- Rollback: docs/proposed-migrations/rollback/20261224130000_taxguard_ledger_report_history.rollback.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.taxguard_ledger_report_versions (
  report_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id VARCHAR(128) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  tax_year INTEGER NOT NULL CHECK (tax_year BETWEEN 2000 AND 2100),
  as_of DATE NOT NULL CHECK (extract(year FROM as_of) = tax_year),
  version INTEGER NOT NULL CHECK (version > 0),
  layout SMALLINT NOT NULL DEFAULT 1 CHECK (layout = 1),
  trial_balance JSONB NOT NULL CHECK (jsonb_typeof(trial_balance) = 'array'),
  posted_entries INTEGER NOT NULL CHECK (posted_entries >= 0),
  waiting_entries INTEGER NOT NULL CHECK (waiting_entries >= 0),
  content_sha256 CHAR(64) NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  note TEXT CHECK (note IS NULL OR length(note) BETWEEN 1 AND 500),
  idempotency_key VARCHAR(128) NOT NULL,
  created_by VARCHAR(128) NOT NULL,
  created_role VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT fk_taxguard_ledger_report_client FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_clients(tenant_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT uq_taxguard_ledger_report_version UNIQUE (tenant_id, client_id, tax_year, version),
  CONSTRAINT uq_taxguard_ledger_report_key UNIQUE (tenant_id, client_id, idempotency_key)
);
ALTER TABLE public.taxguard_ledger_report_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_ledger_report_versions FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_report_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN RAISE EXCEPTION 'LEDGER_REPORT_IMMUTABLE' USING ERRCODE = 'P0001'; END $$;
REVOKE ALL ON FUNCTION public.taxguard_ledger_report_immutable() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_taxguard_ledger_report_immutable ON public.taxguard_ledger_report_versions;
CREATE TRIGGER trg_taxguard_ledger_report_immutable BEFORE UPDATE OR DELETE ON public.taxguard_ledger_report_versions
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_ledger_report_immutable();
DROP TRIGGER IF EXISTS trg_taxguard_ledger_report_no_truncate ON public.taxguard_ledger_report_versions;
CREATE TRIGGER trg_taxguard_ledger_report_no_truncate BEFORE TRUNCATE ON public.taxguard_ledger_report_versions
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_ledger_report_immutable();

-- The checksum covers everything that gives the figures their meaning.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_report_checksum(p_tenant text, p_client text, p_year integer, p_as_of date, p_version integer, p_layout integer, p_rows jsonb, p_posted integer, p_waiting integer) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(p_tenant, p_client, p_year, to_char(p_as_of, 'YYYY-MM-DD'), p_version, p_layout, p_rows, p_posted, p_waiting)::text, 'UTF8')), 'hex') $$;
REVOKE ALL ON FUNCTION public.taxguard_ledger_report_checksum(text,text,integer,date,integer,integer,jsonb,integer,integer) FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_report_json(p_report public.taxguard_ledger_report_versions, p_full boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('reportId', p_report.report_id, 'taxYear', p_report.tax_year, 'asOf', to_char(p_report.as_of, 'YYYY-MM-DD'), 'version', p_report.version,
    'layout', p_report.layout, 'postedEntries', p_report.posted_entries, 'waitingEntries', p_report.waiting_entries, 'checksum', p_report.content_sha256,
    'intact', p_report.content_sha256 = public.taxguard_ledger_report_checksum(p_report.tenant_id, p_report.client_id, p_report.tax_year, p_report.as_of, p_report.version,
      p_report.layout, p_report.trial_balance, p_report.posted_entries, p_report.waiting_entries),
    'note', p_report.note, 'createdBy', p_report.created_by, 'createdRole', p_report.created_role, 'createdAt', p_report.created_at)
    || CASE WHEN p_full THEN jsonb_build_object('rows', p_report.trial_balance) ELSE '{}'::jsonb END $$;
REVOKE ALL ON FUNCTION public.taxguard_ledger_report_json(public.taxguard_ledger_report_versions, boolean) FROM PUBLIC, anon, authenticated, service_role;

-- The version asked for, with the figures of the version before it for comparison.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_report_get(p_tenant text, p_client text, p_actor text, p_report uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; wanted public.taxguard_ledger_report_versions; earlier public.taxguard_ledger_report_versions;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  SELECT * INTO wanted FROM public.taxguard_ledger_report_versions WHERE tenant_id = p_tenant AND client_id = p_client AND report_id = p_report;
  IF NOT FOUND OR NOT public.taxguard_ledger_year_scope(p_tenant, p_client, p_actor, r, wanted.tax_year) THEN RAISE EXCEPTION 'LEDGER_REPORT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO earlier FROM public.taxguard_ledger_report_versions WHERE tenant_id = p_tenant AND client_id = p_client AND tax_year = wanted.tax_year AND version = wanted.version - 1;
  RETURN public.taxguard_ledger_report_json(wanted, true)
    || jsonb_build_object('previous', CASE WHEN earlier.report_id IS NULL THEN NULL ELSE public.taxguard_ledger_report_json(earlier, true) END);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_report_save(p_tenant text, p_client text, p_actor text, p_tax_year integer, p_as_of date, p_note text, p_key text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; cutoff date; remark text := NULLIF(btrim(p_note), ''); figures jsonb; posted integer; waiting integer; next_version integer; saved public.taxguard_ledger_report_versions;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  PERFORM public.taxguard_ledger_year_guard(p_tenant, p_client, p_actor, r, p_tax_year);
  IF p_tax_year IS NULL OR p_tax_year NOT BETWEEN 2000 AND 2100 OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_.:-]{8,128}$' OR length(remark) > 500 THEN
    RAISE EXCEPTION 'LEDGER_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  cutoff := COALESCE(p_as_of, make_date(p_tax_year, 12, 31));
  -- One save at a time per client, so versions have no gap and no duplicate.
  PERFORM 1 FROM public.taxguard_clients WHERE tenant_id = p_tenant AND client_id = p_client FOR UPDATE;
  SELECT * INTO saved FROM public.taxguard_ledger_report_versions WHERE tenant_id = p_tenant AND client_id = p_client AND idempotency_key = p_key;
  IF FOUND THEN
    IF saved.created_by = p_actor AND saved.tax_year = p_tax_year AND saved.as_of = cutoff AND saved.note IS NOT DISTINCT FROM remark THEN
      RETURN public.taxguard_ledger_report_get(p_tenant, p_client, p_actor, saved.report_id) || jsonb_build_object('replayed', true);
    END IF;
    RAISE EXCEPTION 'LEDGER_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  -- One statement, one snapshot: the figures and the entry counts belong together.
  SELECT public.taxguard_ledger_trial_balance_exact(p_tenant, p_client, p_actor, p_tax_year, cutoff),
      (SELECT count(*) FROM public.taxguard_ledger_entries WHERE tenant_id = p_tenant AND client_id = p_client AND status = 'POSTED' AND posting_date BETWEEN make_date(p_tax_year, 1, 1) AND cutoff),
      (SELECT count(*) FROM public.taxguard_ledger_entries WHERE tenant_id = p_tenant AND client_id = p_client AND status = 'PREPARED' AND posting_date BETWEEN make_date(p_tax_year, 1, 1) AND cutoff)
    INTO figures, posted, waiting;
  SELECT COALESCE(max(version), 0) + 1 INTO next_version FROM public.taxguard_ledger_report_versions WHERE tenant_id = p_tenant AND client_id = p_client AND tax_year = p_tax_year;
  INSERT INTO public.taxguard_ledger_report_versions(tenant_id, client_id, tax_year, as_of, version, layout, trial_balance, posted_entries, waiting_entries, content_sha256, note, idempotency_key, created_by, created_role)
    VALUES (p_tenant, p_client, p_tax_year, cutoff, next_version, 1, figures, posted, waiting,
      public.taxguard_ledger_report_checksum(p_tenant, p_client, p_tax_year, cutoff, next_version, 1, figures, posted, waiting), remark, p_key, p_actor, r)
    RETURNING * INTO saved;
  PERFORM public.taxguard_ledger_audit(p_tenant, p_client, p_actor, r, 'LEDGER_REPORT_SAVED',
    jsonb_build_object('reportId', saved.report_id, 'taxYear', p_tax_year, 'version', next_version, 'checksum', saved.content_sha256));
  RETURN public.taxguard_ledger_report_get(p_tenant, p_client, p_actor, saved.report_id) || jsonb_build_object('replayed', false);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_report_list(p_tenant text, p_client text, p_actor text, p_tax_year integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text;
BEGIN
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  PERFORM public.taxguard_ledger_year_guard(p_tenant, p_client, p_actor, r, p_tax_year);
  RETURN (SELECT COALESCE(jsonb_agg(public.taxguard_ledger_report_json(v, false) ORDER BY v.version DESC), '[]'::jsonb) FROM (
    SELECT * FROM public.taxguard_ledger_report_versions WHERE tenant_id = p_tenant AND client_id = p_client AND tax_year = p_tax_year ORDER BY version DESC LIMIT 200) v);
END $$;

-- Current definition: 20261018070000. Added: a saved report has the tax year of its version, so staff of one year see only that year's events.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_event_year(p_tenant text, p_client text, p_meta jsonb) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(
    (SELECT e.tax_year FROM public.taxguard_ledger_entries e WHERE e.tenant_id = p_tenant AND e.client_id = p_client AND e.entry_id::text = p_meta->>'entryId'),
    (SELECT p.tax_year FROM public.taxguard_ledger_periods p WHERE p.tenant_id = p_tenant AND p.client_id = p_client AND p.period_id = p_meta->>'periodId'),
    (SELECT c.tax_year FROM public.taxguard_ledger_reconciliations c WHERE c.tenant_id = p_tenant AND c.client_id = p_client
      AND c.reconciliation_id::text = p_meta->>'reconciliationId'),
    (SELECT v.tax_year FROM public.taxguard_ledger_report_versions v WHERE v.tenant_id = p_tenant AND v.client_id = p_client
      AND v.report_id::text = p_meta->>'reportId')) $$;
REVOKE ALL ON FUNCTION public.taxguard_ledger_event_year(text,text,jsonb) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.taxguard_ledger_report_save(text,text,text,integer,date,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.taxguard_ledger_report_list(text,text,text,integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.taxguard_ledger_report_get(text,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_ledger_report_save(text,text,text,integer,date,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_ledger_report_list(text,text,text,integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_ledger_report_get(text,text,text,uuid) TO service_role;
