-- PROPOSED MIGRATION: review only. Do not apply to a hosted database without the owner's approval.
-- Depends on the proposals that define these functions last; see docs/development/migration-execution-order.json.
--
-- A repeated request with other content is refused instead of answered as if it were the first one.
-- A person records a deadline, the answer is lost, the person corrects the date and sends again with the same key. Until
-- now the old date stayed and the page said that the deadline was recorded. The ledger, payments, notes and letters
-- already refuse this. Now deadlines, tasks, engagements, document requests, appointments, legal matters and requests for
-- another accountant do so too.
--   * Exactly the same request is still answered with the record it made.
--   * What someone else may change later is compared only while nothing was changed.
--   * Each function is its current definition with this comparison; nothing else differs. No table and no right changes.

CREATE OR REPLACE FUNCTION public.taxguard_practice_add_deadline(p_tenant text, p_client text, p_actor text, p_deadline text, p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; due timestamptz;
BEGIN
  r := public.taxguard_practice_client_access(p_tenant, p_client, p_actor, false);
  -- STATUTORY deadlines must cite their source; TaxGuard does not invent statutory dates.
  IF p_deadline IS NULL OR p_deadline !~ '^[A-Za-z0-9_-]{8,128}$' OR p_body IS NULL
     OR p_body->>'category' NOT IN ('client_request','internal_prep','review','signature','filing','estimated_payment','extension','notice_response','bookkeeping_close','renewal')
     OR COALESCE(p_body->>'authorityType', 'INTERNAL') NOT IN ('STATUTORY','PROVIDER','CLIENT_COMMITMENT','INTERNAL','ESTIMATED','MANUAL')
     OR (COALESCE(p_body->>'authorityType', 'INTERNAL') = 'STATUTORY' AND length(btrim(COALESCE(p_body->>'sourceCitation', ''))) < 5) THEN
    RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  BEGIN due := (p_body->>'dueDate')::timestamptz; EXCEPTION WHEN others THEN RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001'; END;
  IF NULLIF(p_body->>'caseId', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.taxguard_cases WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_body->>'caseId'
      AND public.taxguard_staff_record_scope(p_tenant, p_client, p_actor, r, engagement_id, tax_year)) THEN
    RAISE EXCEPTION 'CASE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF NULLIF(p_body->>'caseId', '') IS NULL AND NOT public.taxguard_staff_record_scope(p_tenant, p_client, p_actor, r, NULL, public.taxguard_practice_year(p_body->>'taxYear')) THEN
    RAISE EXCEPTION 'ENGAGEMENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF due IS NULL THEN RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
  INSERT INTO public.taxguard_deadlines(id, tenant_id, client_id, case_id, tax_year, category, title, due_date, authority_type, status, provenance)
    VALUES (p_deadline, p_tenant, p_client, NULLIF(p_body->>'caseId', ''), NULLIF(p_body->>'taxYear', '')::integer, p_body->>'category',
      public.taxguard_practice_text(p_body->>'title', 3, 255, 'PRACTICE_INPUT_INVALID'), due, COALESCE(p_body->>'authorityType', 'INTERNAL'), 'PENDING',
      jsonb_build_object('createdBy', p_actor, 'sourceCitation', NULLIF(btrim(COALESCE(p_body->>'sourceCitation', '')), '')))
    ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.taxguard_deadlines WHERE id = p_deadline AND tenant_id = p_tenant AND client_id = p_client
        AND (case_id, tax_year, category, title, due_date, authority_type, provenance->>'createdBy', provenance->>'sourceCitation') IS NOT DISTINCT FROM
          (NULLIF(p_body->>'caseId', '')::varchar, NULLIF(p_body->>'taxYear', '')::integer, (p_body->>'category')::varchar, btrim(p_body->>'title')::varchar, due,
           COALESCE(p_body->>'authorityType', 'INTERNAL')::varchar, p_actor, NULLIF(btrim(COALESCE(p_body->>'sourceCitation', '')), ''))) THEN RETURN jsonb_build_object('deadlineId', p_deadline, 'created', false); END IF;
    RAISE EXCEPTION 'PRACTICE_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public.taxguard_practice_audit(p_tenant, p_client, p_actor, r, 'PRACTICE_DEADLINE_ADDED', jsonb_build_object('deadlineId', p_deadline, 'category', p_body->>'category'));
  RETURN jsonb_build_object('deadlineId', p_deadline, 'created', true);
EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001';
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_practice_create_task(p_tenant text, p_client text, p_actor text, p_task text, p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; assignee text; dep text; existing record; eng text; due timestamptz;
BEGIN
  r := public.taxguard_practice_client_access(p_tenant, p_client, p_actor, false);
  IF p_task IS NULL OR p_task !~ '^[A-Za-z0-9_-]{8,128}$' OR p_body IS NULL OR jsonb_typeof(p_body) <> 'object'
     OR COALESCE(p_body->>'priority', 'MEDIUM') NOT IN ('LOW','MEDIUM','HIGH','URGENT')
     OR (p_body ? 'dependencies' AND jsonb_typeof(p_body->'dependencies') <> 'array') OR jsonb_array_length(COALESCE(p_body->'dependencies', '[]'::jsonb)) > 20 THEN
    RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT * INTO existing FROM public.taxguard_practice_tasks WHERE id = p_task;
  IF FOUND AND NOT (existing.created_by = p_actor OR public.taxguard_practice_item_scope(p_tenant, p_client, p_actor, r, existing.case_id, existing.engagement_id, existing.tax_year)) THEN
    RAISE EXCEPTION 'ENGAGEMENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF FOUND THEN
    BEGIN due := NULLIF(p_body->>'dueDate', '')::timestamptz; EXCEPTION WHEN others THEN RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001'; END;
    -- The assignee is compared until the task is given to someone else or worked on.
    IF existing.tenant_id = p_tenant AND existing.client_id = p_client AND existing.title = btrim(p_body->>'title') AND existing.created_by = p_actor
       AND existing.due_date IS NOT DISTINCT FROM due AND existing.priority = COALESCE(p_body->>'priority', 'MEDIUM')
       AND existing.task_type = COALESCE(NULLIF(p_body->>'taskType', ''), 'GENERAL') AND existing.dependencies = COALESCE(p_body->'dependencies', '[]'::jsonb)
       AND existing.description IS NOT DISTINCT FROM public.taxguard_practice_text(p_body->>'description', 0, 2000, 'PRACTICE_INPUT_INVALID')
       AND existing.engagement_id IS NOT DISTINCT FROM NULLIF(p_body->>'engagementId', '') AND existing.case_id IS NOT DISTINCT FROM NULLIF(p_body->>'caseId', '')
       AND existing.tax_year IS NOT DISTINCT FROM NULLIF(p_body->>'taxYear', '')::integer
       AND (existing.version > 1 OR existing.assigned_user_id IS NOT DISTINCT FROM NULLIF(p_body->>'assignedUserId', '')) THEN RETURN jsonb_build_object('taskId', p_task, 'created', false); END IF;
    RAISE EXCEPTION 'PRACTICE_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  assignee := NULLIF(p_body->>'assignedUserId', '');
  IF assignee IS NOT NULL THEN
    PERFORM 1 FROM public.taxguard_members WHERE tenant_id = p_tenant AND uid = assignee AND status = 'active' AND role NOT IN ('client','prospective_client','recruiter')
      AND public.taxguard_practice_can_see(p_tenant, p_client, assignee, role);
    IF NOT FOUND THEN RAISE EXCEPTION 'TASK_ASSIGNEE_NOT_AUTHORIZED' USING ERRCODE = 'P0001'; END IF;
  END IF;
  eng := NULLIF(p_body->>'engagementId', '');
  IF eng IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.taxguard_engagements WHERE tenant_id = p_tenant AND client_id = p_client AND engagement_id = eng) THEN
    RAISE EXCEPTION 'ENGAGEMENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF NULLIF(p_body->>'caseId', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.taxguard_cases WHERE tenant_id = p_tenant AND client_id = p_client AND case_id = p_body->>'caseId'
      AND public.taxguard_staff_record_scope(p_tenant, p_client, p_actor, r, engagement_id, tax_year)) THEN
    RAISE EXCEPTION 'CASE_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  IF NULLIF(p_body->>'caseId', '') IS NULL AND NOT public.taxguard_staff_record_scope(p_tenant, p_client, p_actor, r, eng, public.taxguard_practice_year(p_body->>'taxYear')) THEN
    RAISE EXCEPTION 'ENGAGEMENT_NOT_FOUND' USING ERRCODE = 'P0001';
  END IF;
  FOR dep IN SELECT value FROM jsonb_array_elements_text(COALESCE(p_body->'dependencies', '[]'::jsonb)) LOOP
    PERFORM 1 FROM public.taxguard_practice_tasks WHERE id = dep AND tenant_id = p_tenant AND client_id = p_client;
    IF NOT FOUND THEN RAISE EXCEPTION 'TASK_DEPENDENCY_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  END LOOP;
  BEGIN due := NULLIF(p_body->>'dueDate', '')::timestamptz; EXCEPTION WHEN others THEN RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001'; END;
  INSERT INTO public.taxguard_practice_tasks(id, tenant_id, client_id, engagement_id, tax_year, case_id, task_type, title, description, priority, status, assigned_user_id,
      created_by, due_date, dependencies)
    VALUES (p_task, p_tenant, p_client, eng, NULLIF(p_body->>'taxYear', '')::integer, NULLIF(p_body->>'caseId', ''),
      COALESCE(NULLIF(p_body->>'taskType', ''), 'GENERAL'), public.taxguard_practice_text(p_body->>'title', 3, 255, 'PRACTICE_INPUT_INVALID'),
      public.taxguard_practice_text(p_body->>'description', 0, 2000, 'PRACTICE_INPUT_INVALID'), COALESCE(p_body->>'priority', 'MEDIUM'), 'OPEN', assignee, p_actor, due,
      COALESCE(p_body->'dependencies', '[]'::jsonb));
  PERFORM public.taxguard_practice_audit(p_tenant, p_client, p_actor, r, 'PRACTICE_TASK_CREATED', jsonb_build_object('taskId', p_task, 'assignedUserId', assignee));
  PERFORM public.taxguard_staff_notify_task(p_tenant, p_client, p_task, assignee, p_actor);
  RETURN jsonb_build_object('taskId', p_task, 'created', true);
EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001';
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_practice_create_engagement(p_tenant text, p_client text, p_actor text, p_engagement text, p_title text, p_type text,
  p_description text, p_tax_years integer[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; existing record; y integer; title text;
BEGIN
  r := public.taxguard_practice_client_access(p_tenant, p_client, p_actor, true);
  IF p_engagement IS NULL OR p_engagement !~ '^[A-Za-z0-9_-]{8,128}$' OR p_type NOT IN ('tax_preparation','bookkeeping','tax_planning','advisory','representation','payroll')
     OR p_tax_years IS NULL OR cardinality(p_tax_years) NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  title := public.taxguard_practice_text(p_title, 3, 255, 'PRACTICE_INPUT_INVALID');
  SELECT * INTO existing FROM public.taxguard_engagements WHERE tenant_id = p_tenant AND client_id = p_client AND engagement_id = p_engagement;
  IF FOUND THEN
    -- A year may have been added since; every year asked for must be there.
    IF existing.title = title AND existing.type = p_type AND existing.created_by = p_actor
       AND existing.description IS NOT DISTINCT FROM public.taxguard_practice_text(p_description, 0, 2000, 'PRACTICE_INPUT_INVALID')
       AND NOT EXISTS (SELECT 1 FROM unnest(p_tax_years) asked(y_) WHERE NOT EXISTS (SELECT 1 FROM public.taxguard_tax_years k
         WHERE k.tenant_id = p_tenant AND k.client_id = p_client AND k.engagement_id = p_engagement AND k.tax_year = asked.y_)) THEN RETURN jsonb_build_object('engagementId', p_engagement, 'created', false); END IF;
    RAISE EXCEPTION 'PRACTICE_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.taxguard_engagements(tenant_id, client_id, engagement_id, title, type, status, description, created_by)
    VALUES (p_tenant, p_client, p_engagement, title, p_type, 'draft', public.taxguard_practice_text(p_description, 0, 2000, 'PRACTICE_INPUT_INVALID'), p_actor);
  FOREACH y IN ARRAY p_tax_years LOOP
    IF y IS NULL OR y NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'PRACTICE_INPUT_INVALID' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO public.taxguard_tax_years(tenant_id, client_id, engagement_id, tax_year, status) VALUES (p_tenant, p_client, p_engagement, y, 'active') ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM public.taxguard_practice_audit(p_tenant, p_client, p_actor, r, 'PRACTICE_ENGAGEMENT_CREATED', jsonb_build_object('engagementId', p_engagement, 'type', p_type, 'taxYears', to_jsonb(p_tax_years)));
  RETURN jsonb_build_object('engagementId', p_engagement, 'created', true);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_docreq_insert(p_tenant text, p_client text, p_actor text, p_role text, p_id text, p_req jsonb, p_template text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE q public.taxguard_doc_requests; eng text := p_req->>'engagementId'; yr integer; types text[]; due date; title text := btrim(COALESCE(p_req->>'title', ''));
BEGIN
  SELECT * INTO q FROM public.taxguard_doc_requests WHERE tenant_id = p_tenant AND client_id = p_client AND request_id = p_id;
  IF FOUND AND NOT public.taxguard_staff_scope(p_tenant, p_client, p_actor, p_role, q.engagement_id, q.tax_year) THEN RAISE EXCEPTION 'ENGAGEMENT_YEAR_NOT_OPEN' USING ERRCODE = 'P0001'; END IF;
  IF FOUND THEN
    -- A checklist that is applied again keeps the requests it made, whatever date is chosen now.
    BEGIN
      IF p_template IS NULL AND (q.created_by, q.engagement_id, q.tax_year, q.title, q.instructions, q.category, q.min_documents, q.required, q.due_date, q.template_id) IS DISTINCT FROM
         (p_actor::varchar, eng::varchar, (p_req->>'taxYear')::integer, title::varchar, NULLIF(btrim(COALESCE(p_req->>'instructions', '')), '')::varchar, (p_req->>'category')::varchar,
          COALESCE((p_req->>'minDocuments')::integer, 1), COALESCE((p_req->>'required')::boolean, true), NULLIF(p_req->>'dueDate', '')::date, NULL::varchar)
        THEN RAISE EXCEPTION 'DOC_REQUEST_IDEMPOTENCY_CONFLICT' USING ERRCODE = 'P0001'; END IF;
    EXCEPTION WHEN data_exception THEN RAISE EXCEPTION 'DOC_REQUEST_INPUT_INVALID' USING ERRCODE = 'P0001'; END;
    RETURN public.taxguard_docreq_json(q, true) || jsonb_build_object('created', false);
  END IF;
  BEGIN
    yr := (p_req->>'taxYear')::integer;
    due := NULLIF(p_req->>'dueDate', '')::date;
    types := COALESCE(ARRAY(SELECT jsonb_array_elements_text(p_req->'acceptedTypes')), ARRAY['application/pdf','image/jpeg','image/png']);
    IF cardinality(types) = 0 THEN types := ARRAY['application/pdf','image/jpeg','image/png']; END IF;
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'DOC_REQUEST_INPUT_INVALID' USING ERRCODE = 'P0001'; END;
  IF eng IS NULL OR yr IS NULL OR length(title) NOT BETWEEN 3 AND 200 OR length(COALESCE(p_req->>'instructions', '')) > 2000 THEN
    RAISE EXCEPTION 'DOC_REQUEST_INPUT_INVALID' USING ERRCODE = 'P0001';
  END IF;
  PERFORM 1 FROM public.taxguard_engagements e JOIN public.taxguard_tax_years y ON y.tenant_id = e.tenant_id AND y.client_id = e.client_id AND y.engagement_id = e.engagement_id
    WHERE e.tenant_id = p_tenant AND e.client_id = p_client AND e.engagement_id = eng AND e.status IN ('draft','active','on_hold') AND y.tax_year = yr AND y.status = 'active';
  IF NOT FOUND OR NOT public.taxguard_staff_scope(p_tenant, p_client, p_actor, p_role, eng, yr) THEN RAISE EXCEPTION 'ENGAGEMENT_YEAR_NOT_OPEN' USING ERRCODE = 'P0001'; END IF;
  BEGIN
    INSERT INTO public.taxguard_doc_requests(tenant_id, client_id, request_id, engagement_id, tax_year, title, instructions, category, accepted_types, min_documents,
        required, due_date, template_id, created_by)
      VALUES (p_tenant, p_client, p_id, eng, yr, title, NULLIF(btrim(COALESCE(p_req->>'instructions', '')), ''), p_req->>'category', types,
        COALESCE((p_req->>'minDocuments')::integer, 1), COALESCE((p_req->>'required')::boolean, true), due, p_template, p_actor)
      RETURNING * INTO q;
  EXCEPTION WHEN check_violation OR invalid_text_representation OR not_null_violation THEN RAISE EXCEPTION 'DOC_REQUEST_INPUT_INVALID' USING ERRCODE = 'P0001'; END;
  PERFORM public.taxguard_docreq_audit(p_tenant, p_client, p_actor, p_role, 'DOC_REQUEST_CREATED',
    jsonb_build_object('requestId', p_id, 'engagementId', eng, 'taxYear', yr, 'category', q.category, 'required', q.required, 'templateId', p_template));
  PERFORM public.taxguard_docreq_notify(p_tenant, p_client, 'REQUEST_CREATED', p_id, 'Document requested: ' || q.title, p_actor);
  RETURN public.taxguard_docreq_json(q, true) || jsonb_build_object('created', true);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_apt_create(p_tenant text, p_client text, p_actor text, p_id text, p_key text, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; staff boolean; a public.taxguard_appointments; w tstzrange; st text; v_staff text; key text;
BEGIN
  r := public.taxguard_doc_actor(p_tenant, p_client, p_actor);
  staff := public.taxguard_apt_staff(r);
  IF r = 'bookkeeper' THEN PERFORM public.taxguard_apt_fail('APPOINTMENT_STAFF_REQUIRED'); END IF;
  key := public.taxguard_apt_key(p_key);
  IF p_id IS NULL OR p_id !~ '^apt_[a-f0-9]{32}$' OR p_input IS NULL OR jsonb_typeof(p_input) <> 'object' THEN PERFORM public.taxguard_apt_fail('APPOINTMENT_INPUT_INVALID'); END IF;
  SELECT * INTO a FROM public.taxguard_appointments WHERE tenant_id = p_tenant AND appointment_id = p_id;
  IF FOUND THEN
    IF a.client_id <> p_client OR a.created_by <> p_actor OR NOT public.taxguard_apt_replayed(a, key) THEN PERFORM public.taxguard_apt_fail('IDEMPOTENCY_KEY_REUSED'); END IF;
    -- Compared until the appointment is moved, edited or decided.
    BEGIN
      IF a.version = 1 AND (a.starts_at, a.ends_at, a.timezone, a.mode, a.category, a.title, a.agenda, a.engagement_id, a.location) IS DISTINCT FROM
         ((p_input->>'startsAt')::timestamptz, (p_input->>'endsAt')::timestamptz, (p_input->>'timezone')::varchar, (p_input->>'mode')::varchar, COALESCE(NULLIF(p_input->>'category', ''), 'GENERAL')::varchar,
          btrim(COALESCE(p_input->>'title', ''))::varchar, public.taxguard_apt_text(p_input->>'agenda', 2000)::varchar, NULLIF(p_input->>'engagementId', '')::varchar, public.taxguard_apt_text(p_input->>'location', 300)::varchar)
        THEN PERFORM public.taxguard_apt_fail('IDEMPOTENCY_KEY_REUSED'); END IF;
      IF a.version = 1 AND staff AND (a.staff_uid, a.internal_note, a.meeting_url, a.status) IS DISTINCT FROM (NULLIF(p_input->>'staffUid', '')::varchar, public.taxguard_apt_text(p_input->>'internalNote', 2000)::varchar,
          public.taxguard_apt_text(p_input->>'meetingUrl', 500)::varchar, CASE WHEN COALESCE((p_input->>'confirm')::boolean, false) THEN 'CONFIRMED' ELSE 'REQUESTED' END::varchar)
        THEN PERFORM public.taxguard_apt_fail('IDEMPOTENCY_KEY_REUSED'); END IF;
    EXCEPTION WHEN data_exception THEN PERFORM public.taxguard_apt_fail('APPOINTMENT_INPUT_INVALID'); END;
    RETURN public.taxguard_apt_json(a, staff) || jsonb_build_object('replayed', true);
  END IF;
  -- Clients only request; the responsible staff member is chosen by the practice.
  v_staff := CASE WHEN staff THEN NULLIF(p_input->>'staffUid', '') END;
  IF NOT staff AND (NULLIF(p_input->>'staffUid', '') IS NOT NULL OR NULLIF(p_input->>'internalNote', '') IS NOT NULL OR NULLIF(p_input->>'meetingUrl', '') IS NOT NULL
      OR COALESCE((p_input->>'confirm')::boolean, false)) THEN
    PERFORM public.taxguard_apt_fail('APPOINTMENT_STAFF_REQUIRED');
  END IF;
  PERFORM public.taxguard_apt_check_staff(p_tenant, p_client, v_staff);
  st := CASE WHEN staff AND COALESCE((p_input->>'confirm')::boolean, false) THEN 'CONFIRMED' ELSE 'REQUESTED' END;
  IF st = 'CONFIRMED' AND v_staff IS NULL THEN PERFORM public.taxguard_apt_fail('APPOINTMENT_STAFF_REQUIRED'); END IF;
  IF NULLIF(p_input->>'engagementId', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.taxguard_engagements
      WHERE tenant_id = p_tenant AND client_id = p_client AND engagement_id = p_input->>'engagementId') THEN
    PERFORM public.taxguard_apt_fail('APPOINTMENT_SCOPE_MISMATCH');
  END IF;
  w := public.taxguard_apt_window(p_input->>'startsAt', p_input->>'endsAt', p_input->>'timezone', NOT staff);
  PERFORM public.taxguard_apt_check_conflicts(p_tenant, p_client, v_staff, w, NULL);
  BEGIN
    INSERT INTO public.taxguard_appointments(tenant_id, appointment_id, client_id, engagement_id, staff_uid, category, mode, status, title, agenda, internal_note,
      starts_at, ends_at, timezone, meeting_url, location, created_by, created_by_role, updated_by)
    VALUES (p_tenant, p_id, p_client, NULLIF(p_input->>'engagementId', ''), v_staff, COALESCE(NULLIF(p_input->>'category', ''), 'GENERAL'), p_input->>'mode', st,
      btrim(COALESCE(p_input->>'title', '')), public.taxguard_apt_text(p_input->>'agenda', 2000), public.taxguard_apt_text(p_input->>'internalNote', 2000),
      lower(w), upper(w), p_input->>'timezone', public.taxguard_apt_text(p_input->>'meetingUrl', 500), public.taxguard_apt_text(p_input->>'location', 300), p_actor, r, p_actor)
    RETURNING * INTO a;
  EXCEPTION WHEN check_violation OR not_null_violation OR string_data_right_truncation OR foreign_key_violation THEN
    PERFORM public.taxguard_apt_fail('APPOINTMENT_INPUT_INVALID');
  END;
  PERFORM public.taxguard_apt_event(a, CASE WHEN st = 'CONFIRMED' THEN 'CREATED_CONFIRMED' ELSE 'REQUESTED' END, p_actor, r, key,
    jsonb_build_object('startsAt', a.starts_at, 'endsAt', a.ends_at, 'staffAssigned', a.staff_uid IS NOT NULL));
  RETURN public.taxguard_apt_json(a, staff) || jsonb_build_object('replayed', false);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_legal_create(p_tenant text, p_client text, p_actor text, p_id text, p_key text, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; m public.taxguard_legal_matters; key text; deadline date;
BEGIN
  r := public.taxguard_doc_actor(p_tenant, p_client, p_actor);
  IF r = 'bookkeeper' THEN PERFORM public.taxguard_legal_fail('LEGAL_STAFF_REQUIRED'); END IF;
  key := public.taxguard_legal_key(p_key);
  IF p_id IS NULL OR p_id !~ '^lgl_[a-f0-9]{32}$' OR p_input IS NULL OR jsonb_typeof(p_input) <> 'object' THEN PERFORM public.taxguard_legal_fail('LEGAL_INPUT_INVALID'); END IF;
  SELECT * INTO m FROM public.taxguard_legal_matters WHERE tenant_id = p_tenant AND matter_id = p_id;
  IF FOUND THEN
    IF m.client_id <> p_client OR m.created_by <> p_actor OR NOT public.taxguard_legal_replayed(m, key) THEN PERFORM public.taxguard_legal_fail('IDEMPOTENCY_KEY_REUSED'); END IF;
    -- Compared until the matter is edited or moves on.
    BEGIN
      IF m.version = 1 AND (m.category, m.title, m.summary, m.engagement_id, m.filing_deadline, m.public_record_reference) IS DISTINCT FROM
         ((p_input->>'category')::varchar, btrim(COALESCE(p_input->>'title', ''))::varchar, public.taxguard_legal_text(p_input->>'summary', 2000)::varchar, NULLIF(p_input->>'engagementId', '')::varchar,
          NULLIF(p_input->>'filingDeadline', '')::date, public.taxguard_legal_text(p_input->>'publicRecordReference', 200)::varchar)
        THEN PERFORM public.taxguard_legal_fail('IDEMPOTENCY_KEY_REUSED'); END IF;
    EXCEPTION WHEN data_exception THEN PERFORM public.taxguard_legal_fail('LEGAL_INPUT_INVALID'); END;
    RETURN public.taxguard_legal_json(m, r <> 'client') || jsonb_build_object('replayed', true);
  END IF;
  IF COALESCE((p_input->>'disclaimerAcknowledged')::boolean, false) IS NOT TRUE OR COALESCE(p_input->>'disclaimerVersion', '') !~ '^[A-Za-z0-9_.-]{1,32}$' THEN
    PERFORM public.taxguard_legal_fail('LEGAL_DISCLAIMER_REQUIRED');
  END IF;
  IF NULLIF(p_input->>'engagementId', '') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.taxguard_engagements
      WHERE tenant_id = p_tenant AND client_id = p_client AND engagement_id = p_input->>'engagementId') THEN
    PERFORM public.taxguard_legal_fail('LEGAL_SCOPE_MISMATCH');
  END IF;
  BEGIN deadline := NULLIF(p_input->>'filingDeadline', '')::date;
  EXCEPTION WHEN others THEN PERFORM public.taxguard_legal_fail('LEGAL_INPUT_INVALID'); END;
  BEGIN
    INSERT INTO public.taxguard_legal_matters(tenant_id, matter_id, client_id, engagement_id, category, title, summary, status, filing_deadline, public_record_reference,
      disclaimer_version, disclaimer_acknowledged_by, disclaimer_acknowledged_at, created_by, created_by_role, updated_by)
    VALUES (p_tenant, p_id, p_client, NULLIF(p_input->>'engagementId', ''), p_input->>'category', btrim(COALESCE(p_input->>'title', '')),
      public.taxguard_legal_text(p_input->>'summary', 2000), 'INTAKE', deadline, public.taxguard_legal_text(p_input->>'publicRecordReference', 200),
      p_input->>'disclaimerVersion', p_actor, now(), p_actor, r, p_actor) RETURNING * INTO m;
  EXCEPTION WHEN check_violation OR not_null_violation OR string_data_right_truncation OR foreign_key_violation THEN
    PERFORM public.taxguard_legal_fail('LEGAL_INPUT_INVALID');
  END;
  PERFORM public.taxguard_legal_event(m, 'MATTER_OPENED', p_actor, r, key, jsonb_build_object('category', m.category));
  RETURN public.taxguard_legal_json(m, r <> 'client') || jsonb_build_object('replayed', false);
END $$;

CREATE OR REPLACE FUNCTION public.taxguard_rar_create(p_tenant text, p_client text, p_actor text, p_id text, p_key text, p_input jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE r text; q public.taxguard_reassignment_requests;
BEGIN
  r := public.taxguard_doc_actor(p_tenant, p_client, p_actor);
  IF r <> 'client' THEN PERFORM public.taxguard_rar_fail('REASSIGNMENT_CLIENT_ONLY'); END IF;
  IF p_id IS NULL OR p_id !~ '^rar_[a-f0-9]{32}$' OR p_key IS NULL OR p_key !~ '^[A-Za-z0-9_.:-]{8,80}$' OR p_input IS NULL OR jsonb_typeof(p_input) <> 'object' THEN
    PERFORM public.taxguard_rar_fail('REASSIGNMENT_INPUT_INVALID');
  END IF;
  SELECT * INTO q FROM public.taxguard_reassignment_requests WHERE tenant_id = p_tenant AND request_id = p_id;
  IF FOUND THEN
    IF q.client_id <> p_client OR q.created_by <> p_actor OR q.reason <> btrim(COALESCE(p_input->>'reason', ''))
       OR q.preferred_specialization IS DISTINCT FROM NULLIF(btrim(COALESCE(p_input->>'preferredSpecialization', '')), '') THEN PERFORM public.taxguard_rar_fail('IDEMPOTENCY_KEY_REUSED'); END IF;
    RETURN public.taxguard_rar_json(q, false) || jsonb_build_object('replayed', true);
  END IF;
  BEGIN
    INSERT INTO public.taxguard_reassignment_requests(tenant_id, request_id, client_id, reason, preferred_specialization, created_by)
    VALUES (p_tenant, p_id, p_client, btrim(COALESCE(p_input->>'reason', '')), NULLIF(btrim(COALESCE(p_input->>'preferredSpecialization', '')), ''), p_actor) RETURNING * INTO q;
  EXCEPTION WHEN check_violation OR not_null_violation OR string_data_right_truncation THEN PERFORM public.taxguard_rar_fail('REASSIGNMENT_INPUT_INVALID');
  END;
  PERFORM public.taxguard_rar_event(q, 'REQUESTED', p_actor, r, p_key);
  RETURN public.taxguard_rar_json(q, false) || jsonb_build_object('replayed', false);
END $$;

REVOKE ALL ON FUNCTION public.taxguard_practice_add_deadline(text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_practice_add_deadline(text,text,text,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.taxguard_practice_create_task(text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_practice_create_task(text,text,text,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.taxguard_practice_create_engagement(text,text,text,text,text,text,text,integer[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_practice_create_engagement(text,text,text,text,text,text,text,integer[]) TO service_role;
REVOKE ALL ON FUNCTION public.taxguard_docreq_insert(text,text,text,text,text,jsonb,text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.taxguard_apt_create(text,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_apt_create(text,text,text,text,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.taxguard_legal_create(text,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_legal_create(text,text,text,text,text,jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.taxguard_rar_create(text,text,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.taxguard_rar_create(text,text,text,text,text,jsonb) TO service_role;
