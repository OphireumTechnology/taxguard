-- PROPOSAL ONLY. REVIEW ONLY; NOT APPLIED anywhere external.
-- Depends on 20261012250000 (taxguard_practice_actor, taxguard_practice_is_manager),
-- 20261018090000 (taxguard_case_actor), and 20270101100000 (preceding proposal order).
--
-- Durable retention policies, legal holds, and archive verification records (replaces
-- process-local operations-retention-archive routes: GET /retention/policies,
-- POST /retention/legal-hold, POST /archive/verify, plus POST /retention/legal-hold/:id/release).
--   * Legal holds and archive verification records are immutable (DELETE/TRUNCATE refused).
--   * Reuses the core public.taxguard_retention_policies table (no duplicate retention schedule table).
--   * Placing and releasing a legal hold enforces maker-checker in SQL: released_by <> placed_by.
--   * Retention policy reads require active practice manager or admin; holds require manager/admin.
--   * Zero client-role policies or grants; helper/trigger functions revoked from all roles;
--     only the 4 RPCs grant EXECUTE to service_role.

CREATE TABLE IF NOT EXISTS public.taxguard_legal_holds (
  tenant_id VARCHAR(128) NOT NULL,
  hold_id UUID NOT NULL DEFAULT gen_random_uuid(),
  client_id VARCHAR(64) NOT NULL,
  request_key VARCHAR(128) NOT NULL CHECK (request_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  scope_kind VARCHAR(32) NOT NULL CHECK (scope_kind IN ('CLIENT','ENGAGEMENT','CASE','DOCUMENT')),
  scope_ref VARCHAR(128) NOT NULL CHECK (length(btrim(scope_ref)) BETWEEN 1 AND 128),
  reason VARCHAR(2000) NOT NULL CHECK (length(btrim(reason)) >= 5),
  status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','RELEASED')),
  placed_by VARCHAR(128) NOT NULL,
  placed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  released_by VARCHAR(128),
  released_at TIMESTAMPTZ,
  release_reason VARCHAR(2000),
  PRIMARY KEY (tenant_id, hold_id),
  CONSTRAINT uq_taxguard_legal_hold_key UNIQUE (tenant_id, client_id, request_key),
  FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_clients(tenant_id, client_id) ON DELETE RESTRICT,
  CHECK (released_by IS NULL OR released_by <> placed_by),
  CHECK ((status = 'ACTIVE') = (released_by IS NULL)),
  CHECK ((released_by IS NULL) = (released_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_taxguard_legal_holds_client ON public.taxguard_legal_holds (tenant_id, client_id, status);
ALTER TABLE public.taxguard_legal_holds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_legal_holds FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.taxguard_archive_verifications (
  tenant_id VARCHAR(128) NOT NULL,
  verification_id UUID NOT NULL DEFAULT gen_random_uuid(),
  case_id VARCHAR(128) NOT NULL,
  manifest_sha256 CHAR(64) NOT NULL CHECK (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  artifact_count INTEGER NOT NULL CHECK (artifact_count >= 0),
  result VARCHAR(16) NOT NULL CHECK (result IN ('VERIFIED','MISMATCH')),
  verified_by VARCHAR(128) NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, verification_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_taxguard_archive_ver_case ON public.taxguard_archive_verifications (tenant_id, case_id, verified_at DESC);
ALTER TABLE public.taxguard_archive_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_archive_verifications FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_legal_hold_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE mutable text[] := ARRAY['status','released_by','released_at','release_reason'];
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'LEGAL_HOLD_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF (to_jsonb(NEW) - mutable) IS DISTINCT FROM (to_jsonb(OLD) - mutable) OR OLD.status <> 'ACTIVE' OR NEW.status <> 'RELEASED' THEN
    RAISE EXCEPTION 'LEGAL_HOLD_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.taxguard_legal_hold_guard() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_taxguard_legal_hold_guard ON public.taxguard_legal_holds;
CREATE TRIGGER trg_taxguard_legal_hold_guard BEFORE UPDATE OR DELETE ON public.taxguard_legal_holds
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_legal_hold_guard();
DROP TRIGGER IF EXISTS trg_taxguard_legal_hold_trunc ON public.taxguard_legal_holds;
CREATE TRIGGER trg_taxguard_legal_hold_trunc BEFORE TRUNCATE ON public.taxguard_legal_holds
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_legal_hold_guard();

CREATE OR REPLACE FUNCTION public.taxguard_archive_ver_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'ARCHIVE_VERIFICATION_IMMUTABLE' USING ERRCODE = 'P0001';
END $$;
REVOKE ALL ON FUNCTION public.taxguard_archive_ver_immutable() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_taxguard_archive_ver_guard ON public.taxguard_archive_verifications;
CREATE TRIGGER trg_taxguard_archive_ver_guard BEFORE UPDATE OR DELETE ON public.taxguard_archive_verifications
  FOR EACH ROW EXECUTE FUNCTION public.taxguard_archive_ver_immutable();
DROP TRIGGER IF EXISTS trg_taxguard_archive_ver_trunc ON public.taxguard_archive_verifications;
CREATE TRIGGER trg_taxguard_archive_ver_trunc BEFORE TRUNCATE ON public.taxguard_archive_verifications
  FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_archive_ver_immutable();

CREATE OR REPLACE FUNCTION public.taxguard_retention_policy_list(p_tenant text, p_actor text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text := public.taxguard_practice_actor(p_tenant, p_actor);
BEGIN
  IF NOT public.taxguard_practice_is_manager(r) THEN
    RAISE EXCEPTION 'RETENTION_MANAGER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  RETURN COALESCE(
    (SELECT jsonb_agg(jsonb_build_object(
      'id', p.id, 'recordCategory', p.record_category, 'retentionYears', p.retention_years,
      'legalHoldActive', p.legal_hold_active, 'holdReason', p.hold_reason,
      'holdPlacedBy', p.hold_placed_by, 'holdPlacedAt', p.hold_placed_at
    ) ORDER BY p.record_category)
     FROM public.taxguard_retention_policies p WHERE p.tenant_id = p_tenant),
    '[]'::jsonb
  );
END $$;
REVOKE ALL ON FUNCTION public.taxguard_retention_policy_list(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_retention_policy_list(text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_legal_hold_place(
  p_tenant text, p_client text, p_actor text, p_scope_kind text, p_scope_ref text, p_reason text, p_request_key text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text := public.taxguard_practice_actor(p_tenant, p_actor); existing public.taxguard_legal_holds%ROWTYPE; inserted public.taxguard_legal_holds%ROWTYPE;
BEGIN
  IF NOT public.taxguard_practice_is_manager(r) THEN
    RAISE EXCEPTION 'RETENTION_MANAGER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('CLIENT','ENGAGEMENT','CASE','DOCUMENT')
     OR p_scope_ref IS NULL OR length(btrim(p_scope_ref)) NOT BETWEEN 1 AND 128
     OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 2000
     OR p_request_key IS NULL OR p_request_key !~ '^[A-Za-z0-9_.:-]{8,128}$' THEN
    RAISE EXCEPTION 'LEGAL_HOLD_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.taxguard_clients WHERE tenant_id = p_tenant AND client_id = p_client) THEN
    RAISE EXCEPTION 'LEGAL_HOLD_CLIENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO existing FROM public.taxguard_legal_holds WHERE tenant_id = p_tenant AND client_id = p_client AND request_key = p_request_key;
  IF FOUND THEN
    IF existing.scope_kind = p_scope_kind AND existing.scope_ref = btrim(p_scope_ref) AND existing.placed_by = p_actor THEN
      RETURN jsonb_build_object('holdId', existing.hold_id, 'status', existing.status, 'replayed', true);
    END IF;
    RAISE EXCEPTION 'LEGAL_HOLD_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_legal_holds(tenant_id, client_id, request_key, scope_kind, scope_ref, reason, placed_by)
    VALUES (p_tenant, p_client, p_request_key, p_scope_kind, btrim(p_scope_ref), btrim(p_reason), p_actor)
    RETURNING * INTO inserted;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'LEGAL_HOLD_PLACED', p_actor, r,
      jsonb_build_object('clientId', p_client, 'holdId', inserted.hold_id, 'scopeKind', p_scope_kind, 'scopeRef', btrim(p_scope_ref)));
  RETURN jsonb_build_object('holdId', inserted.hold_id, 'clientId', inserted.client_id, 'status', inserted.status, 'placedBy', inserted.placed_by, 'placedAt', inserted.placed_at, 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_legal_hold_place(text,text,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_legal_hold_place(text,text,text,text,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_legal_hold_release(p_tenant text, p_hold_id uuid, p_actor text, p_release_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text := public.taxguard_practice_actor(p_tenant, p_actor); h public.taxguard_legal_holds%ROWTYPE; updated public.taxguard_legal_holds%ROWTYPE;
BEGIN
  IF NOT public.taxguard_practice_is_manager(r) THEN
    RAISE EXCEPTION 'RETENTION_MANAGER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF p_hold_id IS NULL OR p_release_reason IS NULL OR length(btrim(p_release_reason)) NOT BETWEEN 5 AND 2000 THEN
    RAISE EXCEPTION 'LEGAL_HOLD_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO h FROM public.taxguard_legal_holds WHERE tenant_id = p_tenant AND hold_id = p_hold_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LEGAL_HOLD_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF h.placed_by = p_actor THEN RAISE EXCEPTION 'LEGAL_HOLD_MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001'; END IF;
  IF h.status <> 'ACTIVE' THEN RAISE EXCEPTION 'LEGAL_HOLD_ALREADY_RELEASED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_legal_holds SET status = 'RELEASED', released_by = p_actor, released_at = now(), release_reason = btrim(p_release_reason)
    WHERE tenant_id = p_tenant AND hold_id = p_hold_id RETURNING * INTO updated;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, 'LEGAL_HOLD_RELEASED', p_actor, r,
      jsonb_build_object('clientId', h.client_id, 'holdId', p_hold_id));
  RETURN jsonb_build_object('holdId', updated.hold_id, 'status', updated.status, 'releasedBy', updated.released_by, 'releasedAt', updated.released_at);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_legal_hold_release(text,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_legal_hold_release(text,uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_archive_verify_record(
  p_tenant text, p_case text, p_actor text, p_manifest_sha256 text, p_artifact_count integer, p_result text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; inserted public.taxguard_archive_verifications%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  IF p_manifest_sha256 IS NULL OR p_manifest_sha256 !~ '^[0-9a-f]{64}$'
     OR p_artifact_count IS NULL OR p_artifact_count < 0
     OR p_result IS NULL OR p_result NOT IN ('VERIFIED','MISMATCH') THEN
    RAISE EXCEPTION 'ARCHIVE_VERIFY_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_archive_verifications(tenant_id, case_id, manifest_sha256, artifact_count, result, verified_by)
    VALUES (p_tenant, p_case, p_manifest_sha256, p_artifact_count, p_result, p_actor)
    RETURNING * INTO inserted;
  INSERT INTO public.taxguard_audit_log(tenant_id, case_id, action, actor_uid, actor_role, metadata)
    VALUES (p_tenant, p_case, 'ARCHIVE_VERIFICATION_' || p_result, p_actor, a.actor_role,
      jsonb_build_object('verificationId', inserted.verification_id, 'manifestSha256', p_manifest_sha256, 'artifactCount', p_artifact_count));
  RETURN jsonb_build_object('verificationId', inserted.verification_id, 'caseId', inserted.case_id, 'result', inserted.result, 'verifiedAt', inserted.verified_at);
END $$;
REVOKE ALL ON FUNCTION public.taxguard_archive_verify_record(text,text,text,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_archive_verify_record(text,text,text,text,integer,text) TO service_role;
