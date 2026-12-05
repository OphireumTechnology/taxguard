-- TAXGUARD MASTER RECOVERY 22.0: additive registration-only onboarding bridge.
-- Extracted WITHOUT modifying schema definitions from canonical Recovery 20.0 Steps 6-7.
-- Keeps the larger Stage 01 professional approval workflow disabled until its upstream
-- ledger, practice, vault, consent, notification and case workflow migrations are commissioned.
-- This migration creates only the canonical consent/onboarding tables, RLS boundary,
-- owner scope check and the service_role-only atomic registration wrapper.
-- It never resets the permanent client ID sequence, provisions staff, seeds approved
-- consent, alters financial records or enables unapproved professional actions.
-- Applied after canonical atomic client identity and session functions are verified.
DO $$ BEGIN
  IF to_regprocedure('public.taxguard_provision_client_identity(text,text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'RECOVERY22_ATOMIC_IDENTITY_PREREQUISITE_MISSING';
  END IF;
  IF to_regclass('public.taxguard_clients') IS NULL OR to_regclass('public.taxguard_members') IS NULL THEN
    RAISE EXCEPTION 'RECOVERY22_CANONICAL_CLIENT_TABLES_MISSING';
  END IF;
END $$;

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
