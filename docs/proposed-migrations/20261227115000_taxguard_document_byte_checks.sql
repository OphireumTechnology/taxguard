-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261226150000 (seal of the case file), 20261018090000 (case access) and 20261012270000 (documents).
-- A seal compares recorded checksums with each other. It does not know whether the stored files are still there and
-- unchanged. Here the server reads the stored files of a case, a few at a time, and sends the checksum of what it read.
-- The database compares, writes DOCUMENT_INTEGRITY_FAILED for a file that differs, and keeps every result. It reads no
-- file itself, repairs nothing, and proves nothing about a backup.
-- Rollback: docs/proposed-migrations/rollback/20261227115000_taxguard_document_byte_checks.rollback.sql
CREATE TABLE IF NOT EXISTS public.taxguard_document_byte_checks (
  tenant_id VARCHAR(128) NOT NULL, check_no BIGINT GENERATED ALWAYS AS IDENTITY, case_id VARCHAR(128) NOT NULL, client_id VARCHAR(64) NOT NULL, document_id VARCHAR(128) NOT NULL, version INTEGER NOT NULL,
  outcome VARCHAR(12) NOT NULL CHECK (outcome IN ('MATCHES','DIFFERS','UNREADABLE')), checked_by VARCHAR(128) NOT NULL, checked_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, check_no), FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_taxguard_document_byte_checks_last ON public.taxguard_document_byte_checks(tenant_id, case_id, document_id, version, check_no DESC);
ALTER TABLE public.taxguard_document_byte_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_document_byte_checks FROM PUBLIC, anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.taxguard_document_byte_checks_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN RAISE EXCEPTION 'DOCUMENT_CHECK_IMMUTABLE' USING ERRCODE = 'P0001'; END $$;
DROP TRIGGER IF EXISTS trg_taxguard_document_byte_checks_guard ON public.taxguard_document_byte_checks;
CREATE TRIGGER trg_taxguard_document_byte_checks_guard BEFORE UPDATE OR DELETE ON public.taxguard_document_byte_checks FOR EACH ROW EXECUTE FUNCTION public.taxguard_document_byte_checks_guard();
DROP TRIGGER IF EXISTS trg_taxguard_document_byte_checks_truncate ON public.taxguard_document_byte_checks;
CREATE TRIGGER trg_taxguard_document_byte_checks_truncate BEFORE TRUNCATE ON public.taxguard_document_byte_checks FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_document_byte_checks_guard();

-- Internal: the documents of a case file, as in its seal, each with the result of its last comparison.
CREATE OR REPLACE FUNCTION public.taxguard_case_file_bytes_now(p_tenant text, p_client text, p_case text)
RETURNS TABLE(document_id text, version integer, storage_path text, hash text, outcome text, checked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT d.document_id::text, d.version, d.storage_path::text, d.hash::text, k.outcome::text, k.checked_at FROM public.taxguard_documents d
    LEFT JOIN LATERAL (SELECT b.outcome, b.checked_at FROM public.taxguard_document_byte_checks b WHERE b.tenant_id = p_tenant AND b.case_id = p_case AND b.document_id = d.document_id AND b.version = d.version ORDER BY b.check_no DESC LIMIT 1) k ON true
    WHERE d.tenant_id = p_tenant AND d.client_id = p_client AND d.case_id = p_case AND d.quarantine_status = 'CLEAN' $$;

-- Identifiers and results only: no path and no checksum.
CREATE OR REPLACE FUNCTION public.taxguard_case_file_bytes_state(p_tenant text, p_case text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN (SELECT jsonb_build_object('documents', count(*), 'matches', count(*) FILTER (WHERE outcome = 'MATCHES'), 'neverChecked', count(*) FILTER (WHERE outcome IS NULL), 'oldestCheck', min(checked_at),
    'problems', COALESCE(jsonb_agg(jsonb_build_object('id', document_id, 'version', version, 'outcome', outcome, 'at', checked_at) ORDER BY document_id COLLATE "C", version) FILTER (WHERE outcome <> 'MATCHES'), '[]'::jsonb))
    FROM public.taxguard_case_file_bytes_now(p_tenant, (a.c).client_id, p_case));
END $$;

-- The next files to compare: those without a result since the given time. Only for the server, which reads the files.
CREATE OR REPLACE FUNCTION public.taxguard_case_file_bytes_next(p_tenant text, p_case text, p_actor text, p_since timestamptz, p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; since timestamptz := COALESCE(p_since, clock_timestamp());
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF NOT (public.taxguard_practice_is_manager(a.actor_role) OR (a.c).reviewer_uid = p_actor) THEN RAISE EXCEPTION 'CASE_FILE_SEAL_DENIED' USING ERRCODE = 'P0001'; END IF;
  IF (p_limit BETWEEN 1 AND 50 AND since BETWEEN clock_timestamp() - interval '1 day' AND clock_timestamp()) IS NOT TRUE THEN RAISE EXCEPTION 'CASE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  RETURN jsonb_build_object('since', since, 'files', (SELECT COALESCE(jsonb_agg(jsonb_build_object('documentId', f.document_id, 'version', f.version, 'storagePath', f.storage_path) ORDER BY f.document_id COLLATE "C", f.version), '[]'::jsonb)
    FROM (SELECT * FROM public.taxguard_case_file_bytes_now(p_tenant, (a.c).client_id, p_case) n WHERE n.checked_at IS NULL OR n.checked_at < since ORDER BY n.document_id COLLATE "C", n.version LIMIT p_limit) f));
END $$;

-- The server says what it read; the database decides. A null checksum means that the file could not be read.
CREATE OR REPLACE FUNCTION public.taxguard_case_file_bytes_record(p_tenant text, p_case text, p_actor text, p_since timestamptz, p_observed jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; o jsonb; f record; result text; good integer := 0; bad integer := 0; lost integer := 0;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF NOT (public.taxguard_practice_is_manager(a.actor_role) OR (a.c).reviewer_uid = p_actor) THEN RAISE EXCEPTION 'CASE_FILE_SEAL_DENIED' USING ERRCODE = 'P0001'; END IF;
  IF p_since IS NULL OR p_observed IS NULL OR jsonb_typeof(p_observed) <> 'array' OR jsonb_array_length(p_observed) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'CASE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  FOR o IN SELECT e FROM jsonb_array_elements(p_observed) e LOOP
    IF (jsonb_typeof(o) = 'object' AND jsonb_typeof(o->'version') = 'number' AND (jsonb_typeof(o->'sha256') = 'null' OR o->>'sha256' ~ '^[0-9a-f]{64}$')) IS NOT TRUE THEN RAISE EXCEPTION 'CASE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
    SELECT * INTO f FROM public.taxguard_case_file_bytes_now(p_tenant, (a.c).client_id, p_case) n WHERE n.document_id = o->>'documentId' AND n.version::text = o->>'version';
    IF NOT FOUND THEN RAISE EXCEPTION 'CASE_DOCUMENT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
    result := CASE WHEN o->>'sha256' IS NULL THEN 'UNREADABLE' WHEN o->>'sha256' = f.hash THEN 'MATCHES' ELSE 'DIFFERS' END;
    INSERT INTO public.taxguard_document_byte_checks(tenant_id, case_id, client_id, document_id, version, outcome, checked_by) VALUES (p_tenant, p_case, (a.c).client_id, f.document_id, f.version, result, p_actor);
    IF result = 'DIFFERS' THEN PERFORM public.taxguard_doc_audit(p_tenant, (a.c).client_id, p_actor, a.actor_role, 'DOCUMENT_INTEGRITY_FAILED', jsonb_build_object('documentId', f.document_id, 'version', f.version)); END IF;
    good := good + (result = 'MATCHES')::integer; bad := bad + (result = 'DIFFERS')::integer; lost := lost + (result = 'UNREADABLE')::integer;
  END LOOP;
  PERFORM public.taxguard_case_audit(p_tenant, (a.c).client_id, p_case, p_actor, a.actor_role, 'CASE_FILE_BYTES_CHECKED', jsonb_build_object('matches', good, 'differs', bad, 'unreadable', lost));
  RETURN jsonb_build_object('checked', good + bad + lost, 'remaining', (SELECT count(*) FROM public.taxguard_case_file_bytes_now(p_tenant, (a.c).client_id, p_case) n WHERE n.checked_at IS NULL OR n.checked_at < p_since));
END $$;

REVOKE ALL ON FUNCTION public.taxguard_document_byte_checks_guard(), public.taxguard_case_file_bytes_now(text, text, text), public.taxguard_case_file_bytes_state(text, text, text),
  public.taxguard_case_file_bytes_next(text, text, text, timestamptz, integer), public.taxguard_case_file_bytes_record(text, text, text, timestamptz, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_case_file_bytes_state(text, text, text), public.taxguard_case_file_bytes_next(text, text, text, timestamptz, integer),
  public.taxguard_case_file_bytes_record(text, text, text, timestamptz, jsonb) TO service_role;
