-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261018030000 (client onboarding), 20261019090000 (authority after waiting) and 20261012270000 (documents).
--
-- Corrections to an approved client profile. Once the practice has approved the onboarding, its record is locked. A client
-- whose name, address, representative or identification number changed had no stored way to say so.
--   * The client who owns the record asks for one change, with a reason. At most one change of each kind is open.
--   * An identification number is its type and LAST FOUR digits, as in the onboarding. A full number is refused, in the
--     reason and the notes as well, and is never stored.
--   * A practice manager or administrator decides, never the person who asked. A new name, representative or number needs a
--     clean identity document of this client that the practice has verified; its version and checksum are kept.
--   * A new name or number is checked against the other clients again, by the rule of the onboarding.
--   * Approval changes the onboarding record and keeps what stood there before. It changes no case, return, consent or
--     signature that already exists.
--   * The audit log names the kind of the change, never a value.

CREATE TABLE IF NOT EXISTS public.taxguard_profile_changes (
  tenant_id VARCHAR(128) NOT NULL,
  change_id UUID NOT NULL DEFAULT gen_random_uuid(),
  client_id VARCHAR(64) NOT NULL,
  field VARCHAR(16) NOT NULL CHECK (field IN ('legalName','address','representative','tin')),
  previous JSONB NOT NULL,
  proposed JSONB NOT NULL CHECK (proposed <> previous),
  reason VARCHAR(1000) NOT NULL CHECK (length(btrim(reason)) >= 10),
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','WITHDRAWN')),
  request_key VARCHAR(80) NOT NULL,
  requested_by VARCHAR(128) NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by VARCHAR(128),
  decided_at TIMESTAMPTZ,
  client_note VARCHAR(500),
  internal_note VARCHAR(1000),
  document_id VARCHAR(128), document_version INTEGER, document_sha256 VARCHAR(64),
  duplicate_decision VARCHAR(24) CHECK (duplicate_decision IN ('NONE_FOUND','OVERRIDE_APPROVED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  PRIMARY KEY (tenant_id, change_id),
  UNIQUE (tenant_id, client_id, requested_by, request_key),
  FOREIGN KEY (tenant_id, client_id) REFERENCES public.taxguard_client_onboarding(tenant_id, client_id) ON DELETE RESTRICT,
  CHECK ((status = 'PENDING') = (decided_at IS NULL)),
  CHECK (status NOT IN ('APPROVED','REJECTED') OR (decided_by IS NOT NULL AND decided_by <> requested_by)),
  CHECK (status <> 'REJECTED' OR client_note IS NOT NULL),
  CHECK (status <> 'APPROVED' OR field = 'address' OR (document_id IS NOT NULL AND document_sha256 IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS taxguard_profile_changes_one_open ON public.taxguard_profile_changes(tenant_id, client_id, field) WHERE status = 'PENDING';
CREATE INDEX IF NOT EXISTS taxguard_profile_changes_queue ON public.taxguard_profile_changes(tenant_id, requested_at) WHERE status = 'PENDING';
ALTER TABLE public.taxguard_profile_changes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_profile_changes FROM PUBLIC, anon, authenticated, service_role;

-- Widened, never narrowed: every existing kind stays valid.
ALTER TABLE public.taxguard_client_notifications DROP CONSTRAINT IF EXISTS taxguard_client_notifications_kind_check;
ALTER TABLE public.taxguard_client_notifications ADD CONSTRAINT taxguard_client_notifications_kind_check CHECK (kind IN
  ('REQUEST_CREATED','REQUEST_REMINDER','REQUEST_FULFILLED','REQUEST_WAIVED','REQUEST_CANCELLED','REPLACEMENT_REQUESTED','DOCUMENT_REJECTED',
   'ONBOARDING_CHANGES_REQUESTED','ONBOARDING_APPROVED','PROFILE_CHANGE_APPROVED','PROFILE_CHANGE_REJECTED'));

-- What was asked never changes, a decision is final, and nothing is removed.
CREATE OR REPLACE FUNCTION public.taxguard_profile_changes_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'PROFILE_CHANGE_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF OLD.status <> 'PENDING' OR NEW.version <> OLD.version + 1
    OR (NEW.tenant_id, NEW.change_id, NEW.client_id, NEW.field, NEW.previous, NEW.proposed, NEW.reason, NEW.request_key, NEW.requested_by, NEW.requested_at)
      IS DISTINCT FROM (OLD.tenant_id, OLD.change_id, OLD.client_id, OLD.field, OLD.previous, OLD.proposed, OLD.reason, OLD.request_key, OLD.requested_by, OLD.requested_at) THEN
    RAISE EXCEPTION 'PROFILE_CHANGE_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_profile_changes_guard ON public.taxguard_profile_changes;
CREATE TRIGGER trg_taxguard_profile_changes_guard BEFORE UPDATE OR DELETE ON public.taxguard_profile_changes FOR EACH ROW EXECUTE FUNCTION public.taxguard_profile_changes_guard();
DROP TRIGGER IF EXISTS trg_taxguard_profile_changes_truncate ON public.taxguard_profile_changes;
CREATE TRIGGER trg_taxguard_profile_changes_truncate BEFORE TRUNCATE ON public.taxguard_profile_changes FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_profile_changes_guard();

-- Free text: trimmed, one line, and without anything that has the form of a full identification number.
CREATE OR REPLACE FUNCTION public.taxguard_profile_change_text(p_value text, p_min integer, p_max integer) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v text := btrim(COALESCE(p_value, ''));
BEGIN
  IF length(v) < p_min OR length(v) > p_max OR v ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'PROFILE_CHANGE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF v ~ '(^|[^0-9])([0-9]{3}[- ][0-9]{2}[- ][0-9]{4}|[0-9]{2}[- ][0-9]{7}|[0-9]{9})([^0-9]|$)' THEN RAISE EXCEPTION 'ONBOARDING_FULL_TIN_REFUSED' USING ERRCODE = 'P0001'; END IF;
  RETURN NULLIF(v, '');
END $$;

-- What the record says now, in the form a change is written in.
CREATE OR REPLACE FUNCTION public.taxguard_profile_change_current(o public.taxguard_client_onboarding, p_field text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE p_field WHEN 'legalName' THEN jsonb_build_object('legalName', o.legal_name)
    WHEN 'address' THEN jsonb_build_object('street', o.street, 'city', o.city, 'state', o.state_code, 'postalCode', o.postal_code)
    WHEN 'representative' THEN jsonb_build_object('repName', o.rep_name, 'repTitle', o.rep_title)
    WHEN 'tin' THEN jsonb_build_object('tinType', o.tin_type, 'tinLast4', o.tin_last4) END $$;

-- The wanted value, complete and checked by the rules of the onboarding. Unknown entries are refused.
CREATE OR REPLACE FUNCTION public.taxguard_profile_change_value(o public.taxguard_client_onboarding, p_field text, p_value jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE wanted jsonb := public.taxguard_profile_change_current(o, p_field); v jsonb; k text;
BEGIN
  IF wanted IS NULL OR p_value IS NULL OR jsonb_typeof(p_value) <> 'object' OR octet_length(p_value::text) > 4096
    OR (p_field = 'representative' AND o.taxpayer_type IS DISTINCT FROM 'entity') THEN RAISE EXCEPTION 'PROFILE_CHANGE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF p_field = 'tin' AND (jsonb_typeof(p_value->'tinLast4') IS DISTINCT FROM 'string' OR (p_value->>'tinLast4') !~ '^[0-9]{4}$') THEN
    RAISE EXCEPTION 'ONBOARDING_FULL_TIN_REFUSED' USING ERRCODE = 'P0001';
  END IF;
  FOR k IN SELECT jsonb_object_keys(p_value) UNION SELECT jsonb_object_keys(wanted) LOOP
    IF NOT wanted ? k OR jsonb_typeof(p_value->k) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'PROFILE_CHANGE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  END LOOP;
  v := CASE p_field
    WHEN 'legalName' THEN jsonb_build_object('legalName', public.taxguard_profile_change_text(p_value->>'legalName', 2, 255))
    WHEN 'address' THEN jsonb_build_object('street', public.taxguard_profile_change_text(p_value->>'street', 3, 255), 'city', public.taxguard_profile_change_text(p_value->>'city', 2, 128),
      'state', upper(btrim(p_value->>'state')), 'postalCode', btrim(p_value->>'postalCode'))
    WHEN 'representative' THEN jsonb_build_object('repName', public.taxguard_profile_change_text(p_value->>'repName', 3, 255), 'repTitle', public.taxguard_profile_change_text(p_value->>'repTitle', 2, 128))
    ELSE jsonb_build_object('tinType', p_value->>'tinType', 'tinLast4', p_value->>'tinLast4') END;
  IF (p_field = 'address' AND (v->>'state' !~ '^[A-Z]{2}$' OR v->>'postalCode' !~ '^[0-9]{5}(-[0-9]{4})?$'))
    OR (p_field = 'tin' AND (v->>'tinType' NOT IN ('SSN','ITIN','EIN') OR v->>'tinLast4' = '0000')) THEN RAISE EXCEPTION 'PROFILE_CHANGE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  RETURN v;
END $$;

-- The client view carries no internal note, no name of a staff member and no document of the decision.
CREATE OR REPLACE FUNCTION public.taxguard_profile_change_json(q public.taxguard_profile_changes, p_staff boolean) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('changeId', q.change_id, 'clientId', q.client_id, 'field', q.field, 'previous', q.previous, 'proposed', q.proposed, 'reason', q.reason,
    'status', q.status, 'requestedAt', q.requested_at, 'decidedAt', q.decided_at, 'clientNote', q.client_note, 'version', q.version)
  || CASE WHEN p_staff THEN jsonb_build_object('requestedBy', q.requested_by, 'decidedBy', q.decided_by, 'internalNote', q.internal_note, 'documentId', q.document_id,
    'documentVersion', q.document_version, 'documentSha256', q.document_sha256, 'duplicateDecision', q.duplicate_decision) ELSE '{}'::jsonb END $$;

CREATE OR REPLACE FUNCTION public.taxguard_profile_change_create(p_tenant text, p_client text, p_actor text, p_key text, p_field text, p_value jsonb, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE o public.taxguard_client_onboarding; q public.taxguard_profile_changes; wanted jsonb; reason text := public.taxguard_profile_change_text(p_reason, 10, 1000);
BEGIN
  IF NOT public.taxguard_onb_client_owner(p_tenant, p_client, p_actor) THEN RAISE EXCEPTION 'ONBOARDING_CLIENT_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF p_key IS NULL OR p_key !~ '^[A-Za-z0-9_.:-]{8,80}$' THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('taxguard:onboarding:' || p_tenant || ':' || p_client));
  -- Authority may have ended while waiting for the lock.
  IF NOT public.taxguard_onb_client_owner(p_tenant, p_client, p_actor) THEN RAISE EXCEPTION 'ONBOARDING_CLIENT_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM public.taxguard_client_onboarding WHERE tenant_id = p_tenant AND client_id = p_client FOR UPDATE;
  IF NOT FOUND OR o.status <> 'APPROVED' THEN RAISE EXCEPTION 'PROFILE_CHANGE_ONBOARDING_OPEN' USING ERRCODE = 'P0001'; END IF;
  wanted := public.taxguard_profile_change_value(o, p_field, p_value);
  SELECT * INTO q FROM public.taxguard_profile_changes WHERE tenant_id = p_tenant AND client_id = p_client AND requested_by = p_actor AND request_key = p_key;
  IF FOUND THEN
    IF (q.field, q.proposed, q.reason) IS DISTINCT FROM (p_field::varchar, wanted, reason::varchar) THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REUSED' USING ERRCODE = 'P0001'; END IF;
    RETURN public.taxguard_profile_change_json(q, false);
  END IF;
  IF wanted = public.taxguard_profile_change_current(o, p_field) THEN RAISE EXCEPTION 'PROFILE_CHANGE_NO_DIFFERENCE' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.taxguard_profile_changes WHERE tenant_id = p_tenant AND client_id = p_client AND field = p_field AND status = 'PENDING') THEN
    RAISE EXCEPTION 'PROFILE_CHANGE_ALREADY_OPEN' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_profile_changes(tenant_id, client_id, field, previous, proposed, reason, request_key, requested_by)
    VALUES (p_tenant, p_client, p_field, public.taxguard_profile_change_current(o, p_field), wanted, reason, p_key, p_actor) RETURNING * INTO q;
  PERFORM public.taxguard_practice_audit(p_tenant, p_client, p_actor, 'client', 'PROFILE_CHANGE_REQUESTED', jsonb_build_object('changeId', q.change_id, 'field', q.field));
  RETURN public.taxguard_profile_change_json(q, false);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_profile_change_withdraw(p_tenant text, p_client text, p_actor text, p_change uuid, p_version integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE q public.taxguard_profile_changes;
BEGIN
  IF NOT public.taxguard_onb_client_owner(p_tenant, p_client, p_actor) THEN RAISE EXCEPTION 'ONBOARDING_CLIENT_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('taxguard:onboarding:' || p_tenant || ':' || p_client));
  IF NOT public.taxguard_onb_client_owner(p_tenant, p_client, p_actor) THEN RAISE EXCEPTION 'ONBOARDING_CLIENT_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO q FROM public.taxguard_profile_changes WHERE tenant_id = p_tenant AND client_id = p_client AND change_id = p_change FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_CHANGE_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF q.status <> 'PENDING' THEN RAISE EXCEPTION 'PROFILE_CHANGE_ALREADY_DECIDED' USING ERRCODE = 'P0001'; END IF;
  IF q.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'PROFILE_CHANGE_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_profile_changes SET status = 'WITHDRAWN', decided_at = now(), version = version + 1 WHERE tenant_id = p_tenant AND change_id = p_change RETURNING * INTO q;
  PERFORM public.taxguard_practice_audit(p_tenant, p_client, p_actor, 'client', 'PROFILE_CHANGE_WITHDRAWN', jsonb_build_object('changeId', q.change_id, 'field', q.field));
  RETURN public.taxguard_profile_change_json(q, false);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_profile_change_list(p_tenant text, p_client text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE staff boolean := NOT public.taxguard_onb_client_owner(p_tenant, p_client, p_actor);
BEGIN
  IF staff THEN PERFORM public.taxguard_practice_client_access(p_tenant, p_client, p_actor, false, false); END IF;
  RETURN (SELECT COALESCE(jsonb_agg(public.taxguard_profile_change_json(q, staff) ORDER BY q.requested_at DESC, q.change_id), '[]'::jsonb)
    FROM (SELECT * FROM public.taxguard_profile_changes WHERE tenant_id = p_tenant AND client_id = p_client ORDER BY requested_at DESC, change_id LIMIT 100) q);
END $$;

-- Open changes of the practice, oldest first, each with the verified identity documents that can support it.
CREATE OR REPLACE FUNCTION public.taxguard_profile_change_queue(p_tenant text, p_actor text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT public.taxguard_practice_is_manager(public.taxguard_practice_actor(p_tenant, p_actor)) THEN RAISE EXCEPTION 'PRACTICE_MANAGER_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  RETURN (SELECT COALESCE(jsonb_agg(public.taxguard_profile_change_json(q, true) || jsonb_build_object('legalName', o.legal_name,
      'identityDocuments', (SELECT COALESCE(jsonb_agg(jsonb_build_object('documentId', d.document_id, 'version', d.version, 'fileName', d.file_name, 'uploadedAt', d.created_at) ORDER BY d.created_at DESC, d.document_id), '[]'::jsonb)
        FROM public.taxguard_documents d WHERE d.tenant_id = q.tenant_id AND d.client_id = q.client_id AND d.category = 'identity' AND d.status = 'VERIFIED' AND d.quarantine_status = 'CLEAN'))
      ORDER BY q.requested_at, q.change_id), '[]'::jsonb)
    FROM (SELECT * FROM public.taxguard_profile_changes WHERE tenant_id = p_tenant AND status = 'PENDING' ORDER BY requested_at, change_id LIMIT 200) q
    JOIN public.taxguard_client_onboarding o ON o.tenant_id = q.tenant_id AND o.client_id = q.client_id);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_profile_change_decide(p_tenant text, p_actor text, p_change uuid, p_version integer, p_decision text,
  p_document text, p_client_note text, p_internal_note text, p_duplicate_override boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE client text; r text; q public.taxguard_profile_changes; o public.taxguard_client_onboarding; d public.taxguard_documents; dups text[] := '{}'; w jsonb; renamed boolean := false;
  shown text := public.taxguard_profile_change_text(p_client_note, 0, 500); note text := public.taxguard_profile_change_text(p_internal_note, 0, 1000); identity_change boolean;
BEGIN
  IF NOT public.taxguard_practice_is_manager(public.taxguard_practice_actor(p_tenant, p_actor)) THEN RAISE EXCEPTION 'PRACTICE_MANAGER_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'PROFILE_CHANGE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT client_id INTO client FROM public.taxguard_profile_changes WHERE tenant_id = p_tenant AND change_id = p_change;
  IF NOT FOUND THEN RAISE EXCEPTION 'PROFILE_CHANGE_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('taxguard:onboarding:' || p_tenant || ':' || client));
  -- Checked after the wait: authority may have ended meanwhile.
  r := public.taxguard_practice_client_access(p_tenant, client, p_actor, true, true);
  SELECT * INTO q FROM public.taxguard_profile_changes WHERE tenant_id = p_tenant AND change_id = p_change FOR UPDATE;
  IF q.status <> 'PENDING' THEN RAISE EXCEPTION 'PROFILE_CHANGE_ALREADY_DECIDED' USING ERRCODE = 'P0001'; END IF;
  IF q.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'PROFILE_CHANGE_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO o FROM public.taxguard_client_onboarding WHERE tenant_id = p_tenant AND client_id = client FOR UPDATE;
  IF p_actor IN (q.requested_by, o.owner_uid) THEN RAISE EXCEPTION 'ONBOARDING_SELF_DECISION' USING ERRCODE = 'P0001'; END IF;
  IF p_decision = 'reject' THEN
    IF length(COALESCE(shown, '')) < 5 THEN RAISE EXCEPTION 'ONBOARDING_REASON_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  ELSE
    IF o.status <> 'APPROVED' OR public.taxguard_profile_change_current(o, q.field) IS DISTINCT FROM q.previous THEN RAISE EXCEPTION 'PROFILE_CHANGE_RECORD_CHANGED' USING ERRCODE = 'P0001'; END IF;
    identity_change := q.field <> 'address';
    IF identity_change THEN
      SELECT * INTO d FROM public.taxguard_documents WHERE tenant_id = p_tenant AND client_id = client AND document_id = p_document AND category = 'identity'
        AND status = 'VERIFIED' AND quarantine_status = 'CLEAN' AND hash ~ '^[0-9a-f]{64}$' ORDER BY version DESC LIMIT 1 FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION 'ONBOARDING_IDENTITY_DOCUMENT_REQUIRED' USING ERRCODE = 'P0001'; END IF;
    END IF;
    w := q.proposed;
    UPDATE public.taxguard_client_onboarding SET
      legal_name = CASE WHEN q.field = 'legalName' THEN w->>'legalName' ELSE legal_name END,
      street = CASE WHEN q.field = 'address' THEN w->>'street' ELSE street END, city = CASE WHEN q.field = 'address' THEN w->>'city' ELSE city END,
      state_code = CASE WHEN q.field = 'address' THEN w->>'state' ELSE state_code END, postal_code = CASE WHEN q.field = 'address' THEN w->>'postalCode' ELSE postal_code END,
      rep_name = CASE WHEN q.field = 'representative' THEN w->>'repName' ELSE rep_name END, rep_title = CASE WHEN q.field = 'representative' THEN w->>'repTitle' ELSE rep_title END,
      tin_type = CASE WHEN q.field = 'tin' THEN w->>'tinType' ELSE tin_type END, tin_last4 = CASE WHEN q.field = 'tin' THEN w->>'tinLast4' ELSE tin_last4 END,
      revision = revision + 1, updated_at = now() WHERE tenant_id = p_tenant AND client_id = client;
    IF q.field IN ('legalName','tin') THEN
      dups := public.taxguard_onb_duplicates(p_tenant, client);
      IF cardinality(dups) > 0 AND (p_duplicate_override IS NOT TRUE OR length(COALESCE(note, '')) < 10) THEN RAISE EXCEPTION 'ONBOARDING_DUPLICATE_REVIEW_REQUIRED' USING ERRCODE = 'P0001'; END IF;
    END IF;
    -- The display name follows only where it was the old legal name. Identity and client must keep the same one.
    IF q.field = 'legalName' THEN
      PERFORM 1 FROM public.taxguard_identities WHERE tenant_id = p_tenant AND uid = o.owner_uid FOR UPDATE;
      UPDATE public.taxguard_clients SET name = w->>'legalName', updated_at = now() WHERE tenant_id = p_tenant AND client_id = client AND name = o.legal_name;
      renamed := FOUND;
      IF renamed THEN
        UPDATE public.taxguard_identities SET user_data = user_data || jsonb_build_object('name', w->>'legalName', 'updatedAt', now()), updated_at = now() WHERE tenant_id = p_tenant AND uid = o.owner_uid;
      END IF;
    END IF;
  END IF;
  UPDATE public.taxguard_profile_changes SET status = CASE p_decision WHEN 'approve' THEN 'APPROVED' ELSE 'REJECTED' END, decided_by = p_actor, decided_at = now(),
    client_note = shown, internal_note = note, document_id = d.document_id, document_version = d.version, document_sha256 = d.hash,
    duplicate_decision = CASE WHEN p_decision = 'approve' AND q.field IN ('legalName','tin') THEN CASE WHEN cardinality(dups) > 0 THEN 'OVERRIDE_APPROVED' ELSE 'NONE_FOUND' END END,
    version = version + 1 WHERE tenant_id = p_tenant AND change_id = p_change RETURNING * INTO q;
  PERFORM public.taxguard_practice_audit(p_tenant, client, p_actor, r, 'PROFILE_CHANGE_' || q.status,
    jsonb_build_object('changeId', q.change_id, 'field', q.field, 'documentId', q.document_id, 'duplicateDecision', q.duplicate_decision, 'displayNameChanged', renamed));
  INSERT INTO public.taxguard_client_notifications(tenant_id, client_id, kind, request_id, title, created_by)
    VALUES (p_tenant, client, 'PROFILE_CHANGE_' || q.status, NULL, CASE q.status WHEN 'APPROVED' THEN 'Your profile change was approved' ELSE 'Your profile change was not approved' END, p_actor);
  RETURN public.taxguard_profile_change_json(q, true);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_profile_changes_guard(), public.taxguard_profile_change_text(text, integer, integer),
  public.taxguard_profile_change_current(public.taxguard_client_onboarding, text), public.taxguard_profile_change_value(public.taxguard_client_onboarding, text, jsonb),
  public.taxguard_profile_change_json(public.taxguard_profile_changes, boolean), public.taxguard_profile_change_create(text, text, text, text, text, jsonb, text),
  public.taxguard_profile_change_withdraw(text, text, text, uuid, integer), public.taxguard_profile_change_list(text, text, text), public.taxguard_profile_change_queue(text, text),
  public.taxguard_profile_change_decide(text, text, uuid, integer, text, text, text, text, boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_profile_change_create(text, text, text, text, text, jsonb, text), public.taxguard_profile_change_withdraw(text, text, text, uuid, integer),
  public.taxguard_profile_change_list(text, text, text), public.taxguard_profile_change_queue(text, text), public.taxguard_profile_change_decide(text, text, uuid, integer, text, text, text, text, boolean) TO service_role;
