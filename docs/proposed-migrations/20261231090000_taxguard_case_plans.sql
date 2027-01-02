-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012330000 (tax engine), 20261018090000 (case access), 20261018190000 (evidence of a calculation) and
-- 20261228090000 (work papers, review list, case file) and 20261224130000 (stored ledger reports).
--
-- Tax planning of a case (stage 8). Until now the reviewer confirmed that planning was written down, but there was no place
-- to write it. A plan starts from one stored calculation of the case and shows what the same approved rules give if some
-- facts were different.
--   * The live preparer of the case writes it. The server calculates every scenario; this function checks that the case, the
--     calculation, the rules and the facts belong together.
--   * Projections stand only in this table. They are no calculation run, no conclusion and no figure of a return.
--   * The live reviewer of the case, never the writer, approves it or returns it with a note. It can be approved only while
--     its calculation is approved, the rules are approved and the evidence is unchanged.
--   * Nothing is overwritten. Another idea is another plan; the writer can withdraw one that nobody has decided.
--   * It is internal work. No function gives a plan to a client, because the policy for advice is an open decision of the owner.

CREATE TABLE IF NOT EXISTS public.taxguard_case_plans (
  tenant_id VARCHAR(128) NOT NULL,
  plan_id UUID NOT NULL DEFAULT gen_random_uuid(),
  plan_no INTEGER NOT NULL CHECK (plan_no > 0),
  case_id VARCHAR(128) NOT NULL,
  client_id VARCHAR(64) NOT NULL,
  tax_year INTEGER NOT NULL,
  title VARCHAR(200) NOT NULL CHECK (length(btrim(title)) >= 3),
  question VARCHAR(2000) NOT NULL CHECK (length(btrim(question)) >= 10),
  assessment VARCHAR(8000) NOT NULL CHECK (length(btrim(assessment)) >= 10),
  baseline_run_id UUID NOT NULL,
  rule_set_id UUID NOT NULL,
  rule_set_sha256 CHAR(64) NOT NULL,
  engine_version VARCHAR(40) NOT NULL,
  baseline_outputs JSONB NOT NULL,
  scenarios JSONB NOT NULL CHECK (jsonb_typeof(scenarios) = 'array' AND jsonb_array_length(scenarios) BETWEEN 1 AND 6),
  synthetic BOOLEAN NOT NULL,
  content_sha256 CHAR(64) NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  status VARCHAR(16) NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED','APPROVED','RETURNED','WITHDRAWN')),
  prepared_by VARCHAR(128) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by VARCHAR(128),
  reviewed_at TIMESTAMPTZ,
  review_note VARCHAR(2000),
  PRIMARY KEY (tenant_id, plan_id),
  CONSTRAINT uq_taxguard_case_plan_no UNIQUE (tenant_id, case_id, plan_no),
  FOREIGN KEY (tenant_id, case_id) REFERENCES public.taxguard_cases(tenant_id, case_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, baseline_run_id) REFERENCES public.taxguard_tax_calc_runs(tenant_id, run_id) ON DELETE RESTRICT,
  CHECK (reviewed_by IS NULL OR reviewed_by <> prepared_by),
  CHECK ((reviewed_by IS NULL) = (reviewed_at IS NULL)),
  CHECK ((status IN ('APPROVED','RETURNED')) = (reviewed_by IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_taxguard_case_plans_baseline ON public.taxguard_case_plans (tenant_id, baseline_run_id);
ALTER TABLE public.taxguard_case_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_case_plans FROM PUBLIC, anon, authenticated, service_role;

-- What a plan says never changes, and a decision is final.
CREATE OR REPLACE FUNCTION public.taxguard_case_plans_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE state text[] := ARRAY['status','reviewed_by','reviewed_at','review_note'];
BEGIN
  IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'PLAN_IMMUTABLE' USING ERRCODE = 'P0001'; END IF;
  IF (to_jsonb(NEW) - state) IS DISTINCT FROM (to_jsonb(OLD) - state) OR OLD.status <> 'SUBMITTED' OR NEW.status = 'SUBMITTED' THEN
    RAISE EXCEPTION 'PLAN_IMMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_taxguard_case_plans_guard ON public.taxguard_case_plans;
CREATE TRIGGER trg_taxguard_case_plans_guard BEFORE UPDATE OR DELETE ON public.taxguard_case_plans FOR EACH ROW EXECUTE FUNCTION public.taxguard_case_plans_guard();
DROP TRIGGER IF EXISTS trg_taxguard_case_plans_truncate ON public.taxguard_case_plans;
CREATE TRIGGER trg_taxguard_case_plans_truncate BEFORE TRUNCATE ON public.taxguard_case_plans FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_case_plans_guard();

-- Internal: why the ground of a plan no longer holds. Empty means that it holds.
CREATE OR REPLACE FUNCTION public.taxguard_case_plan_stale(p public.taxguard_case_plans, c public.taxguard_cases) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(reason ORDER BY reason), '[]'::jsonb) FROM (
    SELECT 'BASELINE_REJECTED' AS reason FROM public.taxguard_tax_calc_runs r WHERE r.tenant_id = p.tenant_id AND r.run_id = p.baseline_run_id AND r.status = 'REVIEW_REJECTED'
    UNION ALL SELECT 'EVIDENCE_CHANGED' FROM public.taxguard_tax_calc_runs r WHERE r.tenant_id = p.tenant_id AND r.run_id = p.baseline_run_id
      AND public.taxguard_tax_unresolved_citations(public.taxguard_tax_run_citations(c, r.inputs)) IS NOT NULL
    UNION ALL SELECT 'RULES_NOT_APPROVED' FROM public.taxguard_tax_rule_sets s WHERE s.tenant_id = p.tenant_id AND s.rule_set_id = p.rule_set_id
      AND (s.status <> 'APPROVED' OR s.content_sha256 <> p.rule_set_sha256)) q $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_plan_json(p public.taxguard_case_plans, c public.taxguard_cases) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('planId', p.plan_id, 'number', p.plan_no, 'caseId', p.case_id, 'taxYear', p.tax_year, 'title', p.title, 'question', p.question,
    'assessment', p.assessment, 'baselineRunId', p.baseline_run_id, 'baselineStatus', (SELECT r.status FROM public.taxguard_tax_calc_runs r WHERE r.tenant_id = p.tenant_id AND r.run_id = p.baseline_run_id),
    'ruleSetId', p.rule_set_id, 'baselineOutputs', p.baseline_outputs, 'scenarios', p.scenarios, 'synthetic', p.synthetic, 'contentSha256', p.content_sha256,
    'status', p.status, 'preparedBy', p.prepared_by, 'createdAt', p.created_at, 'reviewedBy', p.reviewed_by, 'reviewedAt', p.reviewed_at, 'reviewNote', p.review_note,
    'stale', CASE WHEN p.status = 'WITHDRAWN' THEN '[]'::jsonb ELSE public.taxguard_case_plan_stale(p, c) END, 'returnUse', 'BLOCKED') $$;

-- Internal: finds a plan through the access rule of its case. What is out of reach reads as not found.
CREATE OR REPLACE FUNCTION public.taxguard_case_plan_scope(p_tenant text, p_actor text, p_plan uuid, OUT actor_role text, OUT p public.taxguard_case_plans, OUT c public.taxguard_cases)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO p FROM public.taxguard_case_plans x WHERE x.tenant_id = p_tenant AND x.plan_id = p_plan FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PLAN_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  BEGIN
    SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p.case_id, p_actor);
    actor_role := a.actor_role; c := a.c;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM IN ('CASE_NOT_FOUND', 'CASE_INPUT_INVALID') THEN RAISE EXCEPTION 'PLAN_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
    RAISE;
  END;
END $$;

-- Internal: writing needs the live preparer of a case that is still open.
CREATE OR REPLACE FUNCTION public.taxguard_case_plan_writer(c public.taxguard_cases, p_actor text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF p_actor IS DISTINCT FROM c.preparer_uid OR NOT public.taxguard_case_slot_live(c.tenant_id, c.client_id, c.engagement_id, c.tax_year, c.preparer_uid, NULL, p_actor) THEN
    RAISE EXCEPTION 'PLAN_PREPARER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF c.status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_plan_create(p_tenant text, p_actor text, p_case text, p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record; c public.taxguard_cases; p public.taxguard_case_plans; r public.taxguard_tax_calc_runs; s public.taxguard_tax_rule_sets; x jsonb; ch jsonb; field text;
  kept jsonb := '[]'::jsonb; body jsonb; sha text; keys text[]; unresolved text;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor); c := a.c;
  PERFORM public.taxguard_case_plan_writer(c, p_actor);
  IF p_body IS NULL OR jsonb_typeof(p_body) <> 'object' THEN RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  FOREACH field IN ARRAY ARRAY['title','question','assessment'] LOOP
    IF jsonb_typeof(p_body->field) IS DISTINCT FROM 'string' OR length(btrim(p_body->>field)) NOT BETWEEN (CASE field WHEN 'title' THEN 3 ELSE 10 END)
        AND (CASE field WHEN 'title' THEN 200 WHEN 'question' THEN 2000 ELSE 8000 END) THEN
      RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = field;
    END IF;
  END LOOP;
  IF COALESCE(p_body->>'baselineRunId', '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'PLAN_BASELINE_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  -- The calculation cannot be decided differently while the plan is stored.
  SELECT * INTO r FROM public.taxguard_tax_calc_runs t WHERE t.tenant_id = p_tenant AND t.case_id = c.case_id AND t.run_id = (p_body->>'baselineRunId')::uuid FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PLAN_BASELINE_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF r.status = 'REVIEW_REJECTED' THEN RAISE EXCEPTION 'PLAN_BASELINE_REJECTED' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO s FROM public.taxguard_tax_rule_sets t WHERE t.tenant_id = p_tenant AND t.rule_set_id = r.rule_set_id FOR SHARE;
  IF NOT FOUND OR s.status <> 'APPROVED' THEN RAISE EXCEPTION 'TAX_RULE_SET_NOT_APPROVED' USING ERRCODE = 'P0001'; END IF;
  -- The server says with which rules, engine and result it calculated. All must be those of the stored calculation.
  IF s.content_sha256 <> r.rule_set_sha256 OR p_body->>'ruleSetSha256' IS DISTINCT FROM r.rule_set_sha256::text OR p_body->>'engineVersion' IS DISTINCT FROM r.engine_version::text
      OR p_body->>'baselineOutputSha256' IS DISTINCT FROM r.output_sha256::text THEN
    RAISE EXCEPTION 'PLAN_BASELINE_CHANGED' USING ERRCODE = 'P0001';
  END IF;
  unresolved := public.taxguard_tax_unresolved_citations(public.taxguard_tax_run_citations(c, r.inputs));
  IF unresolved IS NOT NULL THEN RAISE EXCEPTION 'TAX_CALC_EVIDENCE_UNRESOLVED' USING ERRCODE = 'P0001', DETAIL = unresolved; END IF;

  IF jsonb_typeof(p_body->'scenarios') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'scenarios'; END IF;
  IF jsonb_array_length(p_body->'scenarios') NOT BETWEEN 1 AND 6 THEN RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'scenarios'; END IF;
  keys := ARRAY(SELECT k FROM jsonb_object_keys(r.outputs) k ORDER BY k COLLATE "C");
  FOR x IN SELECT e FROM jsonb_array_elements(p_body->'scenarios') WITH ORDINALITY z(e, n) ORDER BY n LOOP
    IF jsonb_typeof(x) <> 'object' OR jsonb_typeof(x->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'assumptions') IS DISTINCT FROM 'string'
        OR length(btrim(x->>'name')) NOT BETWEEN 3 AND 120 OR length(btrim(x->>'assumptions')) NOT BETWEEN 10 AND 2000
        OR jsonb_typeof(x->'changes') IS DISTINCT FROM 'array' OR jsonb_typeof(x->'outputs') IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'scenario';
    END IF;
    IF jsonb_array_length(x->'changes') NOT BETWEEN 1 AND 50 OR (SELECT count(DISTINCT e->>'factPath') FROM jsonb_array_elements(x->'changes') e) <> jsonb_array_length(x->'changes') THEN
      RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'changes';
    END IF;
    FOR ch IN SELECT e FROM jsonb_array_elements(x->'changes') e LOOP
      IF jsonb_typeof(ch->'factPath') IS DISTINCT FROM 'string' OR jsonb_typeof(ch->'value') IS DISTINCT FROM 'string' OR ch->>'value' !~ '^-?[0-9]{1,15}(\.[0-9]{1,6})?$'
          OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(s.definition->'inputs') i WHERE i->>'factPath' = ch->>'factPath') THEN
        RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'changes';
      END IF;
      -- What equals the stored fact is no assumption.
      IF (ch->>'value')::numeric = COALESCE((SELECT (i->>'value')::numeric FROM jsonb_array_elements(r.inputs) i WHERE i->>'factPath' = ch->>'factPath' LIMIT 1), 0) THEN
        RAISE EXCEPTION 'PLAN_NOTHING_CHANGED' USING ERRCODE = 'P0001', DETAIL = left(ch->>'factPath', 160);
      END IF;
    END LOOP;
    IF ARRAY(SELECT k FROM jsonb_object_keys(x->'outputs') k ORDER BY k COLLATE "C") IS DISTINCT FROM keys
        OR EXISTS (SELECT 1 FROM jsonb_each(x->'outputs') o WHERE jsonb_typeof(o.value) <> 'string' OR o.value #>> '{}' !~ '^-?[0-9]+(\.[0-9]+)?$') THEN
      RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'outputs';
    END IF;
    kept := kept || jsonb_build_array(jsonb_build_object('name', btrim(x->>'name'), 'assumptions', btrim(x->>'assumptions'), 'outputs', x->'outputs',
      'differences', (SELECT jsonb_object_agg(o.key, ((o.value #>> '{}')::numeric - (r.outputs->>o.key)::numeric)::text) FROM jsonb_each(x->'outputs') o),
      'changes', (SELECT jsonb_agg(jsonb_build_object('factPath', e->>'factPath', 'value', e->>'value',
          'from', (SELECT i->>'value' FROM jsonb_array_elements(r.inputs) i WHERE i->>'factPath' = e->>'factPath' LIMIT 1)) ORDER BY e->>'factPath' COLLATE "C") FROM jsonb_array_elements(x->'changes') e)));
  END LOOP;
  IF (SELECT count(DISTINCT lower(e->>'name')) FROM jsonb_array_elements(kept) e) <> jsonb_array_length(kept) THEN RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'name'; END IF;

  body := jsonb_build_object('title', btrim(p_body->>'title'), 'question', btrim(p_body->>'question'), 'assessment', btrim(p_body->>'assessment'), 'baselineRunId', r.run_id, 'baselineOutputSha256', r.output_sha256, 'scenarios', kept);
  sha := encode(sha256(convert_to(body::text, 'UTF8')), 'hex');
  -- One new plan per case at a time, so that numbers have no gap and a request that was sent again is recognised.
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard.case.plan|' || p_tenant || '|' || p_case, 0));
  SELECT * INTO p FROM public.taxguard_case_plans t WHERE t.tenant_id = p_tenant AND t.case_id = p_case AND t.prepared_by = p_actor AND t.status = 'SUBMITTED' AND t.content_sha256 = sha ORDER BY t.plan_no LIMIT 1;
  IF FOUND THEN RETURN public.taxguard_case_plan_json(p, c); END IF;
  INSERT INTO public.taxguard_case_plans(tenant_id, plan_no, case_id, client_id, tax_year, title, question, assessment, baseline_run_id, rule_set_id, rule_set_sha256, engine_version, baseline_outputs, scenarios, synthetic, content_sha256, prepared_by)
    VALUES (p_tenant, (SELECT COALESCE(max(t.plan_no), 0) + 1 FROM public.taxguard_case_plans t WHERE t.tenant_id = p_tenant AND t.case_id = p_case), c.case_id, c.client_id, c.tax_year,
      body->>'title', body->>'question', body->>'assessment', r.run_id, r.rule_set_id, r.rule_set_sha256, r.engine_version, r.outputs, kept, r.synthetic, sha, p_actor) RETURNING * INTO p;
  PERFORM public.taxguard_case_audit(p_tenant, c.client_id, c.case_id, p_actor, a.actor_role, 'PLAN_SUBMITTED',
    jsonb_build_object('planId', p.plan_id, 'number', p.plan_no, 'baselineRunId', r.run_id, 'scenarios', jsonb_array_length(kept), 'sha256', sha));
  RETURN public.taxguard_case_plan_json(p, c);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_plan_withdraw(p_tenant text, p_actor text, p_plan uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE s record; p public.taxguard_case_plans;
BEGIN
  SELECT * INTO s FROM public.taxguard_case_plan_scope(p_tenant, p_actor, p_plan); p := s.p;
  PERFORM public.taxguard_case_plan_writer(s.c, p_actor);
  -- A preparer who took over the case may withdraw the open plan of the person before them. The audit entry names both.
  IF p.status = 'WITHDRAWN' THEN RETURN public.taxguard_case_plan_json(p, s.c); END IF;
  IF p.status <> 'SUBMITTED' THEN RAISE EXCEPTION 'PLAN_ALREADY_DECIDED' USING ERRCODE = 'P0001'; END IF;
  UPDATE public.taxguard_case_plans t SET status = 'WITHDRAWN' WHERE t.tenant_id = p_tenant AND t.plan_id = p_plan RETURNING * INTO p;
  PERFORM public.taxguard_case_audit(p_tenant, p.client_id, p.case_id, p_actor, s.actor_role, 'PLAN_WITHDRAWN', jsonb_build_object('planId', p.plan_id, 'number', p.plan_no, 'preparedBy', p.prepared_by));
  RETURN public.taxguard_case_plan_json(p, s.c);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_plan_review(p_tenant text, p_actor text, p_plan uuid, p_decision text, p_note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE s record; p public.taxguard_case_plans; c public.taxguard_cases; stale jsonb; note text := NULLIF(btrim(COALESCE(p_note, '')), ''); outcome text; basis text;
BEGIN
  SELECT * INTO s FROM public.taxguard_case_plan_scope(p_tenant, p_actor, p_plan); p := s.p; c := s.c;
  IF p_actor IS DISTINCT FROM c.reviewer_uid OR NOT public.taxguard_case_slot_live(p_tenant, c.client_id, c.engagement_id, c.tax_year, NULL, c.reviewer_uid, p_actor) THEN
    RAISE EXCEPTION 'PLAN_REVIEWER_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF p_actor = p.prepared_by THEN RAISE EXCEPTION 'MAKER_CHECKER_VIOLATION' USING ERRCODE = 'P0001'; END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approve','return') OR length(COALESCE(note, '')) > 2000 OR (p_decision = 'return' AND length(COALESCE(note, '')) < 10) THEN
    RAISE EXCEPTION 'PLAN_INPUT_INVALID' USING ERRCODE = 'P0001', DETAIL = 'note';
  END IF;
  outcome := CASE p_decision WHEN 'approve' THEN 'APPROVED' ELSE 'RETURNED' END;
  IF p.status = outcome AND p.reviewed_by = p_actor AND p.review_note IS NOT DISTINCT FROM note THEN RETURN public.taxguard_case_plan_json(p, c); END IF;
  IF p.status <> 'SUBMITTED' THEN RAISE EXCEPTION 'PLAN_ALREADY_DECIDED' USING ERRCODE = 'P0001'; END IF;
  IF c.status NOT IN ('ACTIVE','ON_HOLD') THEN RAISE EXCEPTION 'CASE_NOT_ACTIVE' USING ERRCODE = 'P0001'; END IF;
  IF outcome = 'APPROVED' THEN
    SELECT r.status INTO basis FROM public.taxguard_tax_calc_runs r WHERE r.tenant_id = p_tenant AND r.run_id = p.baseline_run_id FOR SHARE;
    stale := public.taxguard_case_plan_stale(p, c);
    IF jsonb_array_length(stale) > 0 THEN RAISE EXCEPTION 'PLAN_STALE' USING ERRCODE = 'P0001', DETAIL = (SELECT string_agg(v, ',') FROM jsonb_array_elements_text(stale) v); END IF;
    IF basis <> 'REVIEW_APPROVED' THEN RAISE EXCEPTION 'PLAN_BASELINE_NOT_APPROVED' USING ERRCODE = 'P0001'; END IF;
  END IF;
  UPDATE public.taxguard_case_plans t SET status = outcome, reviewed_by = p_actor, reviewed_at = now(), review_note = note WHERE t.tenant_id = p_tenant AND t.plan_id = p_plan RETURNING * INTO p;
  PERFORM public.taxguard_case_audit(p_tenant, p.client_id, p.case_id, p_actor, s.actor_role, 'PLAN_' || outcome, jsonb_build_object('planId', p.plan_id, 'number', p.plan_no, 'sha256', p.content_sha256));
  RETURN public.taxguard_case_plan_json(p, c);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_case_plan_list(p_tenant text, p_actor text, p_case text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.taxguard_case_actor(p_tenant, p_case, p_actor);
  RETURN COALESCE((SELECT jsonb_agg(public.taxguard_case_plan_json(p, a.c) ORDER BY p.plan_no DESC) FROM public.taxguard_case_plans p WHERE p.tenant_id = p_tenant AND p.case_id = p_case), '[]'::jsonb);
END $$;

-- Current definition: 20261228090000. Added: plans that wait for a decision.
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
        FROM public.taxguard_b2t_workpapers WHERE tenant_id = p_tenant AND client_id = c.client_id AND case_id = p_case AND status = 'DRAFT'
      UNION ALL SELECT 'PLAN', plan_id::text, 'PLAN-' || plan_no || ' ' || title, prepared_by, created_at
        FROM public.taxguard_case_plans WHERE tenant_id = p_tenant AND case_id = p_case AND status = 'SUBMITTED') q), '[]'::jsonb));
END $$;

-- Current definition: 20261228090000. Added: the plans of the case that were decided, and the stored ledger reports of its client and year.
CREATE OR REPLACE FUNCTION public.taxguard_case_file_contents(p_tenant text, p_client text, p_case text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', kind, 'id', id, 'version', version, 'sha256', sha) ORDER BY kind, id COLLATE "C", version), '[]'::jsonb) FROM (
    SELECT 'DOCUMENT' AS kind, document_id::text AS id, version, hash::text AS sha FROM public.taxguard_documents
      WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case AND quarantine_status = 'CLEAN'
    UNION ALL SELECT 'WORKPAPER', workpaper_id::text, 1, snapshot_sha256::text FROM public.taxguard_b2t_workpapers WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case
    UNION ALL SELECT 'CASE_WORKPAPER', workpaper_id::text, version, content_sha256::text FROM public.taxguard_case_workpapers WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case AND reviewed_by IS NOT NULL
    UNION ALL SELECT 'LEDGER_REPORT', v.report_id::text, v.version, v.content_sha256::text FROM public.taxguard_ledger_report_versions v JOIN public.taxguard_cases k
      ON k.tenant_id = v.tenant_id AND k.client_id = v.client_id AND k.tax_year = v.tax_year WHERE k.tenant_id = p_tenant AND k.client_id = p_client AND k.case_id = p_case
    UNION ALL SELECT 'CASE_PLAN', plan_id::text, plan_no, content_sha256::text FROM public.taxguard_case_plans WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_case AND reviewed_by IS NOT NULL
    UNION ALL SELECT 'RETURN_VERSION', return_version_id::text, version, forms_sha256::text FROM public.taxguard_tax_return_versions WHERE tenant_id = p_tenant AND case_id = p_case) f $$;

REVOKE ALL ON FUNCTION public.taxguard_case_plans_guard(), public.taxguard_case_plan_stale(public.taxguard_case_plans, public.taxguard_cases), public.taxguard_case_plan_json(public.taxguard_case_plans, public.taxguard_cases),
  public.taxguard_case_plan_scope(text, text, uuid), public.taxguard_case_plan_writer(public.taxguard_cases, text), public.taxguard_case_plan_create(text, text, text, jsonb), public.taxguard_case_plan_withdraw(text, text, uuid),
  public.taxguard_case_plan_review(text, text, uuid, text, text), public.taxguard_case_plan_list(text, text, text), public.taxguard_case_review_queue(text, text, text), public.taxguard_case_file_contents(text, text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_case_plan_create(text, text, text, jsonb), public.taxguard_case_plan_withdraw(text, text, uuid), public.taxguard_case_plan_review(text, text, uuid, text, text),
  public.taxguard_case_plan_list(text, text, text), public.taxguard_case_review_queue(text, text, text) TO service_role;
