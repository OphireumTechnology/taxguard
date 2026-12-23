-- REVIEW ONLY. Canonical Stage 11 evidence review and Stage 12 filing preparation.
-- No transport, signature verification, taxpayer consent collection, or government acceptance is performed.
-- Requires the owner's explicit provider commissioning and RETURN_EXTERNAL_EVIDENCE policy; neither is seeded.
-- Manual evidence is a staff attestation about an external receipt, NOT cryptographic provider verification.
-- Never changes final readiness, portal signature status, or returnUse.
ALTER TABLE public.taxguard_tax_approval_policies DROP CONSTRAINT IF EXISTS taxguard_tax_approval_policies_function_code_v3;
ALTER TABLE public.taxguard_tax_approval_policies DROP CONSTRAINT IF EXISTS taxguard_tax_approval_policies_function_code_v4;
ALTER TABLE public.taxguard_tax_approval_policies ADD CONSTRAINT taxguard_tax_approval_policies_function_code_v4
  CHECK (function_code IN ('RETURN_TEMPLATE_APPROVAL','FORM_RULE_APPROVAL','RETURN_DRAFT_REVIEW','RETURN_QC_REVIEW',
    'RETURN_FINAL_AUTHORIZATION','RETURN_SIGNATURE_RELEASE','RETURN_EXTERNAL_EVIDENCE'));
ALTER TABLE public.taxguard_tax_approval_policies DROP CONSTRAINT IF EXISTS taxguard_tax_approval_policies_external_evidence;
ALTER TABLE public.taxguard_tax_approval_policies ADD CONSTRAINT taxguard_tax_approval_policies_external_evidence
  CHECK (function_code <> 'RETURN_EXTERNAL_EVIDENCE' OR (requires_designation AND requires_case_assignment));

-- Owner-maintained, append-only history. Latest version for each kind is authoritative.
-- An owner can disable a provider by adding a disabled version; no server RPC can commission one.
CREATE TABLE IF NOT EXISTS public.taxguard_external_provider_commissions (
  tenant_id varchar(128) NOT NULL REFERENCES public.taxguard_tenants(id),
  kind text NOT NULL CHECK (kind IN ('SIGNATURE','FILING')),
  config_version integer NOT NULL CHECK (config_version > 0),
  provider_id text NOT NULL CHECK (provider_id ~ '^[A-Za-z0-9_-]{1,80}$'),
  enabled boolean NOT NULL,
  approval_reference text NOT NULL CHECK (length(btrim(approval_reference)) BETWEEN 10 AND 250),
  created_by text NOT NULL CHECK (length(btrim(created_by)) BETWEEN 1 AND 128),
  approved_by text NOT NULL CHECK (length(btrim(approved_by)) BETWEEN 1 AND 128 AND approved_by <> created_by),
  approved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, kind, config_version)
);

CREATE TABLE IF NOT EXISTS public.taxguard_return_external_signature_evidence (
  tenant_id varchar(128) NOT NULL,
  evidence_id uuid NOT NULL DEFAULT gen_random_uuid(),
  package_id uuid NOT NULL,
  provider_id text NOT NULL,
  config_version integer NOT NULL,
  provider_kind text NOT NULL DEFAULT 'SIGNATURE' CHECK (provider_kind = 'SIGNATURE'),
  signer_uid text NOT NULL,
  forms_sha256 char(64) NOT NULL CHECK (forms_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_id text NOT NULL CHECK (receipt_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  receipt_sha256 char(64) NOT NULL CHECK (receipt_sha256 ~ '^[a-f0-9]{64}$'),
  recorded_by text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  authority_basis jsonb NOT NULL,
  session_auth_time bigint NOT NULL,
  PRIMARY KEY (tenant_id, evidence_id),
  UNIQUE (tenant_id, provider_id, receipt_id),
  UNIQUE (tenant_id, evidence_id, package_id, signer_uid),
  -- The package is immutable and cannot be deleted; checked in the locked RPC. Avoid a FK blocking its existing truncate guard.
  FOREIGN KEY (tenant_id, provider_kind, config_version) REFERENCES public.taxguard_external_provider_commissions(tenant_id, kind, config_version)
);
CREATE INDEX IF NOT EXISTS idx_external_evidence_package ON public.taxguard_return_external_signature_evidence(tenant_id, package_id);

CREATE TABLE IF NOT EXISTS public.taxguard_return_external_signature_reviews (
  tenant_id varchar(128) NOT NULL,
  evidence_id uuid NOT NULL,
  package_id uuid NOT NULL,
  signer_uid text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('ATTESTED','REJECTED')),
  reviewed_by text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  review_reference text NOT NULL CHECK (length(btrim(review_reference)) BETWEEN 10 AND 250),
  authority_basis jsonb NOT NULL,
  session_auth_time bigint NOT NULL,
  PRIMARY KEY (tenant_id, evidence_id),
  FOREIGN KEY (tenant_id, evidence_id, package_id, signer_uid)
    REFERENCES public.taxguard_return_external_signature_evidence(tenant_id, evidence_id, package_id, signer_uid)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_external_attested_signer ON public.taxguard_return_external_signature_reviews(tenant_id, package_id, signer_uid) WHERE decision = 'ATTESTED';

CREATE TABLE IF NOT EXISTS public.taxguard_return_filing_preparations (
  tenant_id varchar(128) NOT NULL,
  preparation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  package_id uuid NOT NULL,
  provider_kind text NOT NULL DEFAULT 'FILING' CHECK(provider_kind = 'FILING'),
  config_version integer NOT NULL,
  provider_id text NOT NULL,
  evidence_ids uuid[] NOT NULL CHECK (cardinality(evidence_ids) BETWEEN 1 AND 4 AND array_position(evidence_ids,NULL) IS NULL),
  forms_sha256 char(64) NOT NULL CHECK (forms_sha256 ~ '^[a-f0-9]{64}$'),
  prepared_by text NOT NULL,
  prepared_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  authority_basis jsonb NOT NULL,
  session_auth_time bigint NOT NULL,
  PRIMARY KEY (tenant_id, preparation_id),
  UNIQUE (tenant_id, package_id),
  -- The package is immutable and cannot be deleted; checked in the locked RPC. Avoid a FK blocking its existing truncate guard.
  FOREIGN KEY (tenant_id, provider_kind, config_version) REFERENCES public.taxguard_external_provider_commissions(tenant_id, kind, config_version)
);

CREATE OR REPLACE FUNCTION public.taxguard_external_evidence_immutable() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'TAX_EXTERNAL_HISTORY_IMMUTABLE' USING ERRCODE = 'P0001';
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['taxguard_external_provider_commissions','taxguard_return_external_signature_evidence',
    'taxguard_return_external_signature_reviews','taxguard_return_filing_preparations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated, service_role', t);
    EXECUTE format('DROP TRIGGER IF EXISTS external_no_change ON public.%I', t);
    EXECUTE format('DROP TRIGGER IF EXISTS external_no_truncate ON public.%I', t);
    EXECUTE format('CREATE TRIGGER external_no_change BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.taxguard_external_evidence_immutable()', t);
    EXECUTE format('CREATE TRIGGER external_no_truncate BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_external_evidence_immutable()', t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_external_commission(p_tenant text, p_kind text)
RETURNS public.taxguard_external_provider_commissions
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT * FROM public.taxguard_external_provider_commissions
    WHERE tenant_id = p_tenant AND kind = p_kind ORDER BY config_version DESC LIMIT 1
$$;

-- Public entry points lock the return version before checking scope/current state. No direct table access.
CREATE OR REPLACE FUNCTION public.taxguard_external_current_package(p_tenant text, p_version uuid)
RETURNS public.taxguard_tax_return_signature_packages
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p public.taxguard_tax_return_signature_packages; st jsonb;
BEGIN
  p := public.taxguard_tax_return_signature_live(p_tenant,p_version);
  st := public.taxguard_tax_return_signature_status(p_tenant,p_version);
  IF p.package_id IS NULL OR (st->>'current') IS DISTINCT FROM 'true' OR EXISTS (
    SELECT 1 FROM unnest(p.signer_uids) x WHERE NOT EXISTS (
      SELECT 1 FROM public.taxguard_members m WHERE m.tenant_id = p_tenant AND m.client_id = p.client_id
        AND m.uid = x AND m.role = 'client' AND m.status = 'active'))
  THEN RAISE EXCEPTION 'TAX_EXTERNAL_PACKAGE_STALE' USING ERRCODE = 'P0001'; END IF;
  RETURN p;
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_external_actor(p_tenant text,p_actor text,p_session_hash text,p_version uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE s record; session_ jsonb; auth jsonb;
BEGIN
  SELECT * INTO s FROM public.taxguard_tax_return_final_scope(p_tenant,p_actor,p_version);
  BEGIN
    session_ := public.taxguard_privileged_session(p_tenant,p_actor,p_session_hash,
      ARRAY['accountant','reviewer','senior_reviewer','practice_manager','operations','admin']);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM='STAFF_ADMIN_REQUIRED' THEN RAISE EXCEPTION 'TAX_EXTERNAL_SESSION_REQUIRED' USING ERRCODE='P0001'; END IF;
    RAISE;
  END;
  IF p_actor = (s.v).prepared_by OR p_actor IS NOT DISTINCT FROM (s.c).preparer_uid THEN
    RAISE EXCEPTION 'TAX_EXTERNAL_ACTOR_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  auth := public.taxguard_tax_approval_authority(p_tenant,p_actor,'RETURN_EXTERNAL_EVIDENCE',
    (SELECT jurisdiction_code FROM public.taxguard_tax_return_templates WHERE tenant_id=p_tenant AND template_rule_id=(s.v).template_rule_id),
    s.is_authorizer OR p_actor IS NOT DISTINCT FROM (s.c).reviewer_uid);
  IF (auth->>'authorized') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'TAX_EXTERNAL_ACTOR_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  RETURN jsonb_build_object('authority',auth,'session',session_);
END $$;

-- Strict, bounded JSON input. No signed bytes, credentials, or client PII are accepted.
CREATE OR REPLACE FUNCTION public.taxguard_external_signature_record(p_tenant text,p_actor text,p_session_hash text,p_version uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p public.taxguard_tax_return_signature_packages; c public.taxguard_external_provider_commissions;
  a jsonb; e public.taxguard_return_external_signature_evidence;
BEGIN
  PERFORM 1 FROM public.taxguard_tax_return_versions WHERE tenant_id=p_tenant AND return_version_id=p_version FOR UPDATE;
  a := public.taxguard_external_actor(p_tenant,p_actor,p_session_hash,p_version);
  p := public.taxguard_external_current_package(p_tenant,p_version);
  c := public.taxguard_external_commission(p_tenant,'SIGNATURE');
  IF c.enabled IS DISTINCT FROM true THEN RAISE EXCEPTION 'TAX_EXTERNAL_PROVIDER_DISABLED' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'TAX_EXTERNAL_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_input) x WHERE x NOT IN ('packageId','providerId','configVersion','signerUid','formsSha256','receiptId','receiptSha256'))
    OR jsonb_typeof(p_input->'configVersion') IS DISTINCT FROM 'number'
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['packageId','providerId','signerUid','formsSha256','receiptId','receiptSha256']) x WHERE jsonb_typeof(p_input->x) IS DISTINCT FROM 'string')
    OR p_input->>'packageId' IS DISTINCT FROM p.package_id::text
    OR p_input->>'providerId' IS DISTINCT FROM c.provider_id
    OR p_input->>'configVersion' IS DISTINCT FROM c.config_version::text
    OR NOT (p_input->>'signerUid' = ANY(p.signer_uids))
    OR p_input->>'formsSha256' IS DISTINCT FROM p.forms_sha256::text
    OR coalesce(p_input->>'receiptId','') !~ '^[A-Za-z0-9_.:-]{1,128}$'
    OR coalesce(p_input->>'receiptSha256','') !~ '^[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'TAX_EXTERNAL_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  -- Exact retries are idempotent, conflicting reuse of an external event is refused even across cases.
  INSERT INTO public.taxguard_return_external_signature_evidence(tenant_id,package_id,provider_id,config_version,signer_uid,forms_sha256,receipt_id,receipt_sha256,recorded_by,authority_basis,session_auth_time)
    VALUES(p_tenant,p.package_id,c.provider_id,c.config_version,p_input->>'signerUid',p.forms_sha256,p_input->>'receiptId',p_input->>'receiptSha256',p_actor,a->'authority',(a->'session'->>'authTime')::bigint)
    ON CONFLICT (tenant_id,provider_id,receipt_id) DO NOTHING RETURNING * INTO e;
  IF FOUND THEN
    PERFORM public.taxguard_case_audit(p_tenant,p.client_id,p.case_id,p_actor,a->'session'->>'role',
      'TAX_EXTERNAL_SIGNATURE_EVIDENCE_RECORDED',jsonb_build_object('packageId',p.package_id,'evidenceId',e.evidence_id,'returnVersionId',p_version));
  ELSE
    SELECT * INTO e FROM public.taxguard_return_external_signature_evidence WHERE tenant_id=p_tenant AND provider_id=c.provider_id AND receipt_id=p_input->>'receiptId';
    IF (e.package_id,e.config_version,e.signer_uid,e.forms_sha256,e.receipt_sha256,e.recorded_by)
      IS DISTINCT FROM (p.package_id,c.config_version,p_input->>'signerUid',p.forms_sha256,(p_input->>'receiptSha256')::char(64),p_actor)
    THEN RAISE EXCEPTION 'TAX_EXTERNAL_RECEIPT_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN jsonb_build_object('evidenceId',e.evidence_id,'status','RECORDED_UNVERIFIED','returnUse','BLOCKED');
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_external_signature_review(p_tenant text,p_actor text,p_session_hash text,p_version uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p public.taxguard_tax_return_signature_packages; c public.taxguard_external_provider_commissions;
  a jsonb; e public.taxguard_return_external_signature_evidence; r public.taxguard_return_external_signature_reviews;
BEGIN
  PERFORM 1 FROM public.taxguard_tax_return_versions WHERE tenant_id=p_tenant AND return_version_id=p_version FOR UPDATE;
  a := public.taxguard_external_actor(p_tenant,p_actor,p_session_hash,p_version);
  p := public.taxguard_external_current_package(p_tenant,p_version);
  c := public.taxguard_external_commission(p_tenant,'SIGNATURE');
  IF c.enabled IS DISTINCT FROM true THEN RAISE EXCEPTION 'TAX_EXTERNAL_PROVIDER_DISABLED' USING ERRCODE = 'P0001'; END IF;
  IF jsonb_typeof(p_input) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'TAX_EXTERNAL_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_input) x WHERE x NOT IN ('evidenceId','decision','reviewReference','receiptSha256'))
    OR EXISTS (SELECT 1 FROM unnest(ARRAY['evidenceId','decision','reviewReference','receiptSha256']) x WHERE jsonb_typeof(p_input->x) IS DISTINCT FROM 'string')
    OR coalesce(p_input->>'evidenceId','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
    OR coalesce(p_input->>'decision','') NOT IN ('ATTESTED','REJECTED')
    OR length(btrim(p_input->>'reviewReference')) NOT BETWEEN 10 AND 250
    OR coalesce(p_input->>'receiptSha256','') !~ '^[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'TAX_EXTERNAL_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO e FROM public.taxguard_return_external_signature_evidence WHERE tenant_id=p_tenant AND package_id=p.package_id
    AND evidence_id=(p_input->>'evidenceId')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION 'TAX_EXTERNAL_EVIDENCE_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF e.recorded_by=p_actor THEN RAISE EXCEPTION 'TAX_EXTERNAL_ACTOR_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF (e.provider_id,e.config_version,e.receipt_sha256) IS DISTINCT FROM (c.provider_id,c.config_version,(p_input->>'receiptSha256')::char(64))
    THEN RAISE EXCEPTION 'TAX_EXTERNAL_RECEIPT_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO r FROM public.taxguard_return_external_signature_reviews WHERE tenant_id=p_tenant AND evidence_id=e.evidence_id;
  IF FOUND THEN
    IF (r.reviewed_by,r.decision,r.review_reference) IS DISTINCT FROM (p_actor,p_input->>'decision',p_input->>'reviewReference')
      THEN RAISE EXCEPTION 'TAX_EXTERNAL_REVIEW_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  ELSE
    IF p_input->>'decision'='ATTESTED' AND EXISTS(SELECT 1 FROM public.taxguard_return_external_signature_reviews WHERE tenant_id=p_tenant AND package_id=p.package_id AND signer_uid=e.signer_uid AND decision='ATTESTED')
      THEN RAISE EXCEPTION 'TAX_EXTERNAL_REVIEW_CONFLICT' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO public.taxguard_return_external_signature_reviews(tenant_id,evidence_id,package_id,signer_uid,decision,reviewed_by,review_reference,authority_basis,session_auth_time)
      VALUES(p_tenant,e.evidence_id,p.package_id,e.signer_uid,p_input->>'decision',p_actor,p_input->>'reviewReference',a->'authority',(a->'session'->>'authTime')::bigint)
      RETURNING * INTO r;
    PERFORM public.taxguard_case_audit(p_tenant,p.client_id,p.case_id,p_actor,a->'session'->>'role',
      'TAX_EXTERNAL_SIGNATURE_EVIDENCE_REVIEWED',jsonb_build_object('packageId',p.package_id,'evidenceId',e.evidence_id,'decision',r.decision));
  END IF;
  RETURN jsonb_build_object('evidenceId',e.evidence_id,'status',r.decision,'verification','MANUAL_ATTESTATION_ONLY','returnUse','BLOCKED');
END $$;

-- Current evidence is tied to the current provider commission, current version, consent and all named signers.
CREATE OR REPLACE FUNCTION public.taxguard_external_attested_ids(p_tenant text,p_package uuid,p_provider text,p_config integer)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(array_agg(e.evidence_id ORDER BY e.signer_uid),'{}'::uuid[])
  FROM public.taxguard_return_external_signature_evidence e
    JOIN public.taxguard_return_external_signature_reviews r USING(tenant_id,evidence_id)
  WHERE e.tenant_id=p_tenant AND e.package_id=p_package AND e.provider_id=p_provider AND e.config_version=p_config
    AND r.decision='ATTESTED'
$$;

CREATE OR REPLACE FUNCTION public.taxguard_external_filing_prepare(p_tenant text,p_actor text,p_session_hash text,p_version uuid,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p public.taxguard_tax_return_signature_packages; sig public.taxguard_external_provider_commissions;
  fil public.taxguard_external_provider_commissions; a jsonb; ids uuid[]; f public.taxguard_return_filing_preparations;
BEGIN
  PERFORM 1 FROM public.taxguard_tax_return_versions WHERE tenant_id=p_tenant AND return_version_id=p_version FOR UPDATE;
  a := public.taxguard_external_actor(p_tenant,p_actor,p_session_hash,p_version);
  p := public.taxguard_external_current_package(p_tenant,p_version);
  sig := public.taxguard_external_commission(p_tenant,'SIGNATURE');
  fil := public.taxguard_external_commission(p_tenant,'FILING');
  IF sig.enabled IS DISTINCT FROM true OR fil.enabled IS DISTINCT FROM true THEN RAISE EXCEPTION 'TAX_EXTERNAL_PROVIDER_DISABLED' USING ERRCODE = 'P0001'; END IF;
  IF p_input IS DISTINCT FROM jsonb_build_object('packageId',p.package_id,'providerId',fil.provider_id,'configVersion',fil.config_version,
    'formsSha256',p.forms_sha256,'acknowledgePreparationOnly',true)
    THEN RAISE EXCEPTION 'TAX_EXTERNAL_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  ids := public.taxguard_external_attested_ids(p_tenant,p.package_id,sig.provider_id,sig.config_version);
  IF cardinality(ids) <> cardinality(p.signer_uids) THEN RAISE EXCEPTION 'TAX_EXTERNAL_EVIDENCE_INCOMPLETE' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.taxguard_return_filing_preparations(tenant_id,package_id,config_version,provider_id,evidence_ids,forms_sha256,prepared_by,authority_basis,session_auth_time)
    VALUES(p_tenant,p.package_id,fil.config_version,fil.provider_id,ids,p.forms_sha256,p_actor,a->'authority',(a->'session'->>'authTime')::bigint)
    ON CONFLICT (tenant_id,package_id) DO NOTHING RETURNING * INTO f;
  IF FOUND THEN
    PERFORM public.taxguard_case_audit(p_tenant,p.client_id,p.case_id,p_actor,a->'session'->>'role',
      'TAX_EXTERNAL_FILING_PREPARED',jsonb_build_object('packageId',p.package_id,'preparationId',f.preparation_id,'returnVersionId',p_version));
  ELSE
    SELECT * INTO f FROM public.taxguard_return_filing_preparations WHERE tenant_id=p_tenant AND package_id=p.package_id;
    IF (f.config_version,f.provider_id,f.evidence_ids,f.prepared_by) IS DISTINCT FROM (fil.config_version,fil.provider_id,ids,p_actor)
      THEN RAISE EXCEPTION 'TAX_EXTERNAL_PREPARATION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  END IF;
  RETURN jsonb_build_object('preparationId',f.preparation_id,'status','PREPARED_NOT_TRANSMITTED','signature','NOT_AVAILABLE','filing','NOT_TRANSMITTED','returnUse','BLOCKED');
END $$;

-- Read-only scoped progress. A stale package or provider version can never appear current.
CREATE OR REPLACE FUNCTION public.taxguard_external_return_status(p_tenant text,p_actor text,p_version uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE p public.taxguard_tax_return_signature_packages; sig public.taxguard_external_provider_commissions;
  fil public.taxguard_external_provider_commissions; f public.taxguard_return_filing_preparations;
  ids uuid[]; items jsonb; current_ boolean := true;
BEGIN
  PERFORM public.taxguard_tax_return_final_scope(p_tenant,p_actor,p_version);
  BEGIN p := public.taxguard_external_current_package(p_tenant,p_version);
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'TAX_EXTERNAL_PACKAGE_STALE' THEN RAISE; END IF;
    p := public.taxguard_tax_return_signature_live(p_tenant,p_version); current_ := false;
  END;
  sig := public.taxguard_external_commission(p_tenant,'SIGNATURE');
  fil := public.taxguard_external_commission(p_tenant,'FILING');
  ids := public.taxguard_external_attested_ids(p_tenant,p.package_id,sig.provider_id,sig.config_version);
  SELECT coalesce(jsonb_agg(jsonb_build_object('evidenceId',e.evidence_id,'signerUid',e.signer_uid,'receiptId',e.receipt_id,'receiptSha256',e.receipt_sha256,
    'providerId',e.provider_id,'configVersion',e.config_version,'recordedBy',e.recorded_by,'status',coalesce(r.decision,'RECORDED_UNVERIFIED'),
    'reviewedBy',r.reviewed_by) ORDER BY e.recorded_at,e.evidence_id),'[]'::jsonb) INTO items
    FROM public.taxguard_return_external_signature_evidence e LEFT JOIN public.taxguard_return_external_signature_reviews r USING(tenant_id,evidence_id)
    WHERE e.tenant_id=p_tenant AND e.package_id=p.package_id;
  SELECT * INTO f FROM public.taxguard_return_filing_preparations WHERE tenant_id=p_tenant AND package_id=p.package_id;
  RETURN jsonb_build_object('packageId',p.package_id,'packageCurrent',current_,
    'formsSha256',p.forms_sha256,'requiredSigners',coalesce(cardinality(p.signer_uids),0),
    'attestedSigners',CASE WHEN current_ AND sig.enabled THEN cardinality(ids) ELSE 0 END,
    'signatureProvider',CASE WHEN sig.enabled THEN jsonb_build_object('providerId',sig.provider_id,'configVersion',sig.config_version) ELSE NULL END,
    'filingProvider',CASE WHEN fil.enabled THEN jsonb_build_object('providerId',fil.provider_id,'configVersion',fil.config_version) ELSE NULL END,
    'items',items,'preparationId',f.preparation_id,
    'preparationCurrent',coalesce(current_ AND sig.enabled AND fil.enabled AND f.provider_id=fil.provider_id AND f.config_version=fil.config_version AND f.evidence_ids=ids,false),
    'signature','NOT_AVAILABLE','filing','NOT_TRANSMITTED','returnUse','BLOCKED','verification','MANUAL_ATTESTATION_ONLY');
END $$;

REVOKE ALL ON FUNCTION public.taxguard_external_evidence_immutable(),
  public.taxguard_external_commission(text,text),public.taxguard_external_current_package(text,uuid),
  public.taxguard_external_actor(text,text,text,uuid),public.taxguard_external_attested_ids(text,uuid,text,integer),
  public.taxguard_external_signature_record(text,text,text,uuid,jsonb),public.taxguard_external_signature_review(text,text,text,uuid,jsonb),
  public.taxguard_external_filing_prepare(text,text,text,uuid,jsonb),public.taxguard_external_return_status(text,text,uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_external_signature_record(text,text,text,uuid,jsonb),
  public.taxguard_external_signature_review(text,text,text,uuid,jsonb),public.taxguard_external_filing_prepare(text,text,text,uuid,jsonb),
  public.taxguard_external_return_status(text,text,uuid) TO service_role;
