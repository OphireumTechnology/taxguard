-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on 20261012230000 (staff sessions), 20261012260000 (case workflow), 20261019240000 (job queue), 20261226110000 (letters from tax offices)
-- and the core migration 20261122120000 (AI workforce).
-- Diagnostics: fixed checks of the database and of the work of one practice, a history of every diagnosis that cannot be
-- changed, and the steps of a finding from detected to reported. It repairs nothing by itself. Only an administrator with
-- a live MFA session can use it. Results hold identifiers and counts, never names, amounts or texts of clients.
CREATE TABLE IF NOT EXISTS public.taxguard_diagnostic_runs (
  tenant_id VARCHAR(128) NOT NULL REFERENCES public.taxguard_tenants(id) ON DELETE RESTRICT, run_id UUID NOT NULL,
  server_commit VARCHAR(40) CHECK (server_commit ~ '^[0-9a-f]{7,40}$'), results JSONB NOT NULL CHECK (jsonb_typeof(results) = 'array'),
  passed INTEGER NOT NULL, findings INTEGER NOT NULL, not_measured INTEGER NOT NULL, started_by VARCHAR(128) NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id, run_id)
);
CREATE INDEX IF NOT EXISTS idx_taxguard_diagnostic_runs_time ON public.taxguard_diagnostic_runs(tenant_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.taxguard_diagnostic_findings (
  tenant_id VARCHAR(128) NOT NULL REFERENCES public.taxguard_tenants(id) ON DELETE RESTRICT, finding_id UUID NOT NULL DEFAULT gen_random_uuid(),
  check_id VARCHAR(8) NOT NULL CHECK (check_id ~ '^DAG(0[1-9]|10)-[0-9]{2}$'), subject VARCHAR(200) NOT NULL, detail VARCHAR(300), detail_sha256 CHAR(64) NOT NULL,
  severity VARCHAR(8) NOT NULL CHECK (severity IN ('CRITICAL','HIGH','MEDIUM','LOW')), repair_class VARCHAR(24) NOT NULL CHECK (repair_class IN ('DEVELOPMENT_REVERSIBLE','HUMAN_ONLY')),
  state VARCHAR(24) NOT NULL DEFAULT 'DETECTED' CHECK (state IN ('DETECTED','INVESTIGATING','VALIDATED','RECOMMENDED','APPROVED','REPAIRED','TESTED','VERIFIED','REPORTED','FALSE_POSITIVE_PROPOSED','FALSE_POSITIVE')),
  present BOOLEAN NOT NULL DEFAULT true, times_reopened INTEGER NOT NULL DEFAULT 0,
  root_cause VARCHAR(1000), recommendation VARCHAR(1000), recommended_by VARCHAR(128), approved_by VARCHAR(128), repair_reference VARCHAR(200), repaired_by VARCHAR(128), repaired_at TIMESTAMPTZ,
  test_reference VARCHAR(200), verified_by VARCHAR(128), false_positive_proposed_by VARCHAR(128), false_positive_by VARCHAR(128),
  first_run UUID NOT NULL, last_run UUID NOT NULL, first_seen_at TIMESTAMPTZ NOT NULL, last_seen_at TIMESTAMPTZ NOT NULL, last_measured_at TIMESTAMPTZ NOT NULL,
  version INTEGER NOT NULL DEFAULT 1, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, finding_id), CONSTRAINT uq_taxguard_diagnostic_finding UNIQUE (tenant_id, check_id, subject),
  CONSTRAINT chk_taxguard_diagnostic_second_person CHECK (approved_by IS DISTINCT FROM recommended_by OR approved_by IS NULL),
  CONSTRAINT chk_taxguard_diagnostic_verifier CHECK (verified_by IS DISTINCT FROM repaired_by OR verified_by IS NULL),
  CONSTRAINT chk_taxguard_diagnostic_false_positive CHECK (false_positive_by IS DISTINCT FROM false_positive_proposed_by OR false_positive_by IS NULL),
  CONSTRAINT chk_taxguard_diagnostic_approved CHECK (state NOT IN ('APPROVED','REPAIRED','TESTED','VERIFIED','REPORTED') OR (approved_by IS NOT NULL AND recommended_by IS NOT NULL)),
  FOREIGN KEY (tenant_id, first_run) REFERENCES public.taxguard_diagnostic_runs(tenant_id, run_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, last_run) REFERENCES public.taxguard_diagnostic_runs(tenant_id, run_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_taxguard_diagnostic_findings_state ON public.taxguard_diagnostic_findings(tenant_id, state, severity);
CREATE INDEX IF NOT EXISTS idx_taxguard_diagnostic_findings_first_run ON public.taxguard_diagnostic_findings(tenant_id, first_run);
CREATE INDEX IF NOT EXISTS idx_taxguard_diagnostic_findings_last_run ON public.taxguard_diagnostic_findings(tenant_id, last_run);
CREATE TABLE IF NOT EXISTS public.taxguard_diagnostic_events (
  tenant_id VARCHAR(128) NOT NULL, event_id BIGINT GENERATED ALWAYS AS IDENTITY, finding_id UUID NOT NULL, run_id UUID,
  action VARCHAR(24) NOT NULL CHECK (action IN ('DETECTED','REOPENED','EVIDENCE_CHANGED','NO_LONGER_SEEN','SEEN_AGAIN','MOVED')),
  from_state VARCHAR(24), to_state VARCHAR(24) NOT NULL, note VARCHAR(1000), reference VARCHAR(200), actor_uid VARCHAR(128) NOT NULL, actor_role VARCHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY (tenant_id, event_id),
  FOREIGN KEY (tenant_id, finding_id) REFERENCES public.taxguard_diagnostic_findings(tenant_id, finding_id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, run_id) REFERENCES public.taxguard_diagnostic_runs(tenant_id, run_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_taxguard_diagnostic_events_finding ON public.taxguard_diagnostic_events(tenant_id, finding_id, event_id);
CREATE INDEX IF NOT EXISTS idx_taxguard_diagnostic_events_run ON public.taxguard_diagnostic_events(tenant_id, run_id);
ALTER TABLE public.taxguard_diagnostic_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_diagnostic_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.taxguard_diagnostic_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taxguard_diagnostic_runs, public.taxguard_diagnostic_findings, public.taxguard_diagnostic_events FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_history_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN RAISE EXCEPTION 'DIAGNOSTIC_HISTORY_IMMUTABLE' USING ERRCODE = 'P0001'; END $$;
DROP TRIGGER IF EXISTS trg_taxguard_diagnostic_runs_guard ON public.taxguard_diagnostic_runs;
CREATE TRIGGER trg_taxguard_diagnostic_runs_guard BEFORE UPDATE OR DELETE ON public.taxguard_diagnostic_runs FOR EACH ROW EXECUTE FUNCTION public.taxguard_diagnostic_history_guard();
DROP TRIGGER IF EXISTS trg_taxguard_diagnostic_runs_truncate ON public.taxguard_diagnostic_runs;
CREATE TRIGGER trg_taxguard_diagnostic_runs_truncate BEFORE TRUNCATE ON public.taxguard_diagnostic_runs FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_diagnostic_history_guard();
DROP TRIGGER IF EXISTS trg_taxguard_diagnostic_events_guard ON public.taxguard_diagnostic_events;
CREATE TRIGGER trg_taxguard_diagnostic_events_guard BEFORE UPDATE OR DELETE ON public.taxguard_diagnostic_events FOR EACH ROW EXECUTE FUNCTION public.taxguard_diagnostic_history_guard();
DROP TRIGGER IF EXISTS trg_taxguard_diagnostic_events_truncate ON public.taxguard_diagnostic_events;
CREATE TRIGGER trg_taxguard_diagnostic_events_truncate BEFORE TRUNCATE ON public.taxguard_diagnostic_events FOR EACH STATEMENT EXECUTE FUNCTION public.taxguard_diagnostic_history_guard();

-- Internal: an active administrator with a live MFA session, or an error.
CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_actor(p_tenant text, p_actor text, p_hash text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE a record;
BEGIN
  SELECT * INTO a FROM public.taxguard_session_actor(p_tenant, p_actor, p_hash);
  IF (a.actor_role IN ('admin','administrator','super_admin','super_administrator')) IS NOT TRUE THEN RAISE EXCEPTION 'DIAGNOSTICS_ACCESS_DENIED' USING ERRCODE = 'P0001'; END IF;
  RETURN a.actor_role;
END $$;

-- Internal: one answer. At most 200 subjects are listed; "truncated" says that there are more.
CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_answer(p_check text, p_found jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN jsonb_array_length(p_found) = 0 THEN jsonb_build_object('checkId', p_check, 'outcome', 'PASS')
    ELSE jsonb_build_object('checkId', p_check, 'outcome', 'FINDING', 'subjects', (SELECT jsonb_agg(e ORDER BY e->>'subject') FROM (SELECT e FROM jsonb_array_elements(p_found) e ORDER BY e->>'subject' LIMIT 200) t))
      || CASE WHEN jsonb_array_length(p_found) > 200 THEN '{"truncated":true}'::jsonb ELSE '{}'::jsonb END END $$;

CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_collect(p_tenant text, p_actor text, p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE answers jsonb := '[]'::jsonb; found jsonb;
BEGIN
  PERFORM public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  -- The structure of the database: names of objects only, the same for every practice.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', c.relname)), '[]') INTO found FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') AND NOT c.relrowsecurity;
  answers := answers || public.taxguard_diagnostic_answer('DAG02-01', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', left(p.oid::regprocedure::text, 200))), '[]') INTO found FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
    AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) s WHERE s LIKE 'search_path=%') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e');
  answers := answers || public.taxguard_diagnostic_answer('DAG02-02', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', c.relname)), '[]') INTO found FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid WHERE c.relnamespace = 'public'::regnamespace AND NOT (i.indisvalid AND i.indisready);
  answers := answers || public.taxguard_diagnostic_answer('DAG02-03', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', left(r.relname || '.' || k.conname, 200))), '[]') INTO found FROM pg_constraint k JOIN pg_class r ON r.oid = k.conrelid WHERE k.connamespace = 'public'::regnamespace AND NOT k.convalidated;
  answers := answers || public.taxguard_diagnostic_answer('DAG02-04', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', c.relname)), '[]') INTO found FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
    AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisprimary);
  answers := answers || public.taxguard_diagnostic_answer('DAG02-05', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', left(p.oid::regprocedure::text, 200))), '[]') INTO found FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE')) AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e');
  answers := answers || public.taxguard_diagnostic_answer('DAG03-01', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', c.relname)), '[]') INTO found FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
    AND (has_table_privilege('anon', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE') OR has_table_privilege('authenticated', c.oid, 'INSERT,UPDATE,DELETE,TRUNCATE'));
  answers := answers || public.taxguard_diagnostic_answer('DAG03-02', found);
  -- The work of this practice: identifiers and counts only.
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', d.decision_id::text, 'detail', d.agent_id)), '[]') INTO found FROM public.ai_workforce_decisions d JOIN public.ai_workforce_advisories a ON a.advisory_id = d.advisory_id
    WHERE d.tenant_id = p_tenant AND a.tenant_id = p_tenant AND a.requested_by = d.reviewer_uid;
  answers := answers || public.taxguard_diagnostic_answer('DAG04-02', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', j.job_id::text, 'detail', left(j.agent_id || ': ' || CASE WHEN j.status = 'FAILED' THEN COALESCE(j.error_code, 'no code') ELSE 'stopped halfway' END, 300))), '[]') INTO found FROM public.ai_workforce_jobs j
    WHERE j.tenant_id = p_tenant AND (j.status = 'FAILED' OR (j.status IN ('QUEUED','PROCESSING') AND j.updated_at < now() - interval '15 minutes'));
  answers := answers || public.taxguard_diagnostic_answer('DAG04-03', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', c.case_id, 'detail', 'Stage ' || c.active_stage || ', history ' || COALESCE('stage ' || e.to_stage, 'missing'))), '[]') INTO found FROM public.taxguard_cases c
    LEFT JOIN LATERAL (SELECT s.to_stage FROM public.taxguard_case_stage_events s WHERE s.tenant_id = c.tenant_id AND s.case_id = c.case_id ORDER BY s.created_at DESC, s.event_id DESC LIMIT 1) e ON true
    WHERE c.tenant_id = p_tenant AND e.to_stage IS DISTINCT FROM c.active_stage;
  answers := answers || public.taxguard_diagnostic_answer('DAG05-01', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', c.case_id)), '[]') INTO found FROM public.taxguard_cases c WHERE c.tenant_id = p_tenant AND c.preparer_uid = c.reviewer_uid;
  answers := answers || public.taxguard_diagnostic_answer('DAG05-02', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', j.id, 'detail', left(j.job_type || ': ' || COALESCE(j.last_error_code, 'no code'), 300))), '[]') INTO found FROM public.taxguard_durable_jobs j WHERE j.tenant_id = p_tenant AND j.status IN ('FAILED','DEAD_LETTER');
  answers := answers || public.taxguard_diagnostic_answer('DAG05-03', found);
  SELECT COALESCE(jsonb_agg(jsonb_build_object('subject', n.notice_id::text, 'detail', 'Case ' || n.case_id || ', due ' || n.response_due)), '[]') INTO found FROM public.taxguard_official_notices n
    WHERE n.tenant_id = p_tenant AND n.status <> 'CLOSED' AND n.response_due < current_date;
  answers := answers || public.taxguard_diagnostic_answer('DAG06-01', found);
  RETURN answers;
END $$;

-- Stores one diagnosis and brings the findings up to date. Sent again with the same number, it changes nothing.
CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_run_record(p_tenant text, p_actor text, p_hash text, p_run uuid, p_commit text, p_results jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE role text; r jsonb; s jsonb; f public.taxguard_diagnostic_findings; at timestamptz := clock_timestamp(); sha text; existing public.taxguard_diagnostic_runs; listed text[]; n_pass integer; n_found integer; n_none integer; act text; fresh integer := 0; reopened integer := 0;
BEGIN
  role := public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  IF p_run IS NULL OR p_results IS NULL OR jsonb_typeof(p_results) <> 'array' OR jsonb_array_length(p_results) NOT BETWEEN 1 AND 100 OR (p_commit IS NOT NULL AND p_commit !~ '^[0-9a-f]{7,40}$') THEN
    RAISE EXCEPTION 'DIAGNOSTIC_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  -- One diagnosis of a practice after the other, so that two at once cannot judge the same finding from different evidence.
  PERFORM pg_advisory_xact_lock(hashtextextended('taxguard_diagnostics|' || p_tenant, 0));
  SELECT * INTO existing FROM public.taxguard_diagnostic_runs WHERE tenant_id = p_tenant AND run_id = p_run;
  IF FOUND THEN
    -- Measured again a moment later, the answers can differ. The first stored diagnosis stays the one of this number.
    IF existing.started_by <> p_actor THEN RAISE EXCEPTION 'DIAGNOSTIC_RUN_CONFLICT' USING ERRCODE = 'P0001'; END IF;
    RETURN jsonb_build_object('runId', p_run, 'created', false, 'newFindings', 0, 'reopened', 0);
  END IF;
  IF (SELECT count(DISTINCT e->>'checkId') FROM jsonb_array_elements(p_results) e) <> jsonb_array_length(p_results)
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_results) e WHERE (e->>'checkId' ~ '^DAG(0[1-9]|10)-[0-9]{2}$' AND e->>'outcome' IN ('PASS','FINDING','NOT_MEASURED') AND e->>'severity' IN ('CRITICAL','HIGH','MEDIUM','LOW')
       AND e->>'repair' IN ('DEVELOPMENT_REVERSIBLE','HUMAN_ONLY') AND ((e->>'outcome' = 'FINDING') = (CASE jsonb_typeof(e->'subjects') WHEN 'array' THEN jsonb_array_length(e->'subjects') > 0 ELSE false END))) IS NOT TRUE) THEN
    RAISE EXCEPTION 'DIAGNOSTIC_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT count(*) FILTER (WHERE e->>'outcome' = 'PASS'), count(*) FILTER (WHERE e->>'outcome' = 'FINDING'), count(*) FILTER (WHERE e->>'outcome' = 'NOT_MEASURED') INTO n_pass, n_found, n_none FROM jsonb_array_elements(p_results) e;
  INSERT INTO public.taxguard_diagnostic_runs(tenant_id, run_id, server_commit, results, passed, findings, not_measured, started_by, created_at) VALUES (p_tenant, p_run, p_commit, p_results, n_pass, n_found, n_none, p_actor, at);
  FOR r IN SELECT e FROM jsonb_array_elements(p_results) e WHERE e->>'outcome' <> 'NOT_MEASURED' ORDER BY e->>'checkId' LOOP
    listed := '{}';
    FOR s IN SELECT e FROM jsonb_array_elements(CASE WHEN r->>'outcome' = 'FINDING' THEN r->'subjects' ELSE '[]'::jsonb END) e ORDER BY e->>'subject' LOOP
      IF COALESCE(length(s->>'subject') NOT BETWEEN 1 AND 200, true) OR length(s->>'detail') > 300 THEN RAISE EXCEPTION 'DIAGNOSTIC_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
      listed := listed || (s->>'subject'); sha := encode(sha256(convert_to(COALESCE(s->>'detail', ''), 'UTF8')), 'hex');
      SELECT * INTO f FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant AND check_id = r->>'checkId' AND subject = s->>'subject' FOR UPDATE;
      IF NOT FOUND THEN
        INSERT INTO public.taxguard_diagnostic_findings(tenant_id, check_id, subject, detail, detail_sha256, severity, repair_class, first_run, last_run, first_seen_at, last_seen_at, last_measured_at)
          VALUES (p_tenant, r->>'checkId', s->>'subject', s->>'detail', sha, r->>'severity', r->>'repair', p_run, p_run, at, at, at) RETURNING * INTO f;
        INSERT INTO public.taxguard_diagnostic_events(tenant_id, finding_id, run_id, action, to_state, actor_uid, actor_role) VALUES (p_tenant, f.finding_id, p_run, 'DETECTED', 'DETECTED', p_actor, role);
        fresh := fresh + 1; CONTINUE;
      END IF;
      -- A repaired finding that is back, or a false alarm whose evidence is no longer the reviewed one, starts again from the beginning.
      act := CASE WHEN f.state IN ('VERIFIED','REPORTED') THEN 'REOPENED' WHEN f.state = 'FALSE_POSITIVE' AND f.detail_sha256 <> sha THEN 'EVIDENCE_CHANGED' WHEN NOT f.present THEN 'SEEN_AGAIN' END;
      UPDATE public.taxguard_diagnostic_findings SET detail = s->>'detail', detail_sha256 = sha, severity = r->>'severity', repair_class = r->>'repair', present = true, last_run = p_run, last_seen_at = at, last_measured_at = at, updated_at = at
        WHERE tenant_id = p_tenant AND finding_id = f.finding_id;
      IF act IN ('REOPENED','EVIDENCE_CHANGED') THEN
        UPDATE public.taxguard_diagnostic_findings SET state = 'DETECTED', times_reopened = times_reopened + 1, version = version + 1, root_cause = NULL, recommendation = NULL, recommended_by = NULL, approved_by = NULL, repair_reference = NULL,
          repaired_by = NULL, repaired_at = NULL, test_reference = NULL, verified_by = NULL, false_positive_proposed_by = NULL, false_positive_by = NULL WHERE tenant_id = p_tenant AND finding_id = f.finding_id;
        reopened := reopened + 1;
      END IF;
      IF act IS NOT NULL THEN
        INSERT INTO public.taxguard_diagnostic_events(tenant_id, finding_id, run_id, action, from_state, to_state, actor_uid, actor_role)
          VALUES (p_tenant, f.finding_id, p_run, act, f.state, CASE WHEN act = 'SEEN_AGAIN' THEN f.state ELSE 'DETECTED' END, p_actor, role);
      END IF;
    END LOOP;
    -- What this check no longer names is gone, but only when its list was complete.
    IF COALESCE((r->>'truncated')::boolean, false) THEN CONTINUE; END IF;
    INSERT INTO public.taxguard_diagnostic_events(tenant_id, finding_id, run_id, action, from_state, to_state, actor_uid, actor_role)
      SELECT p_tenant, finding_id, p_run, 'NO_LONGER_SEEN', state, state, p_actor, role FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant AND check_id = r->>'checkId' AND present AND NOT subject = ANY(listed);
    UPDATE public.taxguard_diagnostic_findings SET present = false, last_measured_at = at, updated_at = at WHERE tenant_id = p_tenant AND check_id = r->>'checkId' AND NOT subject = ANY(listed);
  END LOOP;
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata) VALUES (p_tenant, 'DIAGNOSTIC_RUN_RECORDED', p_actor, role,
    jsonb_build_object('runId', p_run, 'passed', n_pass, 'findings', n_found, 'notMeasured', n_none, 'newFindings', fresh, 'reopened', reopened));
  RETURN jsonb_build_object('runId', p_run, 'created', true, 'newFindings', fresh, 'reopened', reopened);
END $$;

-- One step of a finding. A person writes every step; approval, verification and a false alarm need a second person.
CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_move(p_tenant text, p_actor text, p_hash text, p_finding uuid, p_to text, p_version integer, p_note text, p_reference text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE role text; f public.taxguard_diagnostic_findings; note text; ref text := NULLIF(btrim(p_reference), ''); allowed text[]; before text;
BEGIN
  role := public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  note := public.taxguard_practice_text(p_note, 5, 1000, 'DIAGNOSTIC_NOTE_REQUIRED');
  IF note ~ '\d{3}-?\d{2}-?\d{4}' OR length(ref) > 200 OR ref ~ '\d{3}-\d{2}-\d{4}' THEN RAISE EXCEPTION 'DIAGNOSTIC_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO f FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant AND finding_id = p_finding FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'DIAGNOSTIC_FINDING_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF f.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'DIAGNOSTIC_VERSION_CONFLICT' USING ERRCODE = 'P0001'; END IF;
  allowed := CASE f.state WHEN 'DETECTED' THEN ARRAY['INVESTIGATING'] WHEN 'INVESTIGATING' THEN ARRAY['VALIDATED','FALSE_POSITIVE_PROPOSED'] WHEN 'VALIDATED' THEN ARRAY['RECOMMENDED','FALSE_POSITIVE_PROPOSED']
    WHEN 'RECOMMENDED' THEN ARRAY['APPROVED','INVESTIGATING'] WHEN 'APPROVED' THEN ARRAY['REPAIRED','INVESTIGATING'] WHEN 'REPAIRED' THEN ARRAY['TESTED','INVESTIGATING'] WHEN 'TESTED' THEN ARRAY['VERIFIED','INVESTIGATING']
    WHEN 'VERIFIED' THEN ARRAY['REPORTED'] WHEN 'FALSE_POSITIVE_PROPOSED' THEN ARRAY['FALSE_POSITIVE','INVESTIGATING'] WHEN 'FALSE_POSITIVE' THEN ARRAY['INVESTIGATING'] ELSE ARRAY[]::text[] END;
  IF (p_to = ANY(allowed)) IS NOT TRUE THEN RAISE EXCEPTION 'DIAGNOSTIC_STEP_INVALID' USING ERRCODE = 'P0001'; END IF;
  IF (p_to = 'APPROVED' AND f.recommended_by = p_actor) OR (p_to = 'VERIFIED' AND f.repaired_by = p_actor) OR (p_to = 'FALSE_POSITIVE' AND f.false_positive_proposed_by = p_actor) THEN
    RAISE EXCEPTION 'DIAGNOSTIC_SECOND_PERSON_REQUIRED' USING ERRCODE = 'P0001';
  END IF;
  IF p_to IN ('REPAIRED','TESTED') AND ref IS NULL THEN RAISE EXCEPTION 'DIAGNOSTIC_REFERENCE_REQUIRED' USING ERRCODE = 'P0001'; END IF;
  -- Verified means measured: a diagnosis after the repair looked at the same check and did not find it.
  IF p_to = 'VERIFIED' AND (f.present OR f.last_measured_at <= f.repaired_at) THEN RAISE EXCEPTION 'DIAGNOSTIC_NOT_YET_CLEAR' USING ERRCODE = 'P0001'; END IF;
  before := f.state;
  UPDATE public.taxguard_diagnostic_findings SET state = p_to, version = version + 1, updated_at = clock_timestamp(),
    root_cause = CASE WHEN p_to = 'VALIDATED' THEN note WHEN p_to = 'INVESTIGATING' THEN NULL ELSE root_cause END,
    recommendation = CASE WHEN p_to = 'RECOMMENDED' THEN note WHEN p_to = 'INVESTIGATING' THEN NULL ELSE recommendation END,
    recommended_by = CASE WHEN p_to = 'RECOMMENDED' THEN p_actor WHEN p_to = 'INVESTIGATING' THEN NULL ELSE recommended_by END,
    approved_by = CASE WHEN p_to = 'APPROVED' THEN p_actor WHEN p_to = 'INVESTIGATING' THEN NULL ELSE approved_by END,
    repair_reference = CASE WHEN p_to = 'REPAIRED' THEN ref WHEN p_to = 'INVESTIGATING' THEN NULL ELSE repair_reference END,
    repaired_by = CASE WHEN p_to = 'REPAIRED' THEN p_actor WHEN p_to = 'INVESTIGATING' THEN NULL ELSE repaired_by END,
    repaired_at = CASE WHEN p_to = 'REPAIRED' THEN clock_timestamp() WHEN p_to = 'INVESTIGATING' THEN NULL ELSE repaired_at END,
    test_reference = CASE WHEN p_to = 'TESTED' THEN ref WHEN p_to = 'INVESTIGATING' THEN NULL ELSE test_reference END,
    verified_by = CASE WHEN p_to = 'VERIFIED' THEN p_actor ELSE verified_by END,
    false_positive_proposed_by = CASE WHEN p_to = 'FALSE_POSITIVE_PROPOSED' THEN p_actor WHEN p_to = 'INVESTIGATING' THEN NULL ELSE false_positive_proposed_by END,
    false_positive_by = CASE WHEN p_to = 'FALSE_POSITIVE' THEN p_actor WHEN p_to = 'INVESTIGATING' THEN NULL ELSE false_positive_by END
    WHERE tenant_id = p_tenant AND finding_id = p_finding RETURNING * INTO f;
  INSERT INTO public.taxguard_diagnostic_events(tenant_id, finding_id, action, from_state, to_state, note, reference, actor_uid, actor_role)
    VALUES (p_tenant, p_finding, 'MOVED', before, p_to, note, ref, p_actor, role);
  INSERT INTO public.taxguard_audit_log(tenant_id, action, actor_uid, actor_role, metadata) VALUES (p_tenant, 'DIAGNOSTIC_FINDING_MOVED', p_actor, role,
    jsonb_build_object('findingId', p_finding, 'checkId', f.check_id, 'to', p_to, 'reference', ref));
  RETURN jsonb_build_object('findingId', p_finding, 'state', f.state, 'version', f.version);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_overview(p_tenant text, p_actor text, p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  RETURN jsonb_build_object(
    'lastRun', (SELECT jsonb_build_object('runId', run_id, 'at', created_at, 'startedBy', started_by, 'serverCommit', server_commit, 'results', results) FROM public.taxguard_diagnostic_runs WHERE tenant_id = p_tenant ORDER BY created_at DESC, run_id LIMIT 1),
    'history', (SELECT COALESCE(jsonb_agg(h ORDER BY h->>'at'), '[]') FROM (SELECT jsonb_build_object('runId', run_id, 'at', created_at, 'passed', passed, 'findings', findings, 'notMeasured', not_measured) AS h
      FROM public.taxguard_diagnostic_runs WHERE tenant_id = p_tenant ORDER BY created_at DESC, run_id LIMIT 30) t),
    'openBySeverity', (SELECT COALESCE(jsonb_object_agg(severity, n), '{}') FROM (SELECT severity, count(*) AS n FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant AND state NOT IN ('VERIFIED','REPORTED','FALSE_POSITIVE') GROUP BY severity) t),
    'casesByStage', (SELECT COALESCE(jsonb_object_agg(active_stage, n), '{}') FROM (SELECT active_stage, count(*) AS n FROM public.taxguard_cases WHERE tenant_id = p_tenant GROUP BY active_stage) t),
    'jobsByStatus', (SELECT COALESCE(jsonb_object_agg(status, n), '{}') FROM (SELECT status, count(*) AS n FROM public.taxguard_durable_jobs WHERE tenant_id = p_tenant GROUP BY status) t),
    'agentJobsByStatus', (SELECT COALESCE(jsonb_object_agg(status, n), '{}') FROM (SELECT status, count(*) AS n FROM public.ai_workforce_jobs WHERE tenant_id = p_tenant GROUP BY status) t));
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_findings_list(p_tenant text, p_actor text, p_hash text, p_module text, p_open boolean, p_limit integer, p_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  IF (p_limit BETWEEN 1 AND 100 AND p_offset BETWEEN 0 AND 100000 AND (p_module IS NULL OR p_module ~ '^DAG(0[1-9]|10)$')) IS NOT TRUE THEN RAISE EXCEPTION 'DIAGNOSTIC_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  RETURN (WITH chosen AS (SELECT * FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant AND (p_module IS NULL OR left(check_id, 5) = p_module) AND (p_open IS NULL OR (state NOT IN ('VERIFIED','REPORTED','FALSE_POSITIVE')) = p_open))
    SELECT jsonb_build_object('total', (SELECT count(*) FROM chosen), 'items', COALESCE((SELECT jsonb_agg(item ORDER BY place) FROM (
      SELECT jsonb_build_object('findingId', finding_id, 'checkId', check_id, 'subject', subject, 'detail', detail, 'severity', severity, 'repairClass', repair_class, 'state', state, 'present', present, 'timesReopened', times_reopened,
        'firstSeenAt', first_seen_at, 'lastSeenAt', last_seen_at, 'version', version) AS item, row_number() OVER (ORDER BY array_position(ARRAY['CRITICAL','HIGH','MEDIUM','LOW'], severity::text), check_id, subject) AS place
      FROM chosen ORDER BY place LIMIT p_limit OFFSET p_offset) t), '[]'::jsonb)));
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_diagnostic_finding_get(p_tenant text, p_actor text, p_hash text, p_finding uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE f public.taxguard_diagnostic_findings;
BEGIN
  PERFORM public.taxguard_diagnostic_actor(p_tenant, p_actor, p_hash);
  SELECT * INTO f FROM public.taxguard_diagnostic_findings WHERE tenant_id = p_tenant AND finding_id = p_finding;
  IF NOT FOUND THEN RAISE EXCEPTION 'DIAGNOSTIC_FINDING_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  RETURN jsonb_build_object('findingId', f.finding_id, 'checkId', f.check_id, 'subject', f.subject, 'detail', f.detail, 'severity', f.severity, 'repairClass', f.repair_class, 'state', f.state, 'present', f.present, 'timesReopened', f.times_reopened,
    'firstSeenAt', f.first_seen_at, 'lastSeenAt', f.last_seen_at, 'lastMeasuredAt', f.last_measured_at, 'version', f.version, 'rootCause', f.root_cause, 'recommendation', f.recommendation, 'recommendedBy', f.recommended_by, 'approvedBy', f.approved_by,
    'repairReference', f.repair_reference, 'repairedBy', f.repaired_by, 'testReference', f.test_reference, 'verifiedBy', f.verified_by,
    'events', (SELECT COALESCE(jsonb_agg(jsonb_build_object('action', action, 'from', from_state, 'to', to_state, 'note', note, 'reference', reference, 'actor', actor_uid, 'at', created_at) ORDER BY event_id), '[]')
      FROM (SELECT * FROM public.taxguard_diagnostic_events WHERE tenant_id = p_tenant AND finding_id = p_finding ORDER BY event_id DESC LIMIT 200) e));
END $$;

REVOKE ALL ON FUNCTION public.taxguard_diagnostic_history_guard(), public.taxguard_diagnostic_actor(text, text, text), public.taxguard_diagnostic_answer(text, jsonb), public.taxguard_diagnostic_collect(text, text, text),
  public.taxguard_diagnostic_run_record(text, text, text, uuid, text, jsonb), public.taxguard_diagnostic_move(text, text, text, uuid, text, integer, text, text), public.taxguard_diagnostic_overview(text, text, text),
  public.taxguard_diagnostic_findings_list(text, text, text, text, boolean, integer, integer), public.taxguard_diagnostic_finding_get(text, text, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.taxguard_diagnostic_collect(text, text, text), public.taxguard_diagnostic_run_record(text, text, text, uuid, text, jsonb), public.taxguard_diagnostic_move(text, text, text, uuid, text, integer, text, text),
  public.taxguard_diagnostic_overview(text, text, text), public.taxguard_diagnostic_findings_list(text, text, text, text, boolean, integer, integer), public.taxguard_diagnostic_finding_get(text, text, text, uuid) TO service_role;
