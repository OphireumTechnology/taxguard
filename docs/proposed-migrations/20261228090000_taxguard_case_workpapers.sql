-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012290000 (book-to-tax), 20261018090000 (case access), 20261019100000 (conclusions), 20261019120000 (returns),
-- 20261226150000 (case file seal) and 20261227130000 (evidence checksum).
--
-- Work papers of a case. Until now only the book-to-tax figures had a stored work paper. What was looked at, what was done
-- and what follows from it could be written down only as a loose note that nobody reviewed.
--   * The live preparer of the case writes a paper: purpose, work done, conclusion, and the reviewed documents or accepted
--     values it rests on. The database stores the version and checksum of each source at that moment.
--   * Nothing is overwritten. A change is a new version, and the one before it stays readable.
--   * The live reviewer of the case, never the writer, approves it or returns it with a note.
--   * If a source was replaced or withdrawn later, the paper is out of date: it can be neither submitted nor approved.
--   * A work paper is no tax fact. It changes no figure, no return and no stage.
-- It also adds one list of everything in a case that waits for a decision, and puts reviewed papers into the case file seal.

CREATE TABLE IF NOT EXISTS public.taxguard_case_workpapers (
  tenant_id VARCHAR(128) NOT NULL,
  workpaper_id UUID NOT NULL DEFAULT gen_random_uuid(),
  case_id VARCHAR(128) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  tax_year INTEGER NOT NULL,
  workpaper_no INTEGER NOT NULL CHECK (workpaper_no > 0),
  version INTEGER NOT NULL CHECK (version > 0),
  supersedes_id UUID,
  title VARCHAR(200) NOT NULL CHECK (length(btrim(title)) >= 3),
  purpose VARCHAR(2000) NOT NULL CHECK (length(btrim(purpose)) >= 10),
  work_done TEXT NOT NULL CHECK (length(btrim(work_done)) BETWEEN 10 AND 20000),
  conclusion VARCHAR(8000) NOT NULL CHECK (length(btrim(conclusion)) >= 10),
  sources JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) <= 50),
  content_sha256 CHAR(64) NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  status VARCHAR(16) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','APPROVED','RETURNED','SUPERSEDED')),
  prepared_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at TIMESTAMPTZ,
  reviewed_by VARCHAR(128),
  reviewed_at TIMESTAMPTZ,
  review_outcome VARCHAR(16) CHECK (review_outcome IN ('APPROVED','RETURNED')),
  review_note VARCHAR(2000),
  PRIMARY KEY (tenant_id, workpaper_id),
  CONSTRAINT uq_taxguard_case_workpaper_version UNIQUE (tenant_id, case_id, workpaper_no, version),
  CONSTRAINT uq_taxguard_case_workpaper_successor UNIQUE (tenant_id, supersedes_id),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, supersedes_id) REFERENCES public.taxguard_case_workpapers(tenant_id, workpaper_id) ON DELETE RESTRICT,
  CHECK ((version = 1) = (supersedes_id IS NULL)),
  CHECK (reviewed_by IS NULL OR reviewed_by <> prepared_by),
  CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL) AND (reviewed_by IS NULL) = (review_outcome IS NULL)),
  CHECK (status NOT IN ('APPROVED','RETURNED') OR review_outcome = status),
  CHECK (status NOT IN ('DRAFT','SUBMITTED') OR reviewed_by IS NULL)
);
ALTER TABLE public.taxguard_case_workpapers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_workpapers FROM PUBLIC, anon, authenticated, service_role;

-- What a version says never changes, and a decision is never taken back; only its state moves forward.
CREATE OR REPLACE FUNCTION public.taxguard_case_workpapers_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE state text[] := ARRAY['status','submitted_at','reviewed_by','reviewed_at','review_outcome','review_note'];
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'WORKPAPER_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF (to_jsonb(NEW) - state) IS DISTINCT FROM (to_jsonb(OLD) - state)
     OR NOT ((OLD.status = 'DRAFT' AND NEW.status IN ('SUBMITTED','SUPERSEDED')) OR (OLD.status = 'SUBMITTED' AND NEW.status IN ('APPROVED','RETURNED'))
       OR (OLD.status IN ('APPROVED','RETURNED') AND NEW.status = 'SUPERSEDED'))
     OR (OLD.reviewed_by IS NOT NULL AND (NEW.reviewed_by, NEW.reviewed_at, NEW.review_outcome, NEW.review_note) IS DISTINCT FROM (OLD.reviewed_by, OLD.reviewed_at, OLD.review_outcome, OLD.review_note)) THEN
    RAISE EXCEPTION 'WORKPAPER_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_case_workpapers_guard ON public.taxguard_case_workpapers;
CREATE TRIGGER trg_taxguard_case_workpapers_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_workpapers FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_workpapers_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_workpapers_truncate ON public.taxguard_case_workpapers;
CREATE TRIGGER trg_taxguard_case_workpapers_truncate BEFORE TRUNCATE ON public.taxguard_case_workpapers FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_workpapers_guard();

-- Internal: the sources that are no longer what they were when the paper was written.
CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_stale(w public.taxguard_case_workpapers, c public.taxguard_cases) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('ref', q.ref, 'reason', COALESCE(q.res->>'unresolved', 'SOURCE_CHANGED')) ORDER BY q.ref COLLATE "C"), '[]'::jsonb)
  FROM (SELECT s->>'ref' AS ref, s->'snapshot' AS snapshot, public.taxguard_tax_evidence_resolve(c, s->>'ref', NULL) AS res FROM jsonb_array_elements(w.sources) s) q
  WHERE q.res ? 'unresolved' OR q.res IS DISTINCT FROM q.snapshot $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_json(w public.taxguard_case_workpapers, c public.taxguard_cases) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('workpaperId', w.workpaper_id, 'caseId', w.case_id, 'taxYear', w.tax_year, 'number', w.workpaper_no, 'version', w.version,
    'supersedesId', w.supersedes_id, 'title', w.title, 'purpose', w.purpose, 'workDone', w.work_done, 'conclusion', w.conclusion, 'status', w.status,
    'contentSha256', w.content_sha256, 'preparedBy', w.prepared_by, 'createdAt', w.created_at, 'submittedAt', w.submitted_at, 'reviewedBy', w.reviewed_by,
    'reviewedAt', w.reviewed_at, 'reviewOutcome', w.review_outcome, 'reviewNote', w.review_note,
    'stale', CASE WHEN w.status = 'SUPERSEDED' THEN '[]'::jsonb ELSE public.taxguard_case_workpaper_stale(w, c) END,
    'sources', COALESCE((SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('ref', s->>'ref', 'documentId', s->'snapshot'->>'documentId', 'documentVersion', s->'snapshot'->'documentVersion',
        'documentSha256', s->'snapshot'->>'documentSha256', 'fieldKey', s->'snapshot'->>'fieldKey', 'value', s->'snapshot'->>'decidedValue',
        'fileName', (SELECT d.file_name FROM public.taxguard_documents d WHERE d.tenant_id = w.tenant_id AND d.client_id = w.client_id
          AND d.document_id = s->'snapshot'->>'documentId' AND d.version = (s->'snapshot'->>'documentVersion')::integer))) ORDER BY n)
      FROM jsonb_array_elements(w.sources) WITH ORDINALITY x(s, n)), '[]'::jsonb)) $$;

-- Internal: finds a paper through the access rule of its case. What is out of reach reads as not found.
CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_scope(p_tenant text, p_actor text, p_workpaper uuid, OUT actor_role text, OUT w public.taxguard_case_workpapers, OUT c public.taxguard_cases)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO w FROM public.taxguard_case_workpapers WHERE tenant_id = p_tenant AND workpaper_id = p_workpaper FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'WORKPAPER_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  BEGIN
    SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, w.case_id, p_actor);
    actor_role := a.actor_role; c := a.c;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM IN ('CASE_NOT_FOUND', 'CASE_INPUT_INVALID') THEN RAISE EXCEPTION 'WORKPAPER_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
    RAISE;
  END;
END $$;

-- Internal: writing needs the live preparer of a case that is still open.
CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_writer(c public.taxguard_cases, p_actor text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_actor IS DISTINCT FROM c.preparer_uid OR NOT public.taxguard_case_slot_live(c.tenant_id, c.client_id, c.engagement_id, c.tax_year, c.preparer_uid, NULL, p_actor) THEN
    RAISE EXCEPTION 'WORKPAPER_PREPARER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF c.status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
END $$;

-- Internal: checks what was sent and gives it with the present version and checksum of every source.
CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_content(c public.taxguard_cases, p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE field text; r jsonb; res jsonb; found jsonb := '[]'::jsonb; refs jsonb;
BEGIN
  IF p_body IS NULL OR jsonb_typeof(p_body) <> 'object' THEN RAISE EXCEPTION 'WORKPAPER_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  FOREACH field IN ARRAY ARRAY['title','purpose','workDone','conclusion'] LOOP
    IF jsonb_typeof(p_body->field) IS DISTINCT FROM 'string' OR length(btrim(p_body->>field)) NOT BETWEEN (CASE field WHEN 'title' THEN 3 ELSE 10 END)
        AND (CASE field WHEN 'title' THEN 200 WHEN 'purpose' THEN 2000 WHEN 'workDone' THEN 20000 ELSE 8000 END) THEN
      RAISE EXCEPTION 'WORKPAPER_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = field;
    END IF;
  END LOOP;
  refs := COALESCE(p_body->'sources', '[]'::jsonb);
  IF jsonb_typeof(refs) <> 'array' THEN RAISE EXCEPTION 'WORKPAPER_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'sources'; END IF;
  IF jsonb_array_length(refs) > 50 OR (SELECT count(DISTINCT x) FROM jsonb_array_elements(refs) x) <> jsonb_array_length(refs) THEN
    RAISE EXCEPTION 'WORKPAPER_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'sources';
  END IF;
  FOR r IN SELECT x FROM jsonb_array_elements(refs) x ORDER BY x::text COLLATE "C" LOOP
    IF jsonb_typeof(r) <> 'string' THEN RAISE EXCEPTION 'WORKPAPER_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'sources'; END IF;
    res := public.taxguard_tax_evidence_resolve(c, r #>> '{}', NULL);
    IF res ? 'unresolved' THEN RAISE EXCEPTION 'WORKPAPER_SOURCE_UNRESOLVED' USING ERRCODE = 'P0001', DETAIL = left(r #>> '{}', 160) || '|' || (res->>'unresolved'); END IF;
    found := found || jsonb_build_object('ref', r #>> '{}', 'snapshot', res);
  END LOOP;
  RETURN jsonb_build_object('title', btrim(p_body->>'title'), 'purpose', btrim(p_body->>'purpose'), 'workDone', btrim(p_body->>'workDone'),
    'conclusion', btrim(p_body->>'conclusion'), 'sources', found);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_create(p_tenant text, p_actor text, p_case text, p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; w public.taxguard_case_workpapers; body jsonb; sha text;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  PERFORM public.taxguard_case_workpaper_writer(c, p_actor);
  body := public.taxguard_case_workpaper_content(c, p_body); sha := encode(sha256(convert_to(body::text, 'UTF8')), 'hex');
  -- One new paper per case at a time, so that numbers have no gap and a request that was sent again is recognised.
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard.case.workpaper|' || p_tenant || '|' || p_case, 0));
  SELECT * INTO w FROM public.taxguard_case_workpapers x WHERE x.tenant_id = p_tenant AND x.case_id = p_case AND x.version = 1 AND x.prepared_by = p_actor
    AND x.status = 'DRAFT' AND x.content_sha256 = sha ORDER BY x.workpaper_no LIMIT 1;
  IF FOUND THEN RETURN public.taxguard_case_workpaper_json(w, c); END IF;
  INSERT INTO public.taxguard_case_workpapers(tenant_id, case_id, client_id, tax_year, workpaper_no, version, title, purpose, work_done, conclusion, sources, content_sha256, prepared_by)
    VALUES (p_tenant, c.case_id, c.client_id, c.tax_year, (SELECT COALESCE(max(x.workpaper_no), 0) + 1 FROM public.taxguard_case_workpapers x WHERE x.tenant_id = p_tenant AND x.case_id = p_case), 1,
      body->>'title', body->>'purpose', body->>'workDone', body->>'conclusion', body->'sources', sha, p_actor) RETURNING * INTO w;
  PERFORM public.taxguard_case_audit(p_tenant, c.client_id, c.case_id, p_actor, a.actor_role, 'WORKPAPER_CREATED',
    jsonb_build_object('workpaperId', w.workpaper_id, 'number', w.workpaper_no, 'version', 1, 'sha256', sha));
  RETURN public.taxguard_case_workpaper_json(w, c);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_revise(p_tenant text, p_actor text, p_workpaper uuid, p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE s record; old public.taxguard_case_workpapers; w public.taxguard_case_workpapers; body jsonb; sha text;
BEGIN
  SELECT * INTO s FROM public.taxguard_case_workpaper_scope(p_tenant, p_actor, p_workpaper); old := s.w;
  PERFORM public.taxguard_case_workpaper_writer(s.c, p_actor);
  body := public.taxguard_case_workpaper_content(s.c, p_body); sha := encode(sha256(convert_to(body::text, 'UTF8')), 'hex');
  -- The same change that was sent again, because its answer was lost, gives the version it already made.
  SELECT * INTO w FROM public.taxguard_case_workpapers x WHERE x.tenant_id = p_tenant AND x.supersedes_id = p_workpaper;
  IF FOUND THEN
    IF w.status = 'DRAFT' AND w.prepared_by = p_actor AND w.content_sha256 = sha THEN RETURN public.taxguard_case_workpaper_json(w, s.c); END IF;
    RAISE EXCEPTION 'WORKPAPER_NOT_REVISABLE' USING ERRCODE = 'P0001';
  END IF;
  IF old.status NOT IN ('DRAFT','RETURNED','APPROVED') THEN RAISE EXCEPTION 'WORKPAPER_NOT_REVISABLE' USING ERRCODE = 'P0001'; END IF;
  IF old.content_sha256 = sha THEN RAISE EXCEPTION 'WORKPAPER_NOT_CHANGED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_case_workpapers SET status = 'SUPERSEDED' WHERE tenant_id = p_tenant AND workpaper_id = p_workpaper;
  INSERT INTO public.taxguard_case_workpapers(tenant_id, case_id, client_id, tax_year, workpaper_no, version, supersedes_id, title, purpose, work_done, conclusion, sources, content_sha256, prepared_by)
    VALUES (p_tenant, old.case_id, old.client_id, old.tax_year, old.workpaper_no, old.version + 1, old.workpaper_id,
      body->>'title', body->>'purpose', body->>'workDone', body->>'conclusion', body->'sources', sha, p_actor) RETURNING * INTO w;
  PERFORM public.taxguard_case_audit(p_tenant, w.client_id, w.case_id, p_actor, s.actor_role, 'WORKPAPER_REVISED',
    jsonb_build_object('workpaperId', w.workpaper_id, 'number', w.workpaper_no, 'version', w.version, 'supersedes', p_workpaper, 'previousStatus', old.status, 'sha256', sha));
  RETURN public.taxguard_case_workpaper_json(w, s.c);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_submit(p_tenant text, p_actor text, p_workpaper uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE s record; w public.taxguard_case_workpapers; stale jsonb;
BEGIN
  SELECT * INTO s FROM public.taxguard_case_workpaper_scope(p_tenant, p_actor, p_workpaper); w := s.w;
  PERFORM public.taxguard_case_workpaper_writer(s.c, p_actor);
  -- A new preparer answers for their own text: they make a new version instead of submitting the words of another person.
  IF w.prepared_by IS DISTINCT FROM p_actor THEN RAISE EXCEPTION 'WORKPAPER_PREPARER_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  IF w.status = 'SUBMITTED' THEN RETURN public.taxguard_case_workpaper_json(w, s.c); END IF;
  IF w.status <> 'DRAFT' THEN RAISE EXCEPTION 'WORKPAPER_NOT_DRAFT' USING ERRCODE = 'P0001'; END IF;
  stale := public.taxguard_case_workpaper_stale(w, s.c);
  IF jsonb_array_length(stale) > 0 THEN RAISE EXCEPTION 'WORKPAPER_STALE' USING ERRCODE = 'P0001', DETAIL = stale::text; END IF;
  UPDATE public.taxguard_case_workpapers SET status = 'SUBMITTED', submitted_at = now() WHERE tenant_id = p_tenant AND workpaper_id = p_workpaper RETURNING * INTO w;
  PERFORM public.taxguard_case_audit(p_tenant, w.client_id, w.case_id, p_actor, s.actor_role, 'WORKPAPER_SUBMITTED',
    jsonb_build_object('workpaperId', w.workpaper_id, 'number', w.workpaper_no, 'version', w.version));
  RETURN public.taxguard_case_workpaper_json(w, s.c);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_review(p_tenant text, p_actor text, p_workpaper uuid, p_decision text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE s record; w public.taxguard_case_workpapers; c public.taxguard_cases; stale jsonb; note text := NULLIF(btrim(COALESCE(p_note, '')), ''); outcome text;
BEGIN
  SELECT * INTO s FROM public.taxguard_case_workpaper_scope(p_tenant, p_actor, p_workpaper); w := s.w; c := s.c;
  IF p_actor IS DISTINCT FROM c.reviewer_uid OR NOT public.taxguard_case_slot_live(p_tenant, c.client_id, c.engagement_id, c.tax_year, NULL, c.reviewer_uid, p_actor) THEN
    RAISE EXCEPTION 'WORKPAPER_REVIEWER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF p_actor = w.prepared_by THEN RAISE EXCEPTION 'MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001'; END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve','return') OR length(COALESCE(note, '')) > 2000 OR (p_decision = 'return' AND length(COALESCE(note, '')) < 10) THEN
    RAISE EXCEPTION 'WORKPAPER_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  outcome := CASE p_decision WHEN 'approve' THEN 'APPROVED' ELSE 'RETURNED' END;
  IF w.status = outcome AND w.reviewed_by = p_actor AND w.review_note IS NOT DISTINCT FROM note THEN RETURN public.taxguard_case_workpaper_json(w, c); END IF;
  IF w.status <> 'SUBMITTED' THEN RAISE EXCEPTION 'WORKPAPER_NOT_SUBMITTED' USING ERRCODE = 'P0001'; END IF;
  IF c.status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  IF outcome = 'APPROVED' THEN
    stale := public.taxguard_case_workpaper_stale(w, c);
    IF jsonb_array_length(stale) > 0 THEN RAISE EXCEPTION 'WORKPAPER_STALE' USING ERRCODE = 'P0001', DETAIL = stale::text; END IF;
  END IF;
  UPDATE public.taxguard_case_workpapers SET status = outcome, review_outcome = outcome, reviewed_by = p_actor, reviewed_at = now(), review_note = note
    WHERE tenant_id = p_tenant AND workpaper_id = p_workpaper RETURNING * INTO w;
  PERFORM public.taxguard_case_audit(p_tenant, w.client_id, w.case_id, p_actor, s.actor_role, 'WORKPAPER_' || outcome,
    jsonb_build_object('workpaperId', w.workpaper_id, 'number', w.workpaper_no, 'version', w.version, 'sha256', w.content_sha256));
  RETURN public.taxguard_case_workpaper_json(w, c);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_workpaper_list(p_tenant text, p_actor text, p_case text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN COALESCE((SELECT jsonb_agg(public.taxguard_case_workpaper_json(w, a.c) ORDER BY w.workpaper_no, w.version DESC)
    FROM public.taxguard_case_workpapers w WHERE w.tenant_id = p_tenant AND w.case_id = p_case), '[]'::jsonb);
END $$;

-- Everything in this case that waits for a decision, oldest first. It decides nothing itself: each kind keeps its own
-- rules, and canDecide only says whether this person is the live reviewer of the case and did not prepare the item.
CREATE OR REPLACE FUNCTION public.taxguard_case_review_queue(p_tenant text, p_actor text, p_case text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; live boolean;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  live := p_actor IS NOT DISTINCT FROM c.reviewer_uid AND public.taxguard_case_slot_live(p_tenant, c.client_id, c.engagement_id, c.tax_year, NULL, c.reviewer_uid, p_actor);
  RETURN jsonb_build_object('caseId', c.case_id, 'reviewer', live, 'waiting', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('kind', q.kind, 'id', q.id, 'title', left(q.title, 200), 'preparedBy', q.by, 'since', q.since, 'canDecide', live AND q.by IS DISTINCT FROM p_actor)
        ORDER BY q.since, q.kind, q.id) FROM (
      SELECT 'WORKPAPER' AS kind, workpaper_id::text AS id, 'WP-' || workpaper_no || ' ' || title AS title, prepared_by AS by, COALESCE(submitted_at, created_at) AS since
        FROM public.taxguard_case_workpapers WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED'
      UNION ALL SELECT 'CALCULATION', run_id::text, 'Calculation ' || left(run_id::text, 8), requested_by, created_at
        FROM public.taxguard_tax_calc_runs WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'COMPUTED'
      UNION ALL SELECT 'RESEARCH', memo_id::text, question, prepared_by, created_at
        FROM public.taxguard_tax_research_memos WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED'
      UNION ALL SELECT 'CONCLUSION', conclusion_id::text, statement, prepared_by, COALESCE(submitted_at, created_at)
        FROM public.taxguard_tax_conclusions WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'READY_FOR_REVIEW'
      UNION ALL SELECT 'RETURN_VERSION', return_version_id::text, 'Draft return version ' || version, prepared_by, COALESCE(submitted_at, created_at)
        FROM public.taxguard_tax_return_versions WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED'
      UNION ALL SELECT 'BOOK_TO_TAX', workpaper_id::text, 'Book-to-tax figures ' || return_family, generated_by, created_at
        FROM public.taxguard_b2t_workpapers WHERE tenant_id = p_tenant AND client_id = c.client_id AND case_id = p_case AND status = 'DRAFT') q), '[]'::jsonb));
END $$;

-- Current definition: 20261226150000. Added: the reviewed versions of the case's own work papers.
CREATE OR REPLACE FUNCTION public.taxguard_case_file_contents(p_tenant text, p_client text, p_case text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'id', id, 'version', version, 'sha256', sha) ORDER BY kind, id COLLATE "C", version), '[]'::jsonb) FROM (
    SELECT 'DOCUMENT' AS kind, document_id::text AS id, version, hash::text AS sha FROM public.taxguard_documents
      WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case AND quarantine_status = 'CLEAN'
    UNION ALL SELECT 'WORKPAPER', workpaper_id::text, 1, snapshot_sha256::text FROM public.taxguard_b2t_workpapers WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case
    UNION ALL SELECT 'CASE_WORKPAPER', workpaper_id::text, version, content_sha256::text FROM public.taxguard_case_workpapers WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case AND reviewed_by IS NOT NULL
    UNION ALL SELECT 'RETURN_VERSION', return_version_id::text, version, forms_sha256::text FROM public.taxguard_tax_return_versions WHERE tenant_id = p_tenant AND case_id = p_case) f $$;

REVOKE ALL ON FUNCTION public.taxguard_case_workpapers_guard(), public.taxguard_case_workpaper_stale(public.taxguard_case_workpapers, public.taxguard_cases),
  public.taxguard_case_workpaper_json(public.taxguard_case_workpapers, public.taxguard_cases), public.taxguard_case_workpaper_scope(text, text, uuid),
  public.taxguard_case_workpaper_writer(public.taxguard_cases, text), public.taxguard_case_workpaper_content(public.taxguard_cases, jsonb),
  public.taxguard_case_workpaper_create(text, text, text, jsonb), public.taxguard_case_workpaper_revise(text, text, uuid, jsonb), public.taxguard_case_workpaper_submit(text, text, uuid),
  public.taxguard_case_workpaper_review(text, text, uuid, text, text), public.taxguard_case_workpaper_list(text, text, text), public.taxguard_case_review_queue(text, text, text),
  public.taxguard_case_file_contents(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_case_workpaper_create(text, text, text, jsonb), public.taxguard_case_workpaper_revise(text, text, uuid, jsonb), public.taxguard_case_workpaper_submit(text, text, uuid),
  public.taxguard_case_workpaper_review(text, text, uuid, text, text), public.taxguard_case_workpaper_list(text, text, text), public.taxguard_case_review_queue(text, text, text) TO service_role;
