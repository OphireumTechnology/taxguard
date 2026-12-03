-- TaxGuard proposal: durable accounting-sync write authorization and idempotent execution (DEF-014..DEF-017)
-- Replaces the process-local write pipeline in accountingSync.service.ts, which:
--   * replayed write results from a key-only in-memory map before any tenant or authorization check (DEF-014);
--   * accepted server-generated timestamp keys, so retries were never deduplicated (DEF-015);
--   * compared the reviewer with a caller-supplied accountantUid instead of the recorded preparer (DEF-016);
--   * let any authenticated role record client authorization or accountant preparation (DEF-017).
-- Every RPC validates tenant, client and actor before it reads or replays anything. Preparer identity, payload hash
-- and evidence version are recorded by the database and never accepted from the caller. An execution row is
-- committed (PENDING) before any provider call; an expired PENDING lease becomes OUTCOME_UNKNOWN and requires
-- reconciliation, never a blind retry. RPCs are service_role only; tables are not readable by client-facing roles.
-- Additive only. Requires proposal 20261012240000 (taxguard_ledger_actor, taxguard_ledger_is_reviewer, taxguard_ledger_audit).
-- rollback: docs/proposed-migrations/rollback/20261203000000_taxguard_accounting_sync_authorization.rollback.sql

CREATE TABLE IF NOT EXISTS public.taxguard_accounting_write_authorizations (
  authorization_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id varchar(128) NOT NULL REFERENCES public.taxguard_tenants(id) ON DELETE RESTRICT,
  client_id varchar(64) NOT NULL,
  provider text NOT NULL CHECK (provider IN ('QUICKBOOKS','XERO')),
  status text NOT NULL CHECK (status IN ('CLIENT_AUTHORIZED','PREPARED','APPROVED','CONFIRMED','EXECUTING','COMMITTED','FAILED','OUTCOME_UNKNOWN','CANCELLED')),
  client_uid text NOT NULL,
  client_authorized_at timestamptz NOT NULL DEFAULT now(),
  preparer_uid text,
  prepared_at timestamptz,
  entry_ids text[],
  payload_hash text CHECK (payload_hash IS NULL OR payload_hash ~ '^[a-f0-9]{64}$'),
  evidence_version integer NOT NULL DEFAULT 0 CHECK (evidence_version >= 0),
  reviewer_uid text,
  approved_at timestamptz,
  approved_payload_hash text,
  approved_evidence_version integer,
  confirmer_uid text,
  confirmed_at timestamptz,
  cancelled_by text,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fk_taxguard_accounting_write_auth_client FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_clients(tenant_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT ck_taxguard_accounting_write_auth_prepared CHECK (status IN ('CLIENT_AUTHORIZED','CANCELLED') OR (preparer_uid IS NOT NULL AND payload_hash IS NOT NULL AND entry_ids IS NOT NULL)),
  CONSTRAINT ck_taxguard_accounting_write_auth_maker_checker CHECK (reviewer_uid IS NULL OR reviewer_uid <> preparer_uid),
  CONSTRAINT ck_taxguard_accounting_write_auth_confirm_checker CHECK (confirmer_uid IS NULL OR confirmer_uid <> preparer_uid)
);
-- One open authorization per tenant, client and provider; terminal rows remain as history.
CREATE UNIQUE INDEX IF NOT EXISTS uq_taxguard_accounting_write_auth_open ON public.taxguard_accounting_write_authorizations(tenant_id, client_id, provider)
  WHERE status IN ('CLIENT_AUTHORIZED','PREPARED','APPROVED','CONFIRMED','EXECUTING','OUTCOME_UNKNOWN');

CREATE TABLE IF NOT EXISTS public.taxguard_accounting_sync_executions (
  execution_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id varchar(128) NOT NULL REFERENCES public.taxguard_tenants(id) ON DELETE RESTRICT,
  client_id varchar(64) NOT NULL,
  provider text NOT NULL CHECK (provider IN ('QUICKBOOKS','XERO')),
  operation text NOT NULL CHECK (operation IN ('WRITE_BACK')),
  idempotency_key text NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,128}$'),
  request_hash text NOT NULL CHECK (request_hash ~ '^[a-f0-9]{64}$'),
  authorization_id uuid NOT NULL REFERENCES public.taxguard_accounting_write_authorizations(authorization_id) ON DELETE RESTRICT,
  actor_uid text NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING','COMMITTED','FAILED','OUTCOME_UNKNOWN')),
  provider_reference text,
  committed_count integer CHECK (committed_count IS NULL OR committed_count >= 0),
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT fk_taxguard_accounting_sync_exec_client FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_clients(tenant_id, client_id) ON DELETE RESTRICT,
  CONSTRAINT uq_taxguard_accounting_sync_exec_key UNIQUE (tenant_id, client_id, provider, operation, idempotency_key),
  CONSTRAINT uq_taxguard_accounting_sync_exec_authorization UNIQUE (authorization_id)
);

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['taxguard_accounting_write_authorizations','taxguard_accounting_sync_executions'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- ------------------------------------------------------------------------------------------
-- Internal helpers
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_provider(p_provider text) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_provider IS NULL OR p_provider NOT IN ('QUICKBOOKS','XERO') THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  RETURN p_provider;
END $$;

-- Assigned, active staff of an active tenant and client (the ledger's database-enforced staff matrix).
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_staff(p_tenant text, p_client text, p_actor text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  BEGIN
    RETURN public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  EXCEPTION WHEN raise_exception THEN
    RAISE EXCEPTION 'ACCOUNTING_SYNC_ACCESS_DENIED' USING ERRCODE = 'P0001';
  END;
END $$;

-- The owning client of an active tenant and client.
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_client_owner(p_tenant text, p_client text, p_actor text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_tenant IS NULL OR p_tenant !~ '^[A-Za-z0-9_-]{1,128}$' OR p_client IS NULL OR p_client !~ '^[A-Za-z0-9_-]{1,64}$' OR
     p_actor IS NULL OR p_actor !~ '^[A-Za-z0-9_-]{1,128}$' THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.taxguard_tenants t JOIN public.taxguard_clients c ON c.tenant_id = t.id
    WHERE t.id = p_tenant AND t.status = 'active' AND c.client_id = p_client AND c.status = 'active' AND c.owner_uid = p_actor);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_reviewer(p_tenant text, p_client text, p_actor text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text;
BEGIN
  r := public.taxguard_accounting_sync_staff(p_tenant, p_client, p_actor);
  IF NOT public.taxguard_ledger_is_reviewer(r) THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_REVIEWER_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  RETURN r;
END $$;

-- Canonical payload identity: provider, client and the sorted, distinct journal entry identifiers.
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_payload_hash(p_provider text, p_client text, p_entry_ids text[]) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT encode(sha256(convert_to(p_provider || '|' || p_client || '|' || (SELECT string_agg(x, ',' ORDER BY x) FROM unnest(p_entry_ids) x), 'UTF8')), 'hex') $$;

CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_audit(p_tenant text, p_client text, p_actor text, p_role text, p_action text, p_meta jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata)
  VALUES (p_tenant, p_action, p_actor, p_role, jsonb_build_object('clientId', p_client) || COALESCE(p_meta, '{}'::jsonb)) $$;

CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_authorization_json(a public.taxguard_accounting_write_authorizations) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('authorizationId', a.authorization_id, 'provider', a.provider, 'status', a.status,
    'clientAuthorizedAt', a.client_authorized_at, 'preparedBy', a.preparer_uid, 'preparedAt', a.prepared_at,
    'entryIds', COALESCE(to_jsonb(a.entry_ids), '[]'::jsonb), 'payloadHash', a.payload_hash, 'evidenceVersion', a.evidence_version,
    'approvedBy', a.reviewer_uid, 'approvedAt', a.approved_at, 'confirmedBy', a.confirmer_uid, 'confirmedAt', a.confirmed_at,
    'cancelledAt', a.cancelled_at, 'updatedAt', a.updated_at) $$;

CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_execution_json(e public.taxguard_accounting_sync_executions) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('executionId', e.execution_id, 'authorizationId', e.authorization_id, 'provider', e.provider, 'status', e.status,
    'idempotencyKey', e.idempotency_key, 'providerReference', e.provider_reference, 'committedEntriesCount', e.committed_count,
    'errorCode', e.error_code, 'createdAt', e.created_at, 'completedAt', e.completed_at) $$;

-- ------------------------------------------------------------------------------------------
-- Stage 1: client authorization (the owning client only)
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_client_authorize(p_tenant text, p_client text, p_actor text, p_provider text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a public.taxguard_accounting_write_authorizations; prov text := public.taxguard_accounting_sync_provider(p_provider);
BEGIN
  IF NOT public.taxguard_accounting_sync_client_owner(p_tenant, p_client, p_actor) THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_CLIENT_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard_accounting_write:' || p_tenant || ':' || p_client || ':' || prov, 0));
  SELECT * INTO a FROM public.taxguard_accounting_write_authorizations WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND status IN ('CLIENT_AUTHORIZED','PREPARED','APPROVED','CONFIRMED','EXECUTING','OUTCOME_UNKNOWN');
  IF FOUND THEN RETURN public.taxguard_accounting_sync_authorization_json(a) || jsonb_build_object('replayed', true); END IF;
  INSERT INTO public.taxguard_accounting_write_authorizations(tenant_id, client_id, provider, status, client_uid)
    VALUES (p_tenant, p_client, prov, 'CLIENT_AUTHORIZED', p_actor) RETURNING * INTO a;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, 'client', 'ACCOUNTING_WRITE_CLIENT_AUTHORIZED',
    jsonb_build_object('authorizationId', a.authorization_id, 'provider', prov));
  RETURN public.taxguard_accounting_sync_authorization_json(a) || jsonb_build_object('replayed', false);
END $$;

-- ------------------------------------------------------------------------------------------
-- Stage 2: preparation by assigned staff. The preparer and payload hash are recorded here and nowhere else.
-- Re-preparing before confirmation bumps the evidence version and clears any approval (stale evidence).
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_prepare(p_tenant text, p_client text, p_actor text, p_provider text, p_entry_ids text[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; a public.taxguard_accounting_write_authorizations; prov text := public.taxguard_accounting_sync_provider(p_provider); h text;
BEGIN
  r := public.taxguard_accounting_sync_staff(p_tenant, p_client, p_actor);
  IF p_entry_ids IS NULL OR cardinality(p_entry_ids) NOT BETWEEN 1 AND 500
     OR EXISTS (SELECT 1 FROM unnest(p_entry_ids) x WHERE x IS NULL OR x !~ '^[A-Za-z0-9_.:-]{1,128}$')
     OR (SELECT count(DISTINCT x) FROM unnest(p_entry_ids) x) <> cardinality(p_entry_ids) THEN
    RAISE EXCEPTION 'ACCOUNTING_SYNC_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO a FROM public.taxguard_accounting_write_authorizations WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND status IN ('CLIENT_AUTHORIZED','PREPARED','APPROVED','CONFIRMED','EXECUTING','OUTCOME_UNKNOWN') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_CLIENT_AUTHORIZATION_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF a.status NOT IN ('CLIENT_AUTHORIZED','PREPARED','APPROVED') THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_NOT_PREPARABLE' USING ERRCODE = 'P0001'; END IF;
  h := public.taxguard_accounting_sync_payload_hash(prov, p_client, p_entry_ids);
  UPDATE public.taxguard_accounting_write_authorizations SET status = 'PREPARED', preparer_uid = p_actor, prepared_at = now(),
      entry_ids = (SELECT array_agg(x ORDER BY x) FROM unnest(p_entry_ids) x), payload_hash = h, evidence_version = a.evidence_version + 1,
      reviewer_uid = NULL, approved_at = NULL, approved_payload_hash = NULL, approved_evidence_version = NULL, updated_at = now()
    WHERE authorization_id = a.authorization_id RETURNING * INTO a;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_PREPARED',
    jsonb_build_object('authorizationId', a.authorization_id, 'provider', prov, 'payloadHash', h, 'evidenceVersion', a.evidence_version, 'entryCount', cardinality(p_entry_ids)));
  RETURN public.taxguard_accounting_sync_authorization_json(a);
END $$;

-- ------------------------------------------------------------------------------------------
-- Stage 3: independent reviewer approval of the exact prepared payload and evidence version.
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_approve(p_tenant text, p_client text, p_actor text, p_provider text,
  p_authorization uuid, p_payload_hash text, p_evidence_version integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; a public.taxguard_accounting_write_authorizations; prov text := public.taxguard_accounting_sync_provider(p_provider);
BEGIN
  r := public.taxguard_accounting_sync_reviewer(p_tenant, p_client, p_actor);
  SELECT * INTO a FROM public.taxguard_accounting_write_authorizations WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND authorization_id = p_authorization FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_AUTHORIZATION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'PREPARED' THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_NOT_PENDING_APPROVAL' USING ERRCODE = 'P0001'; END IF;
  IF p_payload_hash IS DISTINCT FROM a.payload_hash OR p_evidence_version IS DISTINCT FROM a.evidence_version THEN
    RAISE EXCEPTION 'ACCOUNTING_WRITE_EVIDENCE_STALE' USING ERRCODE = 'P0001';
  END IF;
  IF p_actor = a.preparer_uid THEN RAISE EXCEPTION 'MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_accounting_write_authorizations SET status = 'APPROVED', reviewer_uid = p_actor, approved_at = now(),
      approved_payload_hash = a.payload_hash, approved_evidence_version = a.evidence_version, updated_at = now()
    WHERE authorization_id = a.authorization_id RETURNING * INTO a;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_APPROVED',
    jsonb_build_object('authorizationId', a.authorization_id, 'provider', prov, 'payloadHash', a.payload_hash, 'evidenceVersion', a.evidence_version, 'preparedBy', a.preparer_uid));
  RETURN public.taxguard_accounting_sync_authorization_json(a);
END $$;

-- ------------------------------------------------------------------------------------------
-- Stage 4: explicit confirmation by a reviewer who is not the preparer.
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_confirm(p_tenant text, p_client text, p_actor text, p_provider text,
  p_authorization uuid, p_phrase text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; a public.taxguard_accounting_write_authorizations; prov text := public.taxguard_accounting_sync_provider(p_provider);
BEGIN
  r := public.taxguard_accounting_sync_reviewer(p_tenant, p_client, p_actor);
  SELECT * INTO a FROM public.taxguard_accounting_write_authorizations WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND authorization_id = p_authorization FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_AUTHORIZATION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'APPROVED' THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_PIPELINE_INCOMPLETE' USING ERRCODE = 'P0001'; END IF;
  IF p_phrase IS DISTINCT FROM 'CONFIRM_WRITE_TO_LEDGER' THEN RAISE EXCEPTION 'INVALID_CONFIRMATION_PHRASE' USING ERRCODE = 'P0001'; END IF;
  IF p_actor = a.preparer_uid THEN RAISE EXCEPTION 'MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_accounting_write_authorizations SET status = 'CONFIRMED', confirmer_uid = p_actor, confirmed_at = now(), updated_at = now()
    WHERE authorization_id = a.authorization_id RETURNING * INTO a;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_CONFIRMED',
    jsonb_build_object('authorizationId', a.authorization_id, 'provider', prov, 'payloadHash', a.payload_hash));
  RETURN public.taxguard_accounting_sync_authorization_json(a);
END $$;

-- ------------------------------------------------------------------------------------------
-- Cancellation before execution, by the owning client or assigned staff.
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_cancel(p_tenant text, p_client text, p_actor text, p_provider text,
  p_authorization uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; a public.taxguard_accounting_write_authorizations; prov text := public.taxguard_accounting_sync_provider(p_provider);
  reason text := btrim(COALESCE(p_reason, ''));
BEGIN
  IF public.taxguard_accounting_sync_client_owner(p_tenant, p_client, p_actor) THEN r := 'client';
  ELSE r := public.taxguard_accounting_sync_staff(p_tenant, p_client, p_actor); END IF;
  IF length(reason) NOT BETWEEN 5 AND 500 OR reason ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO a FROM public.taxguard_accounting_write_authorizations WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND authorization_id = p_authorization FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_AUTHORIZATION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF a.status NOT IN ('CLIENT_AUTHORIZED','PREPARED','APPROVED','CONFIRMED') THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_NOT_CANCELLABLE' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_accounting_write_authorizations SET status = 'CANCELLED', cancelled_by = p_actor, cancelled_at = now(), cancel_reason = reason, updated_at = now()
    WHERE authorization_id = a.authorization_id RETURNING * INTO a;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_CANCELLED',
    jsonb_build_object('authorizationId', a.authorization_id, 'provider', prov));
  RETURN public.taxguard_accounting_sync_authorization_json(a);
END $$;

-- ------------------------------------------------------------------------------------------
-- Stage 5a: begin execution. Scope and reviewer authority are checked before any lookup or replay. A new key
-- commits a PENDING execution and consumes the confirmed authorization before the caller contacts the provider.
-- An existing key replays only within the same tenant, client and provider, and only for the same request.
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_begin_write(p_tenant text, p_client text, p_actor text, p_provider text,
  p_authorization uuid, p_payload_hash text, p_key text, p_lease_seconds integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; a public.taxguard_accounting_write_authorizations; e public.taxguard_accounting_sync_executions;
  prov text := public.taxguard_accounting_sync_provider(p_provider); h text;
BEGIN
  r := public.taxguard_accounting_sync_reviewer(p_tenant, p_client, p_actor);
  IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9_.:-]{8,128}$' THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF p_authorization IS NULL OR p_payload_hash IS NULL OR p_payload_hash !~ '^[a-f0-9]{64}$' OR p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 5 AND 3600 THEN
    RAISE EXCEPTION 'ACCOUNTING_SYNC_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  h := encode(sha256(convert_to(p_authorization::text || '|' || p_payload_hash, 'UTF8')), 'hex');
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard_accounting_write:' || p_tenant || ':' || p_client || ':' || prov, 0));
  SELECT * INTO e FROM public.taxguard_accounting_sync_executions WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND operation = 'WRITE_BACK' AND idempotency_key = p_key FOR UPDATE;
  IF FOUND THEN
    IF e.request_hash <> h THEN RAISE EXCEPTION 'ACCOUNTING_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001'; END IF;
    -- An expired lease is not evidence that the provider write did not happen: never re-execute, reconcile.
    IF e.status = 'PENDING' AND e.created_at < now() - make_interval(secs => p_lease_seconds) THEN
      UPDATE public.taxguard_accounting_sync_executions SET status = 'OUTCOME_UNKNOWN', error_code = 'EXECUTION_LEASE_EXPIRED', completed_at = now()
        WHERE execution_id = e.execution_id RETURNING * INTO e;
      UPDATE public.taxguard_accounting_write_authorizations SET status = 'OUTCOME_UNKNOWN', updated_at = now() WHERE authorization_id = e.authorization_id;
      PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_OUTCOME_UNKNOWN',
        jsonb_build_object('executionId', e.execution_id, 'authorizationId', e.authorization_id, 'reason', 'EXECUTION_LEASE_EXPIRED'));
    END IF;
    RETURN public.taxguard_accounting_sync_execution_json(e) || jsonb_build_object('replayed', true);
  END IF;
  SELECT * INTO a FROM public.taxguard_accounting_write_authorizations WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND authorization_id = p_authorization FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_AUTHORIZATION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF a.status IN ('EXECUTING','COMMITTED','FAILED','OUTCOME_UNKNOWN') THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_AUTHORIZATION_CONSUMED' USING ERRCODE = 'P0001'; END IF;
  IF a.status <> 'CONFIRMED' THEN RAISE EXCEPTION 'ACCOUNTING_WRITE_PIPELINE_INCOMPLETE' USING ERRCODE = 'P0001'; END IF;
  IF p_payload_hash <> a.payload_hash OR a.approved_payload_hash IS DISTINCT FROM a.payload_hash OR a.approved_evidence_version IS DISTINCT FROM a.evidence_version THEN
    RAISE EXCEPTION 'ACCOUNTING_WRITE_EVIDENCE_STALE' USING ERRCODE = 'P0001';
  END IF;
  IF p_actor = a.preparer_uid THEN RAISE EXCEPTION 'MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.taxguard_accounting_sync_executions(tenant_id, client_id, provider, operation, idempotency_key, request_hash, authorization_id, actor_uid, status)
    VALUES (p_tenant, p_client, prov, 'WRITE_BACK', p_key, h, a.authorization_id, p_actor, 'PENDING') RETURNING * INTO e;
  UPDATE public.taxguard_accounting_write_authorizations SET status = 'EXECUTING', updated_at = now() WHERE authorization_id = a.authorization_id;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_EXECUTION_STARTED',
    jsonb_build_object('executionId', e.execution_id, 'authorizationId', a.authorization_id, 'provider', prov, 'payloadHash', a.payload_hash));
  RETURN public.taxguard_accounting_sync_execution_json(e) || jsonb_build_object('replayed', false, 'entryIds', to_jsonb(a.entry_ids));
END $$;

-- ------------------------------------------------------------------------------------------
-- Stage 5b: record the provider outcome of a PENDING execution (same tenant, client, provider and executing reviewer scope).
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_finish_write(p_tenant text, p_client text, p_actor text, p_provider text,
  p_execution uuid, p_outcome text, p_provider_reference text, p_committed_count integer, p_error_code text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; e public.taxguard_accounting_sync_executions; prov text := public.taxguard_accounting_sync_provider(p_provider);
BEGIN
  r := public.taxguard_accounting_sync_reviewer(p_tenant, p_client, p_actor);
  IF p_outcome IS NULL OR p_outcome NOT IN ('COMMITTED','FAILED','OUTCOME_UNKNOWN')
     OR (p_outcome = 'COMMITTED' AND (p_provider_reference IS NULL OR length(p_provider_reference) NOT BETWEEN 1 AND 256 OR p_committed_count IS NULL OR p_committed_count < 0))
     OR (p_error_code IS NOT NULL AND p_error_code !~ '^[A-Z_]{3,64}$') THEN
    RAISE EXCEPTION 'ACCOUNTING_SYNC_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO e FROM public.taxguard_accounting_sync_executions WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND execution_id = p_execution FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_EXECUTION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF e.status <> 'PENDING' THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_EXECUTION_NOT_PENDING' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_accounting_sync_executions SET status = p_outcome, provider_reference = p_provider_reference,
      committed_count = CASE WHEN p_outcome = 'COMMITTED' THEN p_committed_count END, error_code = p_error_code, completed_at = now()
    WHERE execution_id = e.execution_id RETURNING * INTO e;
  UPDATE public.taxguard_accounting_write_authorizations SET status = p_outcome, updated_at = now() WHERE authorization_id = e.authorization_id;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_' || p_outcome,
    jsonb_build_object('executionId', e.execution_id, 'authorizationId', e.authorization_id, 'provider', prov, 'providerReference', p_provider_reference,
      'committedEntriesCount', e.committed_count, 'errorCode', p_error_code));
  RETURN public.taxguard_accounting_sync_execution_json(e);
END $$;

-- ------------------------------------------------------------------------------------------
-- Reconciliation of an OUTCOME_UNKNOWN execution from provider evidence (lookup by the provider idempotency key).
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_reconcile(p_tenant text, p_client text, p_actor text, p_provider text,
  p_execution uuid, p_outcome text, p_provider_reference text, p_committed_count integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; e public.taxguard_accounting_sync_executions; prov text := public.taxguard_accounting_sync_provider(p_provider);
BEGIN
  r := public.taxguard_accounting_sync_reviewer(p_tenant, p_client, p_actor);
  IF p_outcome IS NULL OR p_outcome NOT IN ('COMMITTED','FAILED')
     OR (p_outcome = 'COMMITTED' AND (p_provider_reference IS NULL OR length(p_provider_reference) NOT BETWEEN 1 AND 256 OR p_committed_count IS NULL OR p_committed_count < 0)) THEN
    RAISE EXCEPTION 'ACCOUNTING_SYNC_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO e FROM public.taxguard_accounting_sync_executions WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    AND execution_id = p_execution FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_EXECUTION_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF e.status <> 'OUTCOME_UNKNOWN' THEN RAISE EXCEPTION 'ACCOUNTING_SYNC_EXECUTION_NOT_UNKNOWN' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_accounting_sync_executions SET status = p_outcome, provider_reference = p_provider_reference,
      committed_count = CASE WHEN p_outcome = 'COMMITTED' THEN p_committed_count END,
      error_code = CASE WHEN p_outcome = 'FAILED' THEN 'RECONCILED_NOT_FOUND' END, completed_at = now()
    WHERE execution_id = e.execution_id RETURNING * INTO e;
  UPDATE public.taxguard_accounting_write_authorizations SET status = p_outcome, updated_at = now() WHERE authorization_id = e.authorization_id;
  PERFORM public.taxguard_accounting_sync_audit(p_tenant, p_client, p_actor, r, 'ACCOUNTING_WRITE_RECONCILED',
    jsonb_build_object('executionId', e.execution_id, 'authorizationId', e.authorization_id, 'provider', prov, 'outcome', p_outcome, 'providerReference', p_provider_reference));
  RETURN public.taxguard_accounting_sync_execution_json(e);
END $$;

-- ------------------------------------------------------------------------------------------
-- Status: the owning client or assigned staff; open authorization and its execution (no synthetic counts).
-- ------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_accounting_sync_read_state(p_tenant text, p_client text, p_actor text, p_provider text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a public.taxguard_accounting_write_authorizations; e public.taxguard_accounting_sync_executions; prov text := public.taxguard_accounting_sync_provider(p_provider);
BEGIN
  IF NOT public.taxguard_accounting_sync_client_owner(p_tenant, p_client, p_actor) THEN PERFORM public.taxguard_accounting_sync_staff(p_tenant, p_client, p_actor); END IF;
  SELECT * INTO a FROM public.taxguard_accounting_write_authorizations WHERE tenant_id = p_tenant AND client_id = p_client AND provider = prov
    ORDER BY (status IN ('CLIENT_AUTHORIZED','PREPARED','APPROVED','CONFIRMED','EXECUTING','OUTCOME_UNKNOWN')) DESC, updated_at DESC, authorization_id LIMIT 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('provider', prov, 'authorization', NULL, 'execution', NULL); END IF;
  SELECT * INTO e FROM public.taxguard_accounting_sync_executions WHERE authorization_id = a.authorization_id;
  RETURN jsonb_build_object('provider', prov, 'authorization', public.taxguard_accounting_sync_authorization_json(a),
    'execution', CASE WHEN e.execution_id IS NULL THEN NULL ELSE public.taxguard_accounting_sync_execution_json(e) END);
END $$;

-- ------------------------------------------------------------------------------------------
-- Privileges: helpers are internal; RPCs are service_role only.
-- ------------------------------------------------------------------------------------------
DO $$ DECLARE f record; BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname LIKE 'taxguard\_accounting\_sync\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f.sig);
    IF f.proname IN ('taxguard_accounting_sync_client_authorize','taxguard_accounting_sync_prepare','taxguard_accounting_sync_approve',
        'taxguard_accounting_sync_confirm','taxguard_accounting_sync_cancel','taxguard_accounting_sync_begin_write',
        'taxguard_accounting_sync_finish_write','taxguard_accounting_sync_reconcile','taxguard_accounting_sync_read_state') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    END IF;
  END LOOP;
END $$;
