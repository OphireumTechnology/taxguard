-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261019080000 (ledger, current definitions), 20261018060000 (document scope of staff) and 20261012270000 (documents).
--
-- Documents that support a ledger entry. An entry could carry a list of document names, but nothing checked that they
-- exist or belong to the client, no page showed them, and an entry that was posted could receive none.
--   * A link names one verified, clean document of the same client with its version and checksum. It changes no entry,
--     no amount and no period.
--   * Only staff who may see both the ledger year and the document can link it.
--   * A link is removed with a reason, by the person who made it or by a reviewer. The row stays.
--   * When the document is replaced or withdrawn later, the link stays and is reported as no longer current.
--   * A new entry can name only documents of its own client.
-- Support is reported, not enforced: whether an entry may post without a document is a decision of the practice.

CREATE TABLE IF NOT EXISTS public.taxguard_ledger_evidence (
  tenant_id VARCHAR(128) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  evidence_id UUID NOT NULL DEFAULT gen_random_uuid(),
  entry_id UUID NOT NULL,
  document_id VARCHAR(128) NOT NULL,
  document_version INTEGER NOT NULL CHECK (document_version > 0),
  document_sha256 VARCHAR(64) NOT NULL CHECK (document_sha256 ~ '^[0-9a-f]{64}$'),
  note VARCHAR(500),
  linked_by VARCHAR(128) NOT NULL,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  removed_by VARCHAR(128), removed_at TIMESTAMPTZ, removal_reason VARCHAR(500),
  PRIMARY KEY (tenant_id, client_id, evidence_id),
  FOREIGN KEY (tenant_id, client_id, entry_id) REFERENCES public.taxguard_ledger_entries(tenant_id, client_id, entry_id) ON DELETE RESTRICT,
  CHECK ((removed_at IS NULL) = (removed_by IS NULL) AND (removed_at IS NULL) = (removal_reason IS NULL)),
  CHECK (removal_reason IS NULL OR length(btrim(removal_reason)) >= 5)
);
CREATE UNIQUE INDEX IF NOT EXISTS taxguard_ledger_evidence_active ON public.taxguard_ledger_evidence(tenant_id, client_id, entry_id, document_id) WHERE removed_at IS NULL;
ALTER TABLE public.taxguard_ledger_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_ledger_evidence FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_evidence_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'LEDGER_EVIDENCE_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF OLD.removed_at IS NOT NULL OR NEW.removed_at IS NULL
    OR (NEW.tenant_id, NEW.client_id, NEW.evidence_id, NEW.entry_id, NEW.document_id, NEW.document_version, NEW.document_sha256, NEW.note, NEW.linked_by, NEW.linked_at)
      IS DISTINCT FROM (OLD.tenant_id, OLD.client_id, OLD.evidence_id, OLD.entry_id, OLD.document_id, OLD.document_version, OLD.document_sha256, OLD.note, OLD.linked_by, OLD.linked_at) THEN
    RAISE EXCEPTION 'LEDGER_EVIDENCE_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_ledger_evidence_guard ON public.taxguard_ledger_evidence;
CREATE TRIGGER trg_taxguard_ledger_evidence_guard BEFORE UPDATE OR DELETE ON public.taxguard_ledger_evidence FOR EACH ROW EXECUTE FUNCTION public.taxguard_ledger_evidence_guard();
DROP TRIGGER IF EXISTS trg_taxguard_ledger_evidence_truncate ON public.taxguard_ledger_evidence;
CREATE TRIGGER trg_taxguard_ledger_evidence_truncate BEFORE TRUNCATE ON public.taxguard_ledger_evidence FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_ledger_evidence_guard();

-- A reversal repeats the names of its original and is left alone, so an old entry can always be reversed.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_entry_documents_guard() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.reversal_of_entry_id IS NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.document_ids) x WHERE jsonb_typeof(x) <> 'string' OR NOT EXISTS (
      SELECT 1 FROM public.taxguard_documents d WHERE d.tenant_id = NEW.tenant_id AND d.client_id = NEW.client_id AND d.document_id = x #>> '{}')) THEN
    RAISE EXCEPTION 'LEDGER_DOCUMENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_ledger_entry_documents ON public.taxguard_ledger_entries;
CREATE TRIGGER trg_taxguard_ledger_entry_documents BEFORE INSERT ON public.taxguard_ledger_entries FOR EACH ROW
  WHEN (NEW.document_ids <> '[]'::jsonb) EXECUTE FUNCTION public.taxguard_ledger_entry_documents_guard();

-- The document scope of staff. A bookkeeper cannot open the document vault, so only bank statements and business records are named to one.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_evidence_visible(p_tenant text, p_client text, p_actor text, p_role text, d public.taxguard_documents) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT public.taxguard_staff_scope(p_tenant, p_client, p_actor, p_role, d.engagement_id, d.tax_year) AND (p_role <> 'bookkeeper' OR COALESCE(d.category IN ('bank_statement','business_records'), false)) $$;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_evidence_link(p_tenant text, p_client text, p_actor text, p_entry uuid, p_document text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text := public.taxguard_ledger_actor(p_tenant, p_client, p_actor); e public.taxguard_ledger_entries; d public.taxguard_documents; x public.taxguard_ledger_evidence;
  note text := NULLIF(btrim(COALESCE(p_note, '')), '');
BEGIN
  IF length(COALESCE(note, '')) > 500 OR note ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'LEDGER_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO e FROM public.taxguard_ledger_entries WHERE tenant_id = p_tenant AND client_id = p_client AND entry_id = p_entry FOR UPDATE;
  -- Checked after the wait for the entry: authority may have ended meanwhile.
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  IF e.entry_id IS NULL OR NOT public.taxguard_ledger_year_scope(p_tenant, p_client, p_actor, r, e.tax_year) THEN RAISE EXCEPTION 'ENTRY_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF e.status NOT IN ('PREPARED','POSTED') THEN RAISE EXCEPTION 'ENTRY_NOT_SUPPORTABLE' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO d FROM public.taxguard_documents WHERE tenant_id = p_tenant AND client_id = p_client AND document_id = p_document AND status = 'VERIFIED'
    AND quarantine_status = 'CLEAN' AND hash ~ '^[0-9a-f]{64}$' ORDER BY version DESC LIMIT 1 FOR SHARE;
  IF NOT FOUND OR NOT public.taxguard_ledger_evidence_visible(p_tenant, p_client, p_actor, r, d) THEN RAISE EXCEPTION 'LEDGER_DOCUMENT_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO x FROM public.taxguard_ledger_evidence WHERE tenant_id = p_tenant AND client_id = p_client AND entry_id = p_entry AND document_id = p_document AND removed_at IS NULL;
  IF FOUND THEN
    IF x.document_version <> d.version THEN RAISE EXCEPTION 'LEDGER_EVIDENCE_OUTDATED' USING ERRCODE = 'P0001'; END IF;
    RETURN jsonb_build_object('evidenceId', x.evidence_id, 'documentVersion', x.document_version, 'replayed', true);
  END IF;
  INSERT INTO public.taxguard_ledger_evidence(tenant_id, client_id, entry_id, document_id, document_version, document_sha256, note, linked_by)
    VALUES (p_tenant, p_client, p_entry, d.document_id, d.version, d.hash, note, p_actor) RETURNING * INTO x;
  PERFORM public.taxguard_ledger_audit(p_tenant, p_client, p_actor, r, 'LEDGER_EVIDENCE_LINKED', jsonb_build_object('entryId', p_entry, 'evidenceId', x.evidence_id, 'documentId', d.document_id, 'version', d.version));
  RETURN jsonb_build_object('evidenceId', x.evidence_id, 'documentVersion', x.document_version, 'replayed', false);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_ledger_evidence_remove(p_tenant text, p_client text, p_actor text, p_evidence uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text := public.taxguard_ledger_actor(p_tenant, p_client, p_actor); x public.taxguard_ledger_evidence; reason text := btrim(COALESCE(p_reason, '')); yr integer;
BEGIN
  IF length(reason) NOT BETWEEN 5 AND 500 OR reason ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'LEDGER_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO x FROM public.taxguard_ledger_evidence WHERE tenant_id = p_tenant AND client_id = p_client AND evidence_id = p_evidence FOR UPDATE;
  r := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
  SELECT tax_year INTO yr FROM public.taxguard_ledger_entries WHERE tenant_id = p_tenant AND client_id = p_client AND entry_id = x.entry_id;
  IF yr IS NULL OR NOT public.taxguard_ledger_year_scope(p_tenant, p_client, p_actor, r, yr) THEN RAISE EXCEPTION 'LEDGER_EVIDENCE_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF x.removed_at IS NOT NULL THEN RAISE EXCEPTION 'LEDGER_EVIDENCE_ALREADY_REMOVED' USING ERRCODE = 'P0001'; END IF;
  IF x.linked_by <> p_actor AND NOT public.taxguard_ledger_is_reviewer(r) THEN RAISE EXCEPTION 'LEDGER_REVIEWER_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_ledger_evidence SET removed_by = p_actor, removed_at = now(), removal_reason = reason WHERE tenant_id = p_tenant AND client_id = p_client AND evidence_id = p_evidence;
  PERFORM public.taxguard_ledger_audit(p_tenant, p_client, p_actor, r, 'LEDGER_EVIDENCE_REMOVED', jsonb_build_object('entryId', x.entry_id, 'evidenceId', p_evidence, 'documentId', x.document_id));
  RETURN jsonb_build_object('evidenceId', p_evidence, 'removed', true);
END $$;

-- Entries of a year with their support, entries without any first. An entry that was reversed, and its reversal, need none.
CREATE OR REPLACE FUNCTION public.taxguard_ledger_evidence_read(p_tenant text, p_client text, p_actor text, p_tax_year integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text := public.taxguard_ledger_actor(p_tenant, p_client, p_actor);
BEGIN
  PERFORM public.taxguard_ledger_year_guard(p_tenant, p_client, p_actor, r, p_tax_year);
  RETURN (WITH links AS (
      SELECT x.entry_id, COALESCE(d.status = 'VERIFIED' AND d.quarantine_status = 'CLEAN' AND d.hash = x.document_sha256, false) AS current,
        jsonb_build_object('evidenceId', x.evidence_id, 'documentId', x.document_id, 'version', x.document_version, 'note', x.note, 'linkedBy', x.linked_by, 'linkedAt', x.linked_at,
          'current', COALESCE(d.status = 'VERIFIED' AND d.quarantine_status = 'CLEAN' AND d.hash = x.document_sha256, false),
          'canRemove', x.linked_by = p_actor OR public.taxguard_ledger_is_reviewer(r),
          'fileName', CASE WHEN public.taxguard_ledger_evidence_visible(p_tenant, p_client, p_actor, r, d) THEN d.file_name END) AS item, x.linked_at
      FROM public.taxguard_ledger_evidence x JOIN public.taxguard_ledger_entries e ON e.tenant_id = x.tenant_id AND e.client_id = x.client_id AND e.entry_id = x.entry_id AND e.tax_year = p_tax_year
      LEFT JOIN public.taxguard_documents d ON d.tenant_id = x.tenant_id AND d.client_id = x.client_id AND d.document_id = x.document_id AND d.version = x.document_version
      WHERE x.tenant_id = p_tenant AND x.client_id = p_client AND x.removed_at IS NULL),
    per_entry AS (
      SELECT e.entry_id, e.entry_number, e.posting_date, e.description, e.total_cents, e.status,
        COALESCE(bool_or(l.current), false) AS supported, COALESCE(jsonb_agg(l.item ORDER BY l.linked_at) FILTER (WHERE l.item IS NOT NULL), '[]'::jsonb) AS evidence
      FROM public.taxguard_ledger_entries e LEFT JOIN links l ON l.entry_id = e.entry_id
      WHERE e.tenant_id = p_tenant AND e.client_id = p_client AND e.tax_year = p_tax_year AND e.status IN ('PREPARED','POSTED') AND e.reversal_of_entry_id IS NULL AND e.reversed_by_entry_id IS NULL
      GROUP BY e.entry_id, e.entry_number, e.posting_date, e.description, e.total_cents, e.status)
    SELECT jsonb_build_object('taxYear', p_tax_year, 'total', (SELECT count(*) FROM per_entry), 'unsupported', (SELECT count(*) FROM per_entry WHERE NOT supported),
      'unsupportedCents', (SELECT COALESCE(sum(total_cents), 0) FROM per_entry WHERE NOT supported),
      'entries', (SELECT COALESCE(jsonb_agg(jsonb_build_object('entryId', s.entry_id, 'entryNumber', s.entry_number, 'postingDate', s.posting_date, 'description', s.description,
          'totalCents', s.total_cents, 'status', s.status, 'supported', s.supported, 'evidence', s.evidence) ORDER BY s.supported, s.posting_date, s.entry_number), '[]'::jsonb)
        FROM (SELECT * FROM per_entry ORDER BY supported, posting_date, entry_number LIMIT 200) s),
      'documents', (SELECT COALESCE(jsonb_agg(jsonb_build_object('documentId', c.document_id, 'version', c.version, 'fileName', c.file_name, 'taxYear', c.tax_year, 'category', c.category) ORDER BY c.tax_year = p_tax_year DESC, c.created_at DESC, c.document_id), '[]'::jsonb)
        FROM (SELECT d.* FROM public.taxguard_documents d WHERE d.tenant_id = p_tenant AND d.client_id = p_client AND d.status = 'VERIFIED' AND d.quarantine_status = 'CLEAN' AND d.hash ~ '^[0-9a-f]{64}$'
          AND public.taxguard_ledger_evidence_visible(p_tenant, p_client, p_actor, r, d) ORDER BY d.tax_year = p_tax_year DESC, d.created_at DESC, d.document_id LIMIT 200) c)));
END $$;

REVOKE ALL ON FUNCTION public.taxguard_ledger_evidence_guard(), public.taxguard_ledger_entry_documents_guard(),
  public.taxguard_ledger_evidence_visible(text, text, text, text, public.taxguard_documents), public.taxguard_ledger_evidence_link(text, text, text, uuid, text, text),
  public.taxguard_ledger_evidence_remove(text, text, text, uuid, text), public.taxguard_ledger_evidence_read(text, text, text, integer) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_ledger_evidence_link(text, text, text, uuid, text, text), public.taxguard_ledger_evidence_remove(text, text, text, uuid, text),
  public.taxguard_ledger_evidence_read(text, text, text, integer) TO service_role;
