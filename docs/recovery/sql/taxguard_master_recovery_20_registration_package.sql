-- =============================================================================
-- TAXGUARD MASTER RECOVERY 20.0 — SMALLEST ADDITIVE PRODUCTION REGISTRATION
-- COMMISSIONING PACKAGE (REVIEW ONLY — OPERATOR-APPROVED EXECUTION REQUIRED)
-- =============================================================================
-- Target Supabase Project (Production): yialkjanoxqrlcsbykzc
-- Prerequisite: Core schema (supabase/migrations/20260928000000_taxguard_core_schema.sql)
-- Authoritative Branch: recovery/taxguard-master-20-production-registration
--
-- Scope (Strictly Scoped to Registration, Identity, Session, Onboarding,
-- Diagnostics, Schema Readiness Probe, and Least-Privilege Service-Role Grants):
--   Step 1: Session assurance column (taxguard_sessions.aal) [20261012000000]
--   Step 2: Staff invitations table & member lifecycle columns [20261012010000, 20261012040000]
--   Step 3: Unique tenant/owner index & RPC taxguard_provision_client_identity [20261012060000]
--   Step 4: Durable session RPCs taxguard_create_session & taxguard_revoke_session [20261012080000]
--   Step 5: Non-destructive taxguard_client_id_sequence 'primary' initialization [20261018020000]
--   Step 6: Stage 01 taxguard_client_onboarding table & ownership helper [20261018030000]
--   Step 7: Atomic wrapper RPC taxguard_register_client_with_onboarding [20261203000100]
--   Step 8: Registration foundation tables (taxguard_users, provisions, verifications, dossiers) [20261204074900]
--   Step 9: Least-privilege service_role grants & RLS policies (preserves live taxguard_tenants SELECT) [20261204120000]
--   Step 10: Registration lifecycle diagnostics table (taxguard_registration_attempts) [20261205120000]
--   Step 11: Registration attempt authority hardening (retention, idempotency, transition guard) [20261205180000]
--   Step 12: Read-only catalog probe RPC taxguard_schema_readiness [20261205130000]
--
-- Mandatory Safety Guarantees:
--   * Strictly additive and idempotent (safe to re-run without altering existing rows).
--   * Zero DROP TABLE, zero TRUNCATE, zero DELETE, zero destructive schema alterations.
--   * Never resets, decrements, or reissues taxguard_client_id_sequence values.
--   * Preserves all existing auth.users, clients, permanent client IDs, financial records, and audit history.
--   * Preserves the live-applied narrow grant: GRANT SELECT ON TABLE public.taxguard_tenants TO service_role.
--   * Zero grants to PUBLIC, anon, or authenticated on any identity, session, client, or diagnostics object.
--   * Zero DELETE or TRUNCATE grants to service_role on any table.
--   * Execute AFTER taking a verified, recoverable Supabase database backup.
-- =============================================================================

BEGIN;

SET LOCAL search_path TO public;

-- -----------------------------------------------------------------------------
-- STEP 1: Session assurance level column (from 20261012000000)
-- -----------------------------------------------------------------------------
ALTER TABLE public.taxguard_sessions
  ADD COLUMN IF NOT EXISTS aal VARCHAR(8) NOT NULL DEFAULT 'aal1';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_taxguard_sessions_aal'
  ) THEN
    ALTER TABLE public.taxguard_sessions
      ADD CONSTRAINT chk_taxguard_sessions_aal CHECK (aal IN ('aal1', 'aal2'));
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- STEP 2: Staff invitations table & member lifecycle columns (from 20261012010000 & 20261012040000)
-- Required by taxguard_provision_client_identity (staff-invite collision guard)
-- and taxguard_create_session (mfa_reenrollment_required / status_changed_at checks).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.taxguard_staff_invitations (
  id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(128) NOT NULL REFERENCES public.taxguard_tenants(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(64) NOT NULL,
  legal_first_name VARCHAR(128) NOT NULL,
  legal_last_name VARCHAR(128) NOT NULL,
  token_hash VARCHAR(64) NOT NULL UNIQUE,
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked')),
  expires_at TIMESTAMPTZ NOT NULL,
  invited_by VARCHAR(128) NOT NULL,
  accepted_uid VARCHAR(128),
  accepted_at TIMESTAMPTZ,
  revoked_by VARCHAR(128),
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_taxguard_invitation_role CHECK (role IN ('accountant', 'reviewer', 'senior_reviewer', 'bookkeeper', 'practice_manager', 'operations', 'admin'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_taxguard_pending_staff_invitation
  ON public.taxguard_staff_invitations (tenant_id, lower(email)) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_taxguard_staff_invitations_tenant
  ON public.taxguard_staff_invitations (tenant_id, status, created_at DESC);

ALTER TABLE public.taxguard_staff_invitations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS service_role_all_staff_invitations ON public.taxguard_staff_invitations;
CREATE POLICY service_role_all_staff_invitations ON public.taxguard_staff_invitations
  FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.taxguard_members ADD COLUMN IF NOT EXISTS invited_by VARCHAR(128);
ALTER TABLE public.taxguard_members ADD COLUMN IF NOT EXISTS approved_by VARCHAR(128);
ALTER TABLE public.taxguard_members ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE public.taxguard_members ADD COLUMN IF NOT EXISTS status_reason TEXT;
ALTER TABLE public.taxguard_members ADD COLUMN IF NOT EXISTS status_changed_by VARCHAR(128);
ALTER TABLE public.taxguard_members ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ;
ALTER TABLE public.taxguard_members ADD COLUMN IF NOT EXISTS mfa_reenrollment_required BOOLEAN NOT NULL DEFAULT FALSE;

-- -----------------------------------------------------------------------------
-- STEP 3: Atomic Client Identity Provisioning RPC (from 20261012060000)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.taxguard_clients GROUP BY tenant_id, owner_uid HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'CLIENT_OWNER_DUPLICATES_EXIST';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_taxguard_clients_tenant_owner
  ON public.taxguard_clients(tenant_id, owner_uid);

CREATE OR REPLACE FUNCTION public.taxguard_provision_client_identity(
  p_tenant text, p_uid text, p_email text, p_name text
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  identity_row public.taxguard_identities%ROWTYPE;
  member_row public.taxguard_members%ROWTYPE;
  client_row public.taxguard_clients%ROWTYPE;
  identity_found boolean; member_found boolean; client_found boolean;
  current_counter bigint; sequence_value bigint; remaining bigint;
  suffix_capacity bigint; prefix_capacity bigint; block_capacity bigint;
  prefix_index bigint; suffix_index bigint; prefix_text text; client_id_value text;
  prefix_length integer; suffix_length integer; position integer; user_value jsonb; completion_time timestamptz;
BEGIN
  IF p_tenant IS NULL OR length(p_tenant) NOT BETWEEN 1 AND 128 OR p_tenant <> btrim(p_tenant)
    OR p_tenant ~ '[[:cntrl:]]'
    OR p_uid IS NULL OR length(p_uid) NOT BETWEEN 1 AND 128 OR p_uid <> btrim(p_uid) OR p_uid ~ '[[:cntrl:]]'
    OR p_email IS NULL OR length(p_email) NOT BETWEEN 3 AND 255 OR p_email <> lower(btrim(p_email))
    OR p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' OR p_email ~ '[[:cntrl:]]'
    OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 255 OR p_name <> btrim(p_name) OR p_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'CLIENT_IDENTITY_INPUT_INVALID' USING ERRCODE='P0001';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('taxguard:identity-email:' || p_email));
  PERFORM pg_advisory_xact_lock(hashtext(p_uid));
  PERFORM 1 FROM public.taxguard_tenants WHERE id=p_tenant AND status='active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CLIENT_IDENTITY_INPUT_INVALID' USING ERRCODE='P0001'; END IF;
  SELECT * INTO member_row FROM public.taxguard_members WHERE tenant_id=p_tenant AND uid=p_uid FOR UPDATE;
  member_found := FOUND;
  SELECT * INTO identity_row FROM public.taxguard_identities WHERE uid=p_uid FOR UPDATE;
  identity_found := FOUND;
  SELECT * INTO client_row FROM public.taxguard_clients WHERE tenant_id=p_tenant AND owner_uid=p_uid FOR UPDATE;
  client_found := FOUND;
  IF EXISTS (SELECT 1 FROM public.taxguard_identities WHERE lower(btrim(user_data->>'email'))=p_email AND uid<>p_uid)
    OR EXISTS (SELECT 1 FROM public.taxguard_members WHERE uid=p_uid AND tenant_id<>p_tenant)
    OR EXISTS (SELECT 1 FROM public.taxguard_clients WHERE owner_uid=p_uid AND tenant_id<>p_tenant) THEN
    RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE='P0001';
  END IF;
  IF identity_found OR member_found OR client_found THEN
    IF NOT (identity_found AND member_found AND client_found)
      OR identity_row.tenant_id IS DISTINCT FROM p_tenant
      OR identity_row.user_data->>'id' IS DISTINCT FROM p_uid
      OR identity_row.user_data->>'tenantId' IS DISTINCT FROM p_tenant
      OR identity_row.user_data->>'email' IS DISTINCT FROM p_email
      OR identity_row.user_data->>'role' IS DISTINCT FROM 'client'
      OR identity_row.user_data->>'status' IS DISTINCT FROM 'active'
      OR identity_row.user_data->'isVerified' IS DISTINCT FROM 'true'::jsonb
      OR identity_row.user_data->>'onboardingStatus' IS NULL
      OR identity_row.user_data->>'onboardingStatus' NOT IN ('not_started','in_progress','submitted','approved','completed','NOT_STARTED','IN_PROGRESS','COMPLETED')
      OR identity_row.user_data->>'name' IS NULL
      OR length(btrim(identity_row.user_data->>'name')) NOT BETWEEN 1 AND 255
      OR identity_row.user_data->>'name' ~ '[[:cntrl:]]'
      OR client_row.name IS DISTINCT FROM identity_row.user_data->>'name'
      OR identity_row.user_data->>'clientId' IS DISTINCT FROM client_row.client_id
      OR member_row.role IS DISTINCT FROM 'client' OR member_row.status IS DISTINCT FROM 'active'
      OR member_row.client_id IS DISTINCT FROM client_row.client_id OR client_row.status IS DISTINCT FROM 'active'
      OR client_row.email IS DISTINCT FROM p_email
      OR client_row.client_id !~ '^[A-Z0-9]{3,9}$' OR client_row.client_id ~ '^0+$'
      OR NOT isfinite(identity_row.created_at) THEN
      RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE='P0001';
    END IF;
    IF identity_row.user_data->'onboardingCompletedAt' IS NOT NULL
      AND identity_row.user_data->'onboardingCompletedAt' <> 'null'::jsonb THEN
      IF jsonb_typeof(identity_row.user_data->'onboardingCompletedAt') <> 'string'
        OR identity_row.user_data->>'onboardingCompletedAt' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
        RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE='P0001';
      END IF;
      BEGIN
        completion_time := (identity_row.user_data->>'onboardingCompletedAt')::timestamptz;
        IF NOT isfinite(completion_time) THEN RAISE EXCEPTION 'invalid completion time'; END IF;
      EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE='P0001'; END;
    END IF;
    IF (identity_row.user_data ? 'phone' AND (jsonb_typeof(identity_row.user_data->'phone')<>'string'
      OR length(identity_row.user_data->>'phone')>64 OR identity_row.user_data->>'phone' ~ ('[[:cntrl:]]|['||chr(127)||'-'||chr(159)||']')
      OR identity_row.user_data->>'phone' IS DISTINCT FROM coalesce(client_row.phone,'')))
      OR (identity_row.user_data ? 'companyName' AND (jsonb_typeof(identity_row.user_data->'companyName')<>'string'
      OR length(identity_row.user_data->>'companyName')>255 OR identity_row.user_data->>'companyName' ~ ('[[:cntrl:]]|['||chr(127)||'-'||chr(159)||']'))) THEN
      RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE='P0001';
    END IF;
    user_value := jsonb_build_object('id',p_uid,'tenantId',p_tenant,'email',p_email,
      'name',identity_row.user_data->>'name','role','client','status','active','isVerified',true,
      'onboardingStatus',identity_row.user_data->>'onboardingStatus',
      'onboardingCompletedAt',identity_row.user_data->'onboardingCompletedAt',
      'createdAt',identity_row.created_at,'clientId',client_row.client_id) ||
      CASE WHEN identity_row.user_data ? 'phone' THEN jsonb_build_object('phone',identity_row.user_data->'phone') ELSE '{}'::jsonb END ||
      CASE WHEN identity_row.user_data ? 'companyName' THEN jsonb_build_object('companyName',identity_row.user_data->'companyName') ELSE '{}'::jsonb END;
    RETURN jsonb_build_object('user',user_value,'clientId',client_row.client_id,'resumed',true);
  END IF;
  IF EXISTS (SELECT 1 FROM public.taxguard_staff_invitations WHERE tenant_id=p_tenant AND email=p_email) THEN
    RAISE EXCEPTION 'CLIENT_INVITATION_EXISTS' USING ERRCODE='P0001';
  END IF;
  SELECT current_sequence INTO current_counter FROM public.taxguard_client_id_sequence WHERE id='primary' FOR UPDATE;
  IF NOT FOUND OR current_counter < 0 OR current_counter > 9007199254740990 THEN
    RAISE EXCEPTION 'CLIENT_COUNTER_CORRUPT' USING ERRCODE='P0001';
  END IF;
  UPDATE public.taxguard_client_id_sequence SET current_sequence=current_sequence+1,updated_at=now()
    WHERE id='primary' RETURNING current_sequence INTO sequence_value;
  IF sequence_value <= 999999999 THEN
    client_id_value := CASE WHEN sequence_value<1000 THEN lpad(sequence_value::text,3,'0') ELSE sequence_value::text END;
  ELSE
    remaining := sequence_value-1000000000;
    FOR prefix_length IN 1..9 LOOP
      suffix_length := 9-prefix_length;
      suffix_capacity := power(10::numeric,suffix_length)::bigint;
      prefix_capacity := power(26::numeric,prefix_length)::bigint;
      block_capacity := suffix_capacity*prefix_capacity;
      IF remaining < block_capacity THEN
        prefix_index := remaining/suffix_capacity;
        suffix_index := remaining%suffix_capacity;
        prefix_text := '';
        FOR position IN 1..prefix_length LOOP
          prefix_text := chr(65+(prefix_index%26)::integer)||prefix_text;
          prefix_index := prefix_index/26;
        END LOOP;
        client_id_value := prefix_text || CASE WHEN suffix_length=0 THEN '' ELSE lpad(suffix_index::text,suffix_length,'0') END;
        EXIT;
      END IF;
      remaining := remaining-block_capacity;
    END LOOP;
    IF client_id_value IS NULL THEN RAISE EXCEPTION 'CLIENT_ID_NAMESPACE_EXHAUSTED' USING ERRCODE='P0001'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.taxguard_clients WHERE client_id=client_id_value)
    OR EXISTS (SELECT 1 FROM public.taxguard_members WHERE client_id=client_id_value)
    OR EXISTS (SELECT 1 FROM public.taxguard_identities WHERE user_data->>'clientId'=client_id_value) THEN
    RAISE EXCEPTION 'CLIENT_ID_COLLISION' USING ERRCODE='P0001';
  END IF;
  user_value := jsonb_build_object('id',p_uid,'tenantId',p_tenant,'email',p_email,'name',p_name,
    'role','client','status','active','isVerified',true,'onboardingStatus','NOT_STARTED',
    'onboardingCompletedAt',NULL,'createdAt',now(),'clientId',client_id_value);
  INSERT INTO public.taxguard_identities(uid,tenant_id,user_data) VALUES(p_uid,p_tenant,user_value);
  INSERT INTO public.taxguard_members(tenant_id,uid,role,status,client_id) VALUES(p_tenant,p_uid,'client','active',client_id_value);
  INSERT INTO public.taxguard_clients(tenant_id,client_id,owner_uid,name,email,status) VALUES(p_tenant,client_id_value,p_uid,p_name,p_email,'active');
  UPDATE public.taxguard_client_id_sequence SET last_issued_client_id=client_id_value WHERE id='primary';
  INSERT INTO public.taxguard_audit_log(tenant_id,action,actor_uid,actor_role,metadata)
    VALUES(p_tenant,'CLIENT_IDENTITY_PROVISIONED',p_uid,'client',jsonb_build_object('clientId',client_id_value));
  RETURN jsonb_build_object('user',user_value,'clientId',client_id_value,'resumed',false);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_provision_client_identity(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_provision_client_identity(text,text,text,text) TO service_role;

-- -----------------------------------------------------------------------------
-- STEP 4: Durable Session RPCs (from 20261012080000)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_create_session(
  p_tenant text, p_uid text, p_token_hash text, p_auth_time bigint, p_expires_at bigint, p_aal text, p_verified_factor_count integer
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  member_row public.taxguard_members%ROWTYPE;
  identity_row public.taxguard_identities%ROWTYPE;
  client_row public.taxguard_clients%ROWTYPE;
  now_ms bigint := floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint;
BEGIN
  IF p_tenant IS NULL OR length(p_tenant) NOT BETWEEN 1 AND 128 OR p_tenant ~ '[[:cntrl:]]' OR p_tenant <> btrim(p_tenant) OR
     p_uid IS NULL OR length(p_uid) NOT BETWEEN 1 AND 128 OR p_uid ~ '[[:cntrl:]]' OR p_uid <> btrim(p_uid) OR
     p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' OR
     p_auth_time IS NULL OR p_auth_time <= 0 OR p_auth_time > now_ms / 1000 + 30 OR
     p_expires_at IS NULL OR p_expires_at <= now_ms OR p_expires_at > now_ms + 7230000 OR
     p_aal IS NULL OR p_aal NOT IN ('aal1','aal2') OR
     p_verified_factor_count IS NULL OR p_verified_factor_count < 0 OR p_verified_factor_count > 100 THEN
    RAISE EXCEPTION 'SESSION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.taxguard_tenants WHERE id = p_tenant AND status = 'active' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'SESSION_AUTHORITY_DENIED' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO member_row FROM public.taxguard_members WHERE tenant_id = p_tenant AND uid = p_uid FOR SHARE;
  IF NOT FOUND OR member_row.status IS DISTINCT FROM 'active' OR
     member_row.role IS NULL OR btrim(member_row.role) = '' THEN
    RAISE EXCEPTION 'SESSION_AUTHORITY_DENIED' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO identity_row FROM public.taxguard_identities WHERE tenant_id = p_tenant AND uid = p_uid FOR SHARE;
  IF NOT FOUND OR identity_row.user_data->>'id' IS DISTINCT FROM p_uid OR
     (identity_row.user_data ? 'tenantId' AND identity_row.user_data->>'tenantId' IS DISTINCT FROM p_tenant) OR
     identity_row.user_data->>'role' IS DISTINCT FROM member_row.role OR
     identity_row.user_data->>'status' IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'SESSION_AUTHORITY_DENIED' USING ERRCODE = 'P0001';
  END IF;
  IF member_row.role IN ('client','prospective_client') THEN
    SELECT * INTO client_row FROM public.taxguard_clients
      WHERE tenant_id = p_tenant AND owner_uid = p_uid FOR SHARE;
    IF identity_row.user_data->>'tenantId' IS DISTINCT FROM p_tenant OR NOT FOUND OR client_row.status IS DISTINCT FROM 'active' OR
       member_row.client_id IS DISTINCT FROM client_row.client_id OR
       identity_row.user_data->>'clientId' IS DISTINCT FROM client_row.client_id THEN
      RAISE EXCEPTION 'SESSION_AUTHORITY_DENIED' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF member_row.role NOT IN ('client','prospective_client') THEN
    IF p_verified_factor_count IS NULL OR p_verified_factor_count < 1 THEN
      RAISE EXCEPTION 'STAFF_MFA_ENROLLMENT_REQUIRED' USING ERRCODE = 'P0001';
    END IF;
    IF p_aal <> 'aal2' THEN RAISE EXCEPTION 'STAFF_MFA_REQUIRED' USING ERRCODE = 'P0001'; END IF;
    IF member_row.mfa_reenrollment_required THEN
      RAISE EXCEPTION 'STAFF_MFA_REENROLLMENT_REQUIRED' USING ERRCODE = 'P0001';
    END IF;
    IF member_row.status_changed_at IS NOT NULL AND
       to_timestamp(p_auth_time) <= member_row.status_changed_at THEN
      RAISE EXCEPTION 'STAFF_FRESH_SIGN_IN_REQUIRED' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  INSERT INTO public.taxguard_sessions(tenant_id,uid,session_token_hash,auth_time,expires_at,aal)
    VALUES(p_tenant,p_uid,p_token_hash,p_auth_time,p_expires_at,p_aal)
    ON CONFLICT (session_token_hash) DO NOTHING;
  IF NOT FOUND THEN RAISE EXCEPTION 'SESSION_TOKEN_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.taxguard_audit_log(tenant_id,action,actor_uid,actor_role,metadata)
    VALUES(p_tenant,'SESSION_CREATED',p_uid,member_row.role,
      jsonb_build_object('tokenHashPrefix',left(p_token_hash,8)));
  RETURN jsonb_build_object('created',true);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_create_session(text,text,text,bigint,bigint,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_create_session(text,text,text,bigint,bigint,text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.taxguard_revoke_session(p_tenant text, p_token_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  session_uid text;
  session_row public.taxguard_sessions%ROWTYPE;
  actor_role text := 'unknown';
BEGIN
  IF p_tenant IS NULL OR length(p_tenant) NOT BETWEEN 1 AND 128 OR p_tenant ~ '[[:cntrl:]]' OR
     p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'SESSION_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT uid INTO session_uid FROM public.taxguard_sessions
    WHERE tenant_id = p_tenant AND session_token_hash = p_token_hash AND revoked = false;
  IF NOT FOUND THEN RETURN jsonb_build_object('revoked',false); END IF;
  SELECT role INTO actor_role FROM public.taxguard_members WHERE tenant_id = p_tenant AND uid = session_uid FOR SHARE;
  actor_role := coalesce(nullif(btrim(actor_role),''),'unknown');
  PERFORM 1 FROM public.taxguard_identities WHERE tenant_id = p_tenant AND uid = session_uid FOR SHARE;
  SELECT * INTO session_row FROM public.taxguard_sessions WHERE tenant_id = p_tenant
    AND session_token_hash = p_token_hash AND uid = session_uid FOR UPDATE;
  IF NOT FOUND OR session_row.revoked THEN RETURN jsonb_build_object('revoked',false); END IF;
  UPDATE public.taxguard_sessions SET revoked = true WHERE id = session_row.id AND tenant_id = p_tenant;
  INSERT INTO public.taxguard_audit_log(tenant_id,action,actor_uid,actor_role,metadata)
    VALUES(p_tenant,'SESSION_REVOKED',session_row.uid,actor_role,
      jsonb_build_object('tokenHashPrefix',left(p_token_hash,8)));
  RETURN jsonb_build_object('revoked',true);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_revoke_session(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_revoke_session(text,text) TO service_role;

-- -----------------------------------------------------------------------------
-- STEP 5: Safe Permanent Client ID Sequence Initialization (from 20261018020000)
-- Never resets or decrements any existing counter value; advances forward only
-- if already-issued numeric client IDs exceed current_sequence.
-- -----------------------------------------------------------------------------
INSERT INTO public.taxguard_client_id_sequence(id, current_sequence, last_issued_client_id)
  VALUES ('primary', 0, NULL)
  ON CONFLICT (id) DO NOTHING;

WITH issued AS (
  SELECT client_id::bigint AS n FROM public.taxguard_clients WHERE client_id ~ '^[0-9]{3,9}$'
  UNION ALL SELECT client_id::bigint FROM public.taxguard_members WHERE client_id ~ '^[0-9]{3,9}$'
  UNION ALL SELECT (user_data->>'clientId')::bigint FROM public.taxguard_identities WHERE user_data->>'clientId' ~ '^[0-9]{3,9}$'
)
UPDATE public.taxguard_client_id_sequence s
   SET current_sequence = (SELECT max(n) FROM issued), updated_at = now()
 WHERE s.id = 'primary'
   AND s.current_sequence >= 0
   AND (SELECT max(n) FROM issued) > s.current_sequence;

-- -----------------------------------------------------------------------------
-- STEP 6: Stage 01 Client Onboarding Table & Ownership Helper (from 20261018030000)
-- Required by taxguard_register_client_with_onboarding.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.taxguard_onb_consent_versions (
  tenant_id VARCHAR(128) NOT NULL REFERENCES public.taxguard_tenants(id) ON DELETE RESTRICT,
  version VARCHAR(64) NOT NULL CHECK (version ~ '^[A-Za-z0-9._-]{3,64}$'),
  consent_text TEXT NOT NULL CHECK (length(btrim(consent_text)) BETWEEN 50 AND 20000),
  approved_by VARCHAR(255) NOT NULL CHECK (length(btrim(approved_by)) BETWEEN 3 AND 255),
  approved_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(16) NOT NULL CHECK (status IN ('APPROVED','RETIRED')),
  PRIMARY KEY (tenant_id, version)
);
ALTER TABLE public.taxguard_onb_consent_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_onb_consent_versions FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.taxguard_client_onboarding (
  tenant_id VARCHAR(128) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  owner_uid VARCHAR(128) NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('DRAFT','SUBMITTED','CHANGES_REQUESTED','APPROVED')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  taxpayer_type VARCHAR(16) CHECK (taxpayer_type IN ('individual','entity')),
  legal_name VARCHAR(255),
  street VARCHAR(255), city VARCHAR(128), state_code VARCHAR(2) CHECK (state_code ~ '^[A-Z]{2}$'), postal_code VARCHAR(10) CHECK (postal_code ~ '^[0-9]{5}(-[0-9]{4})?$'),
  rep_name VARCHAR(255), rep_title VARCHAR(128),
  tin_type VARCHAR(8) CHECK (tin_type IN ('SSN','ITIN','EIN')),
  tin_last4 CHAR(4) CHECK (tin_last4 ~ '^[0-9]{4}$' AND tin_last4 <> '0000'),
  consent_version VARCHAR(64), consent_text_sha256 CHAR(64), consent_signer VARCHAR(255), consent_at TIMESTAMPTZ,
  submitted_at TIMESTAMPTZ,
  decided_by VARCHAR(128), decided_at TIMESTAMPTZ,
  client_reason VARCHAR(500),
  internal_note VARCHAR(1000),
  duplicate_decision VARCHAR(24) CHECK (duplicate_decision IN ('NONE_FOUND','OVERRIDE_APPROVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, client_id),
  FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_clients(tenant_id, client_id) ON DELETE RESTRICT,
  CHECK (status = 'DRAFT' OR status = 'CHANGES_REQUESTED' OR (consent_version IS NOT NULL AND consent_at IS NOT NULL AND submitted_at IS NOT NULL)),
  CHECK (status <> 'APPROVED' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL AND duplicate_decision IS NOT NULL)),
  CHECK (status <> 'CHANGES_REQUESTED' OR client_reason IS NOT NULL)
);
ALTER TABLE public.taxguard_client_onboarding ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_client_onboarding FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_onb_client_owner(p_tenant text, p_client text, p_actor text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.taxguard_members m JOIN public.taxguard_clients c ON c.tenant_id = m.tenant_id AND c.client_id = m.client_id
    WHERE m.tenant_id = p_tenant AND m.uid = p_actor AND m.status = 'active' AND m.role IN ('client','prospective_client')
      AND m.client_id = p_client AND c.owner_uid = p_actor AND c.status = 'active') $$;
REVOKE ALL ON FUNCTION public.taxguard_onb_client_owner(text, text, text) FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- STEP 7: Atomic Registration + Onboarding Wrapper RPC (from 20261203000100)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_register_client_with_onboarding(
  p_tenant text, p_uid text, p_email text, p_name text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  result jsonb;
  registered_client text;
BEGIN
  result := public.taxguard_provision_client_identity(p_tenant, p_uid, p_email, p_name);
  registered_client := result->>'clientId';
  IF NOT public.taxguard_onb_client_owner(p_tenant, registered_client, p_uid) THEN
    RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;

  IF upper(coalesce(result->'user'->>'onboardingStatus', '')) NOT IN ('COMPLETED', 'APPROVED')
     AND result->'user'->>'onboardingCompletedAt' IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.taxguard_client_onboarding o
       WHERE o.tenant_id = p_tenant AND o.client_id = registered_client) THEN
    PERFORM pg_advisory_xact_lock(hashtext('taxguard:onboarding:' || p_tenant || ':' || registered_client));
    INSERT INTO public.taxguard_client_onboarding (tenant_id, client_id, owner_uid, status, revision)
      VALUES (p_tenant, registered_client, p_uid, 'DRAFT', 1)
      ON CONFLICT (tenant_id, client_id) DO NOTHING;
  END IF;

  IF EXISTS (SELECT 1 FROM public.taxguard_client_onboarding o
      WHERE o.tenant_id = p_tenant AND o.client_id = registered_client AND o.owner_uid <> p_uid) THEN
    RAISE EXCEPTION 'CLIENT_IDENTITY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.taxguard_register_client_with_onboarding(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_register_client_with_onboarding(text,text,text,text) TO service_role;

-- -----------------------------------------------------------------------------
-- STEP 8: Registration Foundation Tables (from 20261204074900)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.taxguard_users (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_approval', 'suspended', 'revoked', 'invited')),
  password_hash TEXT,
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  totp_secret TEXT,
  supabase_uid TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.taxguard_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_users FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.taxguard_registration_provisions (
  provision_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  user_id TEXT NOT NULL UNIQUE REFERENCES public.taxguard_users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL UNIQUE,
  dossier_id TEXT,
  case_id TEXT,
  idempotency_key TEXT UNIQUE,
  state TEXT NOT NULL DEFAULT 'IDENTITY_CREATED' CHECK (state IN ('IDENTITY_CREATED', 'CLIENT_CREATED', 'DOSSIER_CREATED', 'COMPLETED')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_dispatch_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (email_dispatch_status IN ('PENDING', 'VERIFIED_LOCAL_DEV', 'DISPATCH_UNAVAILABLE', 'SENT')),
  consent_version TEXT NOT NULL DEFAULT 'v2026.1',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.taxguard_registration_provisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_registration_provisions FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.taxguard_identity_verifications (
  verification_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES public.taxguard_users(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('DRIVERS_LICENSE', 'PASSPORT', 'STATE_ID', 'MILITARY_ID')),
  document_last4 VARCHAR(4) NOT NULL,
  issuing_jurisdiction TEXT NOT NULL,
  ssn_itin_last4 VARCHAR(4),
  selfie_attestation BOOLEAN NOT NULL DEFAULT FALSE,
  evidence_sha256 CHAR(64) NOT NULL,
  status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'VERIFIED', 'REQUIRES_RESUBMISSION', 'REJECTED')),
  reviewed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id)
);
ALTER TABLE public.taxguard_identity_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_identity_verifications FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.taxguard_onboarding_dossiers (
  dossier_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  current_step INTEGER NOT NULL DEFAULT 1,
  steps_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  irc_7216_consent BOOLEAN NOT NULL DEFAULT FALSE,
  engagement_signed BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'SUBMITTED', 'APPROVED', 'RETURNED')),
  submitted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tenant_id, client_id)
);
ALTER TABLE public.taxguard_onboarding_dossiers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_onboarding_dossiers FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- STEP 9: Least-Privilege Service-Role Grants & RLS Policies (Registration Subset of 20261204120000)
-- Preserves live-applied narrow GRANT SELECT ON TABLE public.taxguard_tenants TO service_role.
-- -----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO service_role;

-- Tenant lookup & bootstrap (explicitly preserves SELECT already applied live)
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_tenants TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_identities TO service_role;
GRANT SELECT, INSERT ON TABLE public.taxguard_members TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_clients TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_client_id_sequence TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_sessions TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_staff_invitations TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_users TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_registration_provisions TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_identity_verifications TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_onboarding_dossiers TO service_role;

-- Append-only audit log
GRANT INSERT ON TABLE public.taxguard_audit_log TO service_role;
DO $$
BEGIN
  IF to_regclass('public.taxguard_audit_log_event_sequence_seq') IS NOT NULL THEN
    EXECUTE 'GRANT USAGE, SELECT ON SEQUENCE public.taxguard_audit_log_event_sequence_seq TO service_role';
  END IF;
END $$;

-- Ensure RLS is enabled on all core identity/registration/session tables
ALTER TABLE public.taxguard_tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_client_id_sequence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_audit_log ENABLE ROW LEVEL SECURITY;

-- Ensure service_role RLS policies exist on registration foundation tables
DROP POLICY IF EXISTS service_role_all_taxguard_users ON public.taxguard_users;
CREATE POLICY service_role_all_taxguard_users
  ON public.taxguard_users FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_registration_provisions ON public.taxguard_registration_provisions;
CREATE POLICY service_role_all_taxguard_registration_provisions
  ON public.taxguard_registration_provisions FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_identity_verifications ON public.taxguard_identity_verifications;
CREATE POLICY service_role_all_taxguard_identity_verifications
  ON public.taxguard_identity_verifications FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS service_role_all_taxguard_onboarding_dossiers ON public.taxguard_onboarding_dossiers;
CREATE POLICY service_role_all_taxguard_onboarding_dossiers
  ON public.taxguard_onboarding_dossiers FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Strict client-role revocations (Data API lockdown for registration/identity tables)
REVOKE ALL ON TABLE
  public.taxguard_tenants,
  public.taxguard_identities,
  public.taxguard_members,
  public.taxguard_clients,
  public.taxguard_sessions,
  public.taxguard_client_id_sequence,
  public.taxguard_staff_invitations,
  public.taxguard_audit_log,
  public.taxguard_users,
  public.taxguard_registration_provisions,
  public.taxguard_identity_verifications,
  public.taxguard_onboarding_dossiers
FROM PUBLIC, anon, authenticated;

-- Explicitly enforce zero DELETE/TRUNCATE for service_role on identity/registration/session tables
REVOKE DELETE, TRUNCATE ON TABLE
  public.taxguard_tenants,
  public.taxguard_identities,
  public.taxguard_members,
  public.taxguard_clients,
  public.taxguard_sessions,
  public.taxguard_client_id_sequence,
  public.taxguard_staff_invitations,
  public.taxguard_audit_log,
  public.taxguard_users,
  public.taxguard_registration_provisions,
  public.taxguard_identity_verifications,
  public.taxguard_onboarding_dossiers
FROM service_role;

-- -----------------------------------------------------------------------------
-- STEP 10: Registration Lifecycle Diagnostics Table (from 20261205120000)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.taxguard_registration_attempts (
  correlation_id VARCHAR(64) PRIMARY KEY CHECK (correlation_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  tenant_id VARCHAR(128) NOT NULL,
  idempotency_key_hash VARCHAR(80),
  email_hash VARCHAR(80),
  uid_hash VARCHAR(80),
  state VARCHAR(40) NOT NULL CHECK (
    state IN (
      'RECEIVED',
      'VALIDATED',
      'AUTH_PENDING',
      'EMAIL_VERIFICATION_PENDING',
      'IDENTITY_PROVISIONING_PENDING',
      'IDENTITY_PROVISIONED',
      'ONBOARDING_CREATED',
      'COMPLETED',
      'RECOVERY_REQUIRED',
      'FAILED_RETRYABLE',
      'FAILED_TERMINAL'
    )
  ),
  stage VARCHAR(40) NOT NULL CHECK (
    stage IN (
      'VALIDATION',
      'SUPABASE_AUTH',
      'EMAIL_VERIFICATION',
      'SESSION_BRIDGE',
      'IDENTITY_PROVISIONING',
      'ONBOARDING_CREATION',
      'SESSION_CREATION',
      'RECOVERY'
    )
  ),
  provider_error_code VARCHAR(64),
  sql_state VARCHAR(5) CHECK (sql_state IS NULL OR sql_state ~ '^[0-9A-Z]{5}$'),
  failed_db_operation VARCHAR(80),
  transaction_outcome VARCHAR(24) NOT NULL DEFAULT 'NOT_STARTED' CHECK (
    transaction_outcome IN ('NOT_STARTED', 'COMMITTED', 'ROLLED_BACK', 'FAILED')
  ),
  retry_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  provisioning_outcome VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (
    provisioning_outcome IN ('PENDING', 'PROVISIONED', 'RESUMED', 'CONFLICT', 'FAILED', 'NOT_APPLICABLE')
  ),
  email_dispatch_outcome VARCHAR(32) NOT NULL DEFAULT 'NOT_APPLICABLE' CHECK (
    email_dispatch_outcome IN ('PENDING', 'SENT', 'VERIFICATION_REQUIRED', 'DISPATCH_UNAVAILABLE', 'NOT_APPLICABLE')
  ),
  http_status INTEGER CHECK (http_status IS NULL OR (http_status BETWEEN 100 AND 599)),
  public_error_code VARCHAR(64),
  transition_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_tenant_state
  ON public.taxguard_registration_attempts (tenant_id, state, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_email_hash
  ON public.taxguard_registration_attempts (tenant_id, email_hash, updated_at DESC)
  WHERE email_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_uid_hash
  ON public.taxguard_registration_attempts (tenant_id, uid_hash, updated_at DESC)
  WHERE uid_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_taxguard_reg_attempts_idempotency
  ON public.taxguard_registration_attempts (idempotency_key_hash)
  WHERE idempotency_key_hash IS NOT NULL;

ALTER TABLE public.taxguard_registration_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.taxguard_registration_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.taxguard_registration_attempts TO service_role;
REVOKE DELETE, TRUNCATE ON TABLE public.taxguard_registration_attempts FROM service_role;

DROP POLICY IF EXISTS service_role_all_taxguard_registration_attempts ON public.taxguard_registration_attempts;
CREATE POLICY service_role_all_taxguard_registration_attempts
  ON public.taxguard_registration_attempts FOR ALL TO service_role USING (true) WITH CHECK (true);

-- -----------------------------------------------------------------------------
-- STEP 11: Registration Attempt Authority Hardening (from 20261205180000)
-- -----------------------------------------------------------------------------
ALTER TABLE public.taxguard_registration_attempts
  ADD COLUMN IF NOT EXISTS retention_until TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days');

CREATE INDEX IF NOT EXISTS idx_tg_reg_attempts_retention_until
  ON public.taxguard_registration_attempts (retention_until);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tg_reg_attempts_tenant_idempotency_uniq
  ON public.taxguard_registration_attempts (tenant_id, idempotency_key_hash)
  WHERE idempotency_key_hash IS NOT NULL;

CREATE OR REPLACE FUNCTION public.taxguard_registration_attempts_guard_transition()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  allowed BOOLEAN := FALSE;
BEGIN
  IF NEW.correlation_id IS DISTINCT FROM OLD.correlation_id THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_CORRELATION_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_TENANT_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_CREATED_AT_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.updated_at < OLD.updated_at THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_UPDATED_AT_REGRESSION' USING ERRCODE = 'P0001';
  END IF;
  IF NEW.state = OLD.state THEN
    IF OLD.state IN ('COMPLETED', 'FAILED_TERMINAL') THEN
      RAISE EXCEPTION 'REGISTRATION_ATTEMPT_TERMINAL_IMMUTABLE' USING ERRCODE = 'P0001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.state IN ('COMPLETED', 'FAILED_TERMINAL') THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_TERMINAL_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;

  allowed := CASE OLD.state
    WHEN 'RECEIVED' THEN NEW.state IN ('VALIDATED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'VALIDATED' THEN NEW.state IN ('AUTH_PENDING', 'IDENTITY_PROVISIONING_PENDING', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'AUTH_PENDING' THEN NEW.state IN ('EMAIL_VERIFICATION_PENDING', 'IDENTITY_PROVISIONING_PENDING', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'EMAIL_VERIFICATION_PENDING' THEN NEW.state IN ('IDENTITY_PROVISIONING_PENDING', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'IDENTITY_PROVISIONING_PENDING' THEN NEW.state IN ('IDENTITY_PROVISIONED', 'ONBOARDING_CREATED', 'COMPLETED', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'IDENTITY_PROVISIONED' THEN NEW.state IN ('ONBOARDING_CREATED', 'COMPLETED', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'ONBOARDING_CREATED' THEN NEW.state IN ('COMPLETED', 'RECOVERY_REQUIRED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'RECOVERY_REQUIRED' THEN NEW.state IN ('IDENTITY_PROVISIONING_PENDING', 'IDENTITY_PROVISIONED', 'ONBOARDING_CREATED', 'COMPLETED', 'FAILED_RETRYABLE', 'FAILED_TERMINAL')
    WHEN 'FAILED_RETRYABLE' THEN NEW.state IN ('VALIDATED', 'AUTH_PENDING', 'EMAIL_VERIFICATION_PENDING', 'IDENTITY_PROVISIONING_PENDING', 'RECOVERY_REQUIRED', 'FAILED_TERMINAL')
    ELSE FALSE
  END;

  IF NOT allowed THEN
    RAISE EXCEPTION 'REGISTRATION_ATTEMPT_INVALID_TRANSITION:%->%', OLD.state, NEW.state USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tg_reg_attempts_guard_transition ON public.taxguard_registration_attempts;
CREATE TRIGGER trg_tg_reg_attempts_guard_transition
  BEFORE UPDATE ON public.taxguard_registration_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.taxguard_registration_attempts_guard_transition();

REVOKE ALL ON FUNCTION public.taxguard_registration_attempts_guard_transition() FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- STEP 12: Read-Only Catalog Schema Readiness Probe (from 20261205130000)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.taxguard_schema_readiness(
  p_functions text[], p_tables text[], p_migrations text[]
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  fns jsonb := '{}'::jsonb;
  tbls jsonb := '{}'::jsonb;
  migs jsonb := '{}'::jsonb;
  has_history boolean;
  obj text;
  rel oid;
  recorded boolean;
BEGIN
  IF coalesce(cardinality(p_functions), 0) + coalesce(cardinality(p_tables), 0) + coalesce(cardinality(p_migrations), 0) > 400 THEN
    RAISE EXCEPTION 'SCHEMA_PROBE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(coalesce(p_functions, '{}') || coalesce(p_tables, '{}')) n WHERE n IS NULL OR n !~ '^[a-z_][a-z0-9_]{0,62}$')
     OR EXISTS (SELECT 1 FROM unnest(coalesce(p_migrations, '{}')) v WHERE v IS NULL OR v !~ '^[0-9]{14}$') THEN
    RAISE EXCEPTION 'SCHEMA_PROBE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;

  FOREACH obj IN ARRAY coalesce(p_functions, '{}') LOOP
    fns := fns || jsonb_build_object(obj, (
      SELECT jsonb_build_object(
        'exists', count(*) > 0,
        'serviceRoleExecute', coalesce(bool_and(has_function_privilege('service_role', p.oid, 'EXECUTE')), false),
        'clientExecute', coalesce(bool_or(has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')), false))
      FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
      WHERE ns.nspname = 'public' AND p.proname = obj));
  END LOOP;

  FOREACH obj IN ARRAY coalesce(p_tables, '{}') LOOP
    SELECT c.oid INTO rel FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'public' AND c.relname = obj AND c.relkind IN ('r', 'p');
    IF rel IS NULL THEN
      tbls := tbls || jsonb_build_object(obj, jsonb_build_object('exists', false));
    ELSE
      tbls := tbls || jsonb_build_object(obj, (
        SELECT jsonb_build_object('exists', true, 'rowLevelSecurity', c.relrowsecurity,
          'serviceRoleSelect', has_table_privilege('service_role', c.oid, 'SELECT'),
          'serviceRoleInsert', has_table_privilege('service_role', c.oid, 'INSERT'),
          'serviceRoleUpdate', has_table_privilege('service_role', c.oid, 'UPDATE'),
          'clientAccess', has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
                          OR has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE'))
        FROM pg_class c WHERE c.oid = rel));
    END IF;
    rel := NULL;
  END LOOP;

  has_history := to_regclass('supabase_migrations.schema_migrations') IS NOT NULL;
  IF has_history THEN
    FOREACH obj IN ARRAY coalesce(p_migrations, '{}') LOOP
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM supabase_migrations.schema_migrations WHERE version = $1)' INTO recorded USING obj;
      migs := migs || jsonb_build_object(obj, recorded);
    END LOOP;
  END IF;

  RETURN jsonb_build_object('functions', fns, 'tables', tbls, 'migrations', migs, 'history', has_history);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_schema_readiness(text[], text[], text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_schema_readiness(text[], text[], text[]) TO service_role;

COMMIT;
